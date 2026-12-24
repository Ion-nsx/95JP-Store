using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace DfoServer.Network.Management;

// 自动福利状态存放在数据目录的 JSON 文件（GmWebData 实现）；GM 网页与后台扫描共用同一份状态。
internal interface IGmAutoWelfareStore
{
    string ReadAutoWelfare();
    void WriteAutoWelfare(string json);
    // 测试用 FakeData 关闭后台轮询，由测试显式调用 AutoWelfareScan。
    bool AutoWelfareBackgroundEnabled => true;
}

internal sealed class GmAutoWelfareItem
{
    public int ItemId { get; set; }
    public int Count { get; set; }
    public string Name { get; set; } = "";
}

internal sealed class GmAutoWelfareState
{
    public int Revision { get; set; }
    public bool Enabled { get; set; }
    public string Mode { get; set; } = "perCharacter";
    public List<GmAutoWelfareItem> Items { get; set; } = [];
    public int BaselineCharacterId { get; set; }
    public HashSet<int> DeliveredCharacters { get; set; } = [];
    public HashSet<string> DeliveredAccounts { get; set; } = new(StringComparer.Ordinal);
    // 多物品逐项发送时，记录某目标已成功发出的物品数量（配置或范围变更时清空）。
    public Dictionary<string, int> PendingItems { get; set; } = new(StringComparer.Ordinal);
    public int DeliveredCount { get; set; }
    public long LastGrantAt { get; set; }
    public string LastGrant { get; set; } = "";
    public string LastError { get; set; } = "";
}

internal static partial class GmWebServer
{
    sealed record AutoWelfareBody(int? ExpectedRevision, bool? Enabled, string? Mode, List<GmAutoWelfareItem>? Items, bool? Confirm);
    sealed record AutoWelfareResetBody(int? ExpectedRevision, bool? Confirm);
    static readonly object AutoWelfareGate = new();
    static readonly JsonSerializerOptions AutoWelfareJson = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    static GmAutoWelfareState LoadAutoWelfare(IGmAutoWelfareStore store)
    {
        string text = store.ReadAutoWelfare();
        if (string.IsNullOrWhiteSpace(text)) return new();
        var state = JsonSerializer.Deserialize<GmAutoWelfareState>(text, AutoWelfareJson)
            ?? throw new InvalidDataException("自动福利配置为空");
        state.Mode = state.Mode == "perAccount" ? "perAccount" : "perCharacter";
        state.Items ??= [];
        state.DeliveredCharacters ??= [];
        state.DeliveredAccounts ??= new(StringComparer.Ordinal);
        state.PendingItems ??= new(StringComparer.Ordinal);
        state.LastGrant ??= "";
        state.LastError ??= "";
        return state;
    }

    static void SaveAutoWelfare(IGmAutoWelfareStore store, GmAutoWelfareState state) =>
        store.WriteAutoWelfare(JsonSerializer.Serialize(state, AutoWelfareJson));

    static object AutoWelfareView(GmAutoWelfareState state) => new
    {
        revision = state.Revision,
        enabled = state.Enabled,
        mode = state.Mode,
        items = state.Items.Select(item => new { itemId = item.ItemId, count = item.Count, name = item.Name }).ToArray(),
        baselineCharacterId = state.BaselineCharacterId,
        deliveredCount = state.DeliveredCount,
        lastGrantAt = state.LastGrantAt,
        lastGrant = state.LastGrant,
        lastError = state.LastError
    };

    static int MaxCharacterId(IGmWebData data)
    {
        int max = 0;
        foreach (var account in data.Accounts())
        {
            if (data.Characters(account.Account) is not { } rows) continue;
            foreach (var row in rows) if (row.Id > max) max = row.Id;
        }
        return max;
    }

    static bool AutoWelfareItemInfo(IGmWebData data, int itemId, out string name, out bool stackable, out int stackLimit, out string error)
    {
        name = "";
        stackable = false;
        stackLimit = 1;
        error = "";
        if (itemId <= 0) { error = "物品 ID 必须为正整数"; return false; }
        string info = data.Command($"item-info {itemId}");
        if (!info.StartsWith("OK ", StringComparison.Ordinal))
        {
            error = $"物品 {itemId} 不可用：{info}";
            return false;
        }
        try
        {
            using var document = JsonDocument.Parse(info[3..]);
            var root = document.RootElement;
            name = root.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "";
            stackable = root.TryGetProperty("stackable", out var s) && s.ValueKind == JsonValueKind.True;
            stackLimit = root.TryGetProperty("stackLimit", out var l) && l.TryGetInt32(out int limit) ? limit : 1;
            return true;
        }
        catch (JsonException)
        {
            error = $"物品 {itemId} 的详情无法解析";
            return false;
        }
    }

