using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DfoServer.Network.Management;
using DfoServer.Testing;

namespace DfoServer;

internal static partial class GmWebServerTests
{
    static async Task VerifyAutoWelfareAsync(HttpClient http, FakeData data)
    {
        async Task<HttpResponseMessage> Post(string path, object body, bool header = true)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
            if (header) request.Headers.Add("X-GM-Request", "1");
            return await http.SendAsync(request);
        }

        var originalAccounts = data.AccountRows;
        var originalCharacters = new Dictionary<string, GmWebCharacter[]>(data.CharacterRows, StringComparer.Ordinal);
        var originalState = data.AutoWelfareStateJson;
        try
        {
            var initial = (await http.GetFromJsonAsync<JsonElement>("/api/auto-welfare")).GetProperty("data");
            TestCheck.That(!initial.GetProperty("enabled").GetBoolean() && initial.GetProperty("revision").GetInt32() == 0 && !data.AutoWelfareStateJson.Contains("\"enabled\":true"),
                "自动福利默认关闭");

            using (var denied = await Post("/api/auto-welfare", new { expectedRevision = 0, enabled = true, mode = "perCharacter", items = new[] { new { itemId = 100, count = 1 } }, confirm = false }))
                TestCheck.That(denied.StatusCode == HttpStatusCode.BadRequest, "自动福利保存要求二次确认");
            using (var empty = await Post("/api/auto-welfare", new { expectedRevision = 0, enabled = true, mode = "perCharacter", items = Array.Empty<object>(), confirm = true }))
                TestCheck.That(empty.StatusCode == HttpStatusCode.BadRequest, "启用自动福利至少需要一种物品");
            using (var missing = await Post("/api/auto-welfare", new { expectedRevision = 0, enabled = true, mode = "perCharacter", items = new[] { new { itemId = 999, count = 1 } }, confirm = true }))
                TestCheck.That(missing.StatusCode == HttpStatusCode.BadRequest, "自动福利配置拒绝不存在的物品");
            using (var tooMany = await Post("/api/auto-welfare", new { expectedRevision = 0, enabled = true, mode = "perCharacter", items = new[] { new { itemId = 100, count = 11 } }, confirm = true }))
                TestCheck.That(tooMany.StatusCode == HttpStatusCode.BadRequest, "自动福利非堆叠物品每封最多10件");

            using (var saved = await Post("/api/auto-welfare", new { expectedRevision = 0, enabled = true, mode = "perCharacter", items = new[] { new { itemId = 100, count = 1 } }, confirm = true }))
            {
                var savedBody = await saved.Content.ReadFromJsonAsync<JsonElement>();
                var savedData = savedBody.GetProperty("data");
                TestCheck.That(saved.IsSuccessStatusCode && savedData.GetProperty("enabled").GetBoolean() &&
                    savedData.GetProperty("revision").GetInt32() == 1 &&
                    savedData.GetProperty("baselineCharacterId").GetInt32() == 7 &&
                    savedData.GetProperty("items")[0].GetProperty("name").GetString() == "剑",
                    "自动福利开启时把既有角色记入 baseline，不补发旧角色");
            }

            int beforeGrant = data.Commands.Count;
            data.CharacterRows["acct"] = [.. data.CharacterRows["acct"], new(8, 1, "NewHero", 1, 0, 10, 0, 1)];
            GmWebServer.AutoWelfareScan(data, data);
            string expected = "account acct grant NewHero 100 1 0 0 mail";
            TestCheck.That(data.Commands.Count == beforeGrant + 1 && data.Commands[^1] == expected &&
                data.Audit.Recent(10).Any(row => row.Action == "auto-welfare" && row.Target == "acct/NewHero"),
                "新角色创建后自动福利通过原 GM 邮件命令发放并写审计");
            int afterFirst = data.Commands.Count;
            GmWebServer.AutoWelfareScan(data, data);
            TestCheck.That(data.Commands.Count == afterFirst, "自动福利重复扫描不重复发放同一角色");

            using (var next = await Post("/api/auto-welfare", new { expectedRevision = 1, enabled = true, mode = "perCharacter", items = new[] { new { itemId = 100, count = 1 } }, confirm = true }))
            using (var stale = await Post("/api/auto-welfare", new { expectedRevision = 1, enabled = false, mode = "perCharacter", items = new[] { new { itemId = 100, count = 1 } }, confirm = true }))
                TestCheck.That(next.IsSuccessStatusCode && stale.StatusCode == HttpStatusCode.BadRequest, "自动福利配置使用期望版本，过期版本被拒绝");

            // 每账号仅一次：重置配置文件（模拟全新活动），账号 acct2 有两个新角色，应只收到一份。
            data.AutoWelfareStateJson = "";
            data.AccountRows = [.. data.AccountRows, new("acct2", false, 1, 1)];
            data.CharacterRows["acct2"] = [new(10, 0, "Second", 1, 0, 10, 0, 1)];
            using (var accountMode = await Post("/api/auto-welfare", new { expectedRevision = 0, enabled = true, mode = "perAccount", items = new[] { new { itemId = 100, count = 1 } }, confirm = true }))
                TestCheck.That(accountMode.IsSuccessStatusCode, "自动福利支持每账号仅首个新角色一次");
            data.CharacterRows["acct2"] = [.. data.CharacterRows["acct2"], new(11, 1, "SecondB", 1, 0, 1, 0, 1), new(12, 2, "SecondC", 1, 0, 1, 0, 1)];
            data.CharacterRows["acct"] = [.. data.CharacterRows["acct"], new(13, 2, "Third", 1, 0, 1, 0, 1)];
            int beforeModeScan = data.Commands.Count;
            GmWebServer.AutoWelfareScan(data, data);
            var modeCommands = data.Commands.Skip(beforeModeScan).Where(line => line.EndsWith(" mail", StringComparison.Ordinal)).ToArray();
            TestCheck.That(modeCommands.Length == 2 &&
                modeCommands.Count(line => line.StartsWith("account acct2 grant ", StringComparison.Ordinal)) == 1 &&
                modeCommands.Any(line => line.StartsWith("account acct grant Third ", StringComparison.Ordinal)),
                "每账号一次模式只给每账号的首个新角色发一次");

            using (var duplicateItems = await Post("/api/auto-welfare", new { expectedRevision = 1, enabled = true, mode = "perAccount", items = new[] { new { itemId = 100, count = 1 }, new { itemId = 100, count = 1 } }, confirm = true }))
            {
                var duplicateBody = await duplicateItems.Content.ReadFromJsonAsync<JsonElement>();
                TestCheck.That(duplicateItems.StatusCode == HttpStatusCode.BadRequest &&
                    duplicateBody.GetProperty("field").GetString() == "items" && duplicateBody.GetProperty("index").GetInt32() == 1,
                    "自动福利配置错误携带物品行索引，便于页面定位到具体行");
            }

            using (var reset = await Post("/api/auto-welfare/reset", new { expectedRevision = 1, confirm = true }))
            {
                var resetBody = await reset.Content.ReadFromJsonAsync<JsonElement>();
                var resetData = resetBody.GetProperty("data");
                TestCheck.That(reset.IsSuccessStatusCode && resetData.GetProperty("deliveredCount").GetInt32() == 0 &&
                    resetData.GetProperty("baselineCharacterId").GetInt32() == 13,
                    "清空自动福利已发放记录后把 baseline 重置到当前最大角色，不立即补发已有角色");
            }
            int afterReset = data.Commands.Count;
            GmWebServer.AutoWelfareScan(data, data);
            TestCheck.That(data.Commands.Count == afterReset, "清空记录后已有角色不会立即重发");
            data.CharacterRows["acct2"] = [.. data.CharacterRows["acct2"], new(14, 3, "SecondD", 1, 0, 1, 0, 1)];
            GmWebServer.AutoWelfareScan(data, data);
            TestCheck.That(data.Commands.Count == afterReset + 1 && data.Commands[^1] == "account acct2 grant SecondD 100 1 0 0 mail",
                "清空记录后新建角色仍按原有配置正常发放");
        }
        finally
        {
            data.AccountRows = originalAccounts;
            data.CharacterRows.Clear();
            foreach (var pair in originalCharacters) data.CharacterRows[pair.Key] = pair.Value;
            data.AutoWelfareStateJson = originalState;
        }
    }
}