    // 扫描所有账号下的新角色：角色 id 必须大于开启时记录的上限；按配置的模式去重。
    // 每次发送仍走现有开发GM grant ... mail 命令，邮件发送、堆叠/数量校验都复用原链路。
    internal static void AutoWelfareScan(IGmWebData data, IGmAutoWelfareStore store)
    {
        lock (AutoWelfareGate)
        {
            var state = LoadAutoWelfare(store);
            if (!state.Enabled || state.Items.Count == 0) return;
            bool changed = false, granted = false;
            string scanError = "";
            var now = DateTimeOffset.Now;

            foreach (var account in data.Accounts())
            {
                if (account.Disabled) continue;
                var characters = data.Characters(account.Account);
                if (characters is null) continue;
                foreach (var character in characters.Where(c => c.Id > state.BaselineCharacterId).OrderBy(c => c.Id))
                {
                    bool alreadyDelivered = state.Mode == "perAccount"
                        ? state.DeliveredAccounts.Contains(account.Account)
                        : state.DeliveredCharacters.Contains(character.Id);
                    if (alreadyDelivered) continue;

                    string key = state.Mode == "perAccount" ? "a:" + account.Account : "c:" + character.Id.ToString(CultureInfo.InvariantCulture);
                    int start = state.PendingItems.TryGetValue(key, out int pending) ? Math.Clamp(pending, 0, state.Items.Count) : 0;
                    bool complete = true;
                    string failure = "";
                    for (int index = start; index < state.Items.Count; index++)
                    {
                        var item = state.Items[index];
                        string command = $"account {account.Account} grant {character.Name} {item.ItemId} {item.Count} 0 0 mail";
                        string result;
                        try { result = data.Command(command); }
                        catch (Exception error) { result = "ERR " + error.Message; }
                        bool ok = result.StartsWith("OK ", StringComparison.Ordinal);
                        data.Audit.Append(new(now, "自动福利", "auto-welfare", account.Account + "/" + character.Name,
                            command, ok, "", "", result));
                        if (!ok)
                        {
                            complete = false;
                            failure = $"物品 {item.ItemId} 发放失败：{result}";
                            state.PendingItems[key] = index;
                            changed = true;
                            break;
                        }
                        state.PendingItems[key] = index + 1;
                    }

                    if (!complete)
                    {
                        scanError = account.Account + "/" + character.Name + "：" + failure;
                        continue;
                    }

                    state.PendingItems.Remove(key);
                    if (state.Mode == "perAccount") state.DeliveredAccounts.Add(account.Account);
                    else state.DeliveredCharacters.Add(character.Id);
                    state.DeliveredCount++;
                    state.LastGrantAt = now.ToUnixTimeSeconds();
                    state.LastGrant = account.Account + "/" + character.Name;
                    granted = true;
                    changed = true;
                    data.NotifyMailArrived(account.Account, character.Name);
                }
            }

            string nextError = scanError.Length > 0 ? scanError : granted ? "" : state.LastError;
            if (nextError != state.LastError) { state.LastError = nextError.Length > 400 ? nextError[..400] : nextError; changed = true; }
            if (changed) SaveAutoWelfare(store, state);
        }
    }

    static async Task RunAutoWelfareLoopAsync(IGmWebData data, IGmAutoWelfareStore store, CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
        try
        {
            while (await timer.WaitForNextTickAsync(stop))
            {
                try { AutoWelfareScan(data, store); }
                catch (Exception error) when (error is IOException or InvalidDataException or InvalidOperationException or JsonException or UnauthorizedAccessException)
                {
                    // 配置文件损坏或磁盘暂时不可写时不打挂 GM 站点；接口读取会暴露错误，下一轮继续尝试。
                    _ = error;
                }
            }
        }
        catch (OperationCanceledException) { }
    }

    static IResult AutoWelfareBad(string message, int index) => Results.Json(
        new { ok = false, error = message, field = "items", index }, statusCode: Microsoft.AspNetCore.Http.StatusCodes.Status400BadRequest);

    static void MapAutoWelfare(WebApplication app, IGmWebData data, IGmAutoWelfareStore store)
    {
        app.MapGet("/api/auto-welfare", () =>
        {
            try
            {
                lock (AutoWelfareGate)
                    return Results.Json(new { ok = true, data = AutoWelfareView(LoadAutoWelfare(store)) });
            }
            catch (Exception error) when (error is IOException or InvalidDataException or InvalidOperationException or JsonException or UnauthorizedAccessException)
            {
                return Bad("读取自动福利配置失败：" + error.Message);
            }
        });
        app.MapPost("/api/auto-welfare", (HttpContext http, AutoWelfareBody body) =>
        {
            if (body.Confirm != true || body.ExpectedRevision is not >= 0)
                return Bad("请重新读取自动福利配置并确认保存");
            if (body.Mode is not ("perCharacter" or "perAccount"))
                return Bad("发放范围无效");
            var items = body.Items ?? [];
            if (items.Count > 10) return Bad("自动福利最多配置 10 种物品");

            lock (AutoWelfareGate)
            {
                try
                {
                    var state = LoadAutoWelfare(store);
                    if (state.Revision != body.ExpectedRevision)
                        return Bad("自动福利配置已被其他操作修改，请刷新后重试");
                    if (body.Enabled == true && items.Count == 0)
                        return Bad("启用自动福利前至少配置一种物品");

                    var normalized = new List<GmAutoWelfareItem>();
                    var seen = new HashSet<int>();
                    for (int index = 0; index < items.Count; index++)
                    {
                        var item = items[index];
                        if (item.Count is < 1 or > 99999) return AutoWelfareBad("每项物品数量须在 1–99999", index);
                        if (!AutoWelfareItemInfo(data, item.ItemId, out string name, out bool stackable, out int stackLimit, out string error))
                            return AutoWelfareBad(error, index);
                        if (!seen.Add(item.ItemId)) return AutoWelfareBad($"物品 {item.ItemId} 重复配置", index);
                        if (stackable && item.Count > stackLimit)
                            return AutoWelfareBad($"「{name}」数量 {item.Count} 超过堆叠上限 {stackLimit}", index);
                        if (!stackable && item.Count > 10)
                            return AutoWelfareBad($"装备「{name}」每封邮件最多 10 件", index);
                        normalized.Add(new() { ItemId = item.ItemId, Count = item.Count, Name = name });
                    }

                    bool wasEnabled = state.Enabled;
                    string previousMode = state.Mode;
                    bool sameItems = SameAutoWelfareItems(state, normalized);
                    state.Enabled = body.Enabled == true;
                    state.Mode = body.Mode!;
                    state.Items = normalized;
                    if (state.Enabled && !wasEnabled) state.BaselineCharacterId = MaxCharacterId(data);
                    // 配置、范围或开关发生变化时，之前某目标的部分发送进度不再适用；清空后按新配置重新计算。
                    if (!sameItems || previousMode != state.Mode || state.Enabled != wasEnabled) state.PendingItems.Clear();
                    state.Revision++;
                    SaveAutoWelfare(store, state);

                    // 保存后立即扫描一次，不用等后台 5 秒轮询；启用刚刚发生时 baseline 已包含所有旧角色，不会补发。
                    if (state.Enabled) AutoWelfareScan(data, store);
                    var current = LoadAutoWelfare(store);
                    data.Audit.Append(new(DateTimeOffset.Now, Operator(http), "auto-welfare", "config",
                        "保存自动福利配置", true, "", "", "OK"));
                    return Results.Json(new { ok = true, data = AutoWelfareView(current) });
                }
                catch (Exception error) when (error is IOException or InvalidDataException or InvalidOperationException or JsonException or UnauthorizedAccessException)
                {
                    data.Audit.Append(new(DateTimeOffset.Now, Operator(http), "auto-welfare", "config",
                        "保存自动福利配置", false, "", "", error.Message));
                    return Bad(error.Message);
                }
            }
        });
        app.MapPost("/api/auto-welfare/reset", (HttpContext http, AutoWelfareResetBody body) =>
        {
            if (body.Confirm != true || body.ExpectedRevision is not >= 0)
                return Bad("请重新读取自动福利配置并确认清空发放记录");
            lock (AutoWelfareGate)
            {
                try
                {
                    var state = LoadAutoWelfare(store);
                    if (state.Revision != body.ExpectedRevision)
                        return Bad("自动福利配置已被其他操作修改，请刷新后重试");
                    state.DeliveredCharacters.Clear();
                    state.DeliveredAccounts.Clear();
                    state.PendingItems.Clear();
                    state.DeliveredCount = 0;
                    state.LastGrantAt = 0;
                    state.LastGrant = "";
                    state.LastError = "";
                    // 不把已有角色重新纳入范围：清空记录后的下一批福利只给之后新建的角色。
                    state.BaselineCharacterId = MaxCharacterId(data);
                    state.Revision++;
                    SaveAutoWelfare(store, state);
                    data.Audit.Append(new(DateTimeOffset.Now, Operator(http), "auto-welfare", "reset",
                        "清空自动福利已发放记录", true, "", "", "OK"));
                    return Results.Json(new { ok = true, data = AutoWelfareView(state) });
                }
                catch (Exception error) when (error is IOException or InvalidDataException or InvalidOperationException or JsonException or UnauthorizedAccessException)
                {
                    data.Audit.Append(new(DateTimeOffset.Now, Operator(http), "auto-welfare", "reset",
                        "清空自动福利已发放记录", false, "", "", error.Message));
                    return Bad(error.Message);
                }
            }
        });
    }

    static bool SameAutoWelfareItems(GmAutoWelfareState state, List<GmAutoWelfareItem> next)
    {
        if (state.Items.Count != next.Count) return false;
        for (int i = 0; i < next.Count; i++)
            if (state.Items[i].ItemId != next[i].ItemId || state.Items[i].Count != next[i].Count) return false;
        return true;
    }
}
