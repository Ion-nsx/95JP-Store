"use strict";
// 运营扩展页：只调用后端已经存在的 GM 接口；每个写操作仍由服务端做身份、版本、业务校验并写审计。
(() => {
  const PAGES = ["accounts", "online", "events", "tools"];
  const CONFIG_NAMES = ["monster-ai", "drop-control", "raid-start"];
  const CONFIG_LABELS = { "monster-ai": "怪物 AI", "drop-control": "掉落控制", "raid-start": "团本开战人数" };
  const RAID_LABELS = { luke: "卢克", hyperspace: "超时空漩涡", prey: "普雷", anton: "安徒恩" };
  const RESET_LABELS = {
    "weekly-entry-reset": ["重置每周入场记录", "清空账号下所有角色的每周入场记录。"],
    "fatigue-battery-fill": ["补满疲劳电池", "把账号疲劳电池补满。"],
    "dungeon-limit-reset": ["重置地下城次数", "清空账号下角色的地下城入场次数限制。"],
    "reward-limit-reset": ["重置奖励次数", "清空账号下角色的奖励次数限制。"]
  };
  const state = {
    accounts: { rows: [], loading: false, error: "", selected: "", query: "", support: null, supportLoading: false, supportError: "" },
    online: { rows: [], loading: false, error: "" },
    events: { tab: "events", loading: false, catalog: null, catalogError: "", promotions: null, promotionError: "", raids: null, raidError: "", configs: {}, configErrors: {}, welfare: null, welfareError: "" },
    tools: { loading: false, quick: null, quickError: "", adventure: null, adventureError: "" }
  };

  const enc = value => encodeURIComponent(String(value ?? ""));
  const fmt = value => Number(value || 0).toLocaleString("zh-CN");
  const pad = (value, length = 2) => String(value).padStart(length, "0");
  const settle = promise => promise.then(value => ({ value }), error => ({ error }));
  const currentDetail = () => (typeof detail !== "undefined" && detail ? detail.detail : null);
  const currentAccount = () => {
    const value = currentDetail();
    const select = document.querySelector("#accounts");
    return (value && value.account) || (select && select.value) || "";
  };
  const secondsText = seconds => {
    if (seconds == null || seconds === "") return "-";
    const date = new Date(Number(seconds) * 1000);
    return Number.isNaN(date.getTime()) ? String(seconds) : date.toLocaleString("zh-CN", { hour12: false });
  };
  const localInputText = seconds => {
    if (seconds == null || seconds === "") return "";
    const date = new Date(Number(seconds) * 1000);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  };
  const isoFromLocal = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString().replace(/\.\d{3}Z$/, "Z");
  };
  function banner(title, eyebrow, description, count, countLabel) {
    return `<div class="catalog-banner"><div><p class="eyebrow">${esc(eyebrow)}</p><h2>${esc(title)}</h2><p>${esc(description)}</p></div><span class="library-count">${count == null ? "—" : esc(count)}<small>${esc(countLabel)}</small></span></div>`;
  }
  function failure(error) {
    return `<p class="empty-cart danger">${esc(error && error.message ? error.message : String(error || "操作失败"))}</p>`;
  }
  async function reloadAccountsAndCharacter() {
    if (typeof loadAccounts === "function") await loadAccounts();
    render();
  }
  async function refreshCharacterView() {
    if (typeof reloadCharacter === "function") await reloadCharacter();
    else render();
  }

  /* ───────────── 账号管理 ───────────── */
  async function fetchAccountRows() {
    const rows = await GmApi.get("/api/accounts");
    if (!Array.isArray(rows)) throw new Error("账号列表返回了非数组。");
    return rows.map(row => ({
      account: row.account, disabled: Boolean(row.disabled),
      revision: row.revision, characters: Number(row.characters) || 0
    }));
  }
  async function loadAccountSupport(account) {
    if (!account) { state.accounts.support = null; state.accounts.supportError = ""; state.accounts.supportLoading = false; return; }
    state.accounts.support = null;
    state.accounts.supportError = "";
    state.accounts.supportLoading = true;
    try { state.accounts.support = await GmApi.get("/api/accounts/" + enc(account) + "/support"); }
    catch (error) { state.accounts.supportError = error.message; }
    finally { state.accounts.supportLoading = false; }
  }
  async function loadAccountsView() {
    state.accounts.rows = await fetchAccountRows();
    if (!state.accounts.rows.some(row => row.account === state.accounts.selected))
      state.accounts.selected = state.accounts.rows.length ? state.accounts.rows[0].account : "";
    await loadAccountSupport(state.accounts.selected);
  }
  async function enterAccounts() {
    state.accounts.loading = true;
    state.accounts.error = "";
    render();
    try { await loadAccountsView(); }
    catch (error) { state.accounts.error = error.message; }
    finally { state.accounts.loading = false; }
    render();
  }
  function selectedAccountRow() {
    return state.accounts.rows.find(row => row.account === state.accounts.selected) || null;
  }
  function renderAccounts() {
    const content = document.querySelector("#content");
    if (!content) return;
    const acc = state.accounts;
    if (!acc.rows.length && (acc.loading || acc.error)) {
      content.innerHTML = banner("账号管理", "ACCOUNT ADMIN", "注册账号、修改密码、启用或禁用账号，以及配置账号支援角色。", acc.loading ? "…" : "0", "个账号")
        + panel("账号管理", acc.loading ? '<p class="empty-cart">正在读取账号列表…</p>' : failure(acc.error), false);
      return;
    }
    const row = selectedAccountRow();
    const query = String(acc.query || "").trim().toLowerCase();
    const visible = acc.rows.filter(item => !query || item.account.toLowerCase().includes(query));
    const listBody = `<form id="opAccountFilterForm" class="search"><input id="opAccountFilter" value="${esc(acc.query)}" placeholder="按账号名筛选" aria-label="按账号名筛选"><button class="quiet" type="submit">筛选</button></form>
      ${!visible.length ? '<p class="empty-cart">没有匹配的账号。</p>' : `<div class="table-wrap"><table><thead><tr><th>登录账号</th><th>状态</th><th>角色数</th><th>账号版本</th><th>操作</th></tr></thead><tbody>${visible.map(item => `<tr>
        <td><strong>${esc(item.account)}</strong></td>
        <td>${item.disabled ? '<span class="pill danger">已禁用</span>' : '<span class="pill">正常</span>'}</td>
        <td>${fmt(item.characters)}</td><td>${esc(item.revision)}</td>
        <td><button type="button" class="quiet" data-op-account-select="${esc(item.account)}">${item.account === acc.selected ? "当前" : "管理"}</button></td>
      </tr>`).join("")}</tbody></table></div>`}`;
    let operationBody;
    if (!row) {
      operationBody = '<p class="empty-cart">先在上方选择一个账号。</p>';
    } else {
      const support = acc.support;
      let supportBody;
      if (acc.supportLoading) supportBody = '<p class="empty-cart">正在读取支援角色配置…</p>';
      else if (acc.supportError) supportBody = failure(acc.supportError);
      else if (!support) supportBody = '<p class="empty-cart">尚未读取支援角色配置。</p>';
      else {
        const characters = Array.isArray(support.characters) ? support.characters : [];
        const rows = characters.map(role => {
          const usable = Boolean(role.supported) && !role.current;
          const reason = role.current ? "当前出战角色不能同时作为自己的支援兵"
            : role.supported ? "可设为支援兵，按角色列表顺序生效" : "该职业尚未接通支援 AI";
          return `<label class="checkbox-label" title="${esc(reason)}"><input type="checkbox" name="opSupportCharacter" value="${esc(role.id)}"${role.selected ? " checked" : ""}${usable ? "" : " disabled"}><span>#${esc(role.id)} ${esc(role.name)} · Lv.${esc(role.level)} · 职业 ${esc(role.job)}/${esc(role.growType)}${role.current ? " · 当前出战" : ""}${role.supported ? (role.ai ? " · " + esc(role.ai) : "") : " · 不可支援"}</span></label>`;
        }).join("");
        supportBody = `<p class="notice">最多 ${esc(support.maxSlots ?? 3)} 名；当前已选 ${Array.isArray(support.characterIds) ? support.characterIds.length : 0} 名。支援配置版本 ${esc(support.revision)}，保存后下次进入地下城生效；不带入当前出战角色。</p>
          ${characters.length ? `<div class="gm-ops-checks">${rows}</div><div class="form-actions"><small>勾选顺序按上方角色顺序保存，最多 3 个不同角色。</small><button type="button" class="primary" id="opAccountSupportSave">保存支援角色</button></div>` : '<p class="empty-cart">此账号还没有角色，无法配置支援角色。</p>'}`;
      }
      operationBody = `<div class="form-grid">
          <label>登录账号<input readonly value="${esc(row.account)}"></label>
          <label>当前状态<input readonly value="${row.disabled ? "已禁用" : "正常"}"></label>
          <label>角色数量<input readonly value="${fmt(row.characters)}"></label>
          <label>账号版本<input readonly value="${esc(row.revision)}"></label>
        </div>
        <form id="opAccountPasswordForm" class="form-divider">
          <div class="form-grid">
            <label>新登录密码<input id="opAccountPassword" type="password" autocomplete="new-password" maxlength="256"></label>
            <label>说明<span class="muted">旧密码立即失效；不会把密码写入审计命令。</span></label>
          </div>
          <div class="form-actions"><small>账号在线或正被占用时服务端会拒绝。成功后再用新密码登录。</small><button class="primary" type="submit">修改密码</button></div>
        </form>
        <div class="form-actions form-divider">
          <small>${row.disabled ? "启用后账号可以重新登录，角色存档保留。" : "禁用后无法登录，角色存档保留；请先让该账号离线。"}</small>
          <button type="button" class="${row.disabled ? "quiet" : "danger-button"}" data-op-account-status="${row.disabled ? "enable" : "disable"}">${row.disabled ? "启用账号" : "禁用账号"}</button>
        </div>
        <hr class="form-divider">
        <h3>账号支援角色</h3>
        ${supportBody}`;
    }
    content.innerHTML = banner("账号管理", "ACCOUNT ADMIN", "注册账号、修改密码、启用或禁用账号，以及配置账号支援角色。", fmt(acc.rows.length), "个账号")
      + panel("账号列表", listBody)
      + panel("当前账号与支援角色", operationBody)
      + panel("注册新账号", `<form id="opAccountRegisterForm"><div class="form-grid">
          <label>登录账号<input id="opAccountRegisterAccount" maxlength="30" autocomplete="off" placeholder="1–30 位字母、数字、下划线或短横线"></label>
          <label>初始密码<input id="opAccountRegisterPassword" type="password" maxlength="256" autocomplete="new-password"></label>
        </div><div class="form-actions"><small>只新建账号，不覆盖已有账号的密码、状态或存档。</small><button class="primary" type="submit">注册账号</button></div></form>`);
    bindAccounts();
  }
  function bindAccounts() {
    const filter = document.querySelector("#opAccountFilterForm");
    if (filter) filter.onsubmit = event => {
      event.preventDefault();
      state.accounts.query = document.querySelector("#opAccountFilter").value.trim();
      render();
    };
    document.querySelectorAll("[data-op-account-select]").forEach(button => button.addEventListener("click", () => run(async () => {
      const account = button.dataset.opAccountSelect;
      state.accounts.selected = account;
      state.accounts.support = null;
      state.accounts.supportError = "";
      state.accounts.supportLoading = true;
      render();
      await loadAccountSupport(account);
      render();
    })));
    const register = document.querySelector("#opAccountRegisterForm");
    if (register) register.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        const account = document.querySelector("#opAccountRegisterAccount").value.trim();
        const password = document.querySelector("#opAccountRegisterPassword").value;
        if (!account) { feedback("请输入登录账号。", true); return; }
        if (!password) { feedback("请输入初始密码。", true); return; }
        if (!await confirmAction([`注册新账号：${account}`, "只创建新账号，不覆盖已有账号的密码、状态或存档。"])) return;
        const result = await GmApi.post("/api/accounts/register", { account, password, revision: 0 });
        reportSuccess(result && result.message ? result.message : "账号已注册", result);
        state.accounts.selected = result && result.account ? result.account : account;
        state.accounts.query = "";
        await loadAccountsView();
        render();
      });
    };
    const password = document.querySelector("#opAccountPasswordForm");
    if (password) password.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        const row = selectedAccountRow();
        const value = document.querySelector("#opAccountPassword").value;
        if (!row) return;
        if (!value) { feedback("请输入新登录密码。", true); return; }
        if (!await confirmAction([`修改账号 ${row.account} 的登录密码。`, "旧密码立即失效；请确认你仍能登录后再继续。"])) return;
        const result = await GmApi.post("/api/accounts/password", { account: row.account, password: value, revision: row.revision });
        reportSuccess(result && result.message ? result.message : "密码已更新", result);
        await loadAccountsView();
        render();
      });
    };
    const status = document.querySelector("[data-op-account-status]");
    if (status) status.addEventListener("click", () => run(async () => {
      const row = selectedAccountRow();
      if (!row) return;
      const disable = status.dataset.opAccountStatus === "disable";
      if (!await confirmAction([`${disable ? "禁用" : "启用"}账号 ${row.account}？`, disable ? "禁用后无法登录，角色存档保留；在线账号须先离线。" : "启用后账号可以重新登录。"])) return;
      const result = await GmApi.post("/api/accounts/status", { account: row.account, disabled: disable, revision: row.revision });
      reportSuccess(result && result.message ? result.message : "账号状态已更新", result);
      await loadAccountsView();
      render();
    }));
    const supportSave = document.querySelector("#opAccountSupportSave");
    if (supportSave) supportSave.addEventListener("click", () => run(async () => {
      const support = state.accounts.support;
      if (!support) return;
      const ids = [...document.querySelectorAll('input[name="opSupportCharacter"]:checked')].map(input => Number(input.value));
      if (ids.length > 3) { feedback("最多选择 3 个支援角色。", true); return; }
      if (new Set(ids).size !== ids.length) { feedback("支援角色不能重复。", true); return; }
      if (!await confirmAction([`保存账号 ${support.account} 的支援角色：${ids.length ? ids.map(id => "#" + id).join("、") : "无（清空）"}。`, "下次进入地下城时生效，不带入当前出战角色。"])) return;
      const result = await GmApi.post("/api/account-support", { account: support.account, revision: support.revision, characterIds: ids });
      reportSuccess("账号支援角色已保存", result);
      await loadAccountsView();
      render();
    }));
    document.querySelectorAll('input[name="opSupportCharacter"]').forEach(box => box.addEventListener("change", () => {
      const checked = [...document.querySelectorAll('input[name="opSupportCharacter"]:checked')];
      if (checked.length > 3) { box.checked = false; feedback("最多选择 3 个支援角色。", true); }
    }));
  }

  /* ───────────── 在线玩家 ───────────── */
  async function loadOnlineView() {
    const rows = await GmApi.get("/api/online");
    if (!Array.isArray(rows)) throw new Error("在线目录返回了非数组。");
    return rows;
  }
  async function enterOnline() {
    state.online.loading = true;
    state.online.error = "";
    render();
    try { state.online.rows = await loadOnlineView(); }
    catch (error) { state.online.error = error.message; }
    finally { state.online.loading = false; }
    render();
  }
  function renderOnline() {
    const content = document.querySelector("#content");
    if (!content) return;
    const online = state.online;
    const rows = Array.isArray(online.rows) ? online.rows : [];
    const body = online.loading && !rows.length
      ? '<p class="empty-cart">正在读取在线玩家…</p>'
      : online.error ? failure(online.error)
        : !rows.length ? '<p class="empty-cart">当前没有在线角色。</p>'
          : `<div class="table-wrap"><table><thead><tr><th>账号</th><th>角色</th><th>准备</th><th>阶段</th><th>会话状态</th><th>操作</th></tr></thead><tbody>${rows.map((row, index) => `<tr>
              <td><strong>${esc(row.account)}</strong></td>
              <td>#${esc(row.characterId)} · ${esc(row.name || "-")}</td>
              <td>${row.ready ? '<span class="pill">已就绪</span>' : '<span class="pill">未就绪</span>'}</td>
              <td>${esc(row.phase || "-")}</td>
              <td>${esc(row.userState || "-")}</td>
              <td><div class="gm-ops-actions"><button type="button" class="quiet" data-op-online-kick="${index}">踢回选角</button><button type="button" class="danger-button" data-op-online-disconnect="${index}">断开账号</button></div></td>
            </tr>`).join("")}</tbody></table></div>`;
    content.innerHTML = banner("在线玩家", "ONLINE SESSIONS", "查看当前在线会话；可踢回选角或断开连接，操作会立即记录审计。", fmt(rows.length), "个在线角色")
      + panel("在线列表", `${online.loading && rows.length ? '<p class="notice">正在更新在线列表…</p>' : ""}${body}`);
    document.querySelectorAll("[data-op-online-kick]").forEach(button => button.addEventListener("click", () => run(async () => {
      const row = state.online.rows[Number(button.dataset.opOnlineKick)];
      if (!row) return;
      if (!await confirmAction([`让账号 ${row.account} / 角色 ${row.name} 回到选角。`, "若角色正在游戏中，会立即中断当前地下城或战斗。"])) return;
      const result = await GmApi.post("/api/kick", { account: row.account, name: row.name });
      reportSuccess(`已请求让 ${row.name} 回到选角`, result);
      state.online.rows = await loadOnlineView();
      render();
    })));
    document.querySelectorAll("[data-op-online-disconnect]").forEach(button => button.addEventListener("click", () => run(async () => {
      const row = state.online.rows[Number(button.dataset.opOnlineDisconnect)];
      if (!row) return;
      if (!await confirmAction([`断开账号 ${row.account} 的在线连接。`, "该账号的所有在线角色都会下线，未保存的游戏内状态可能丢失。"])) return;
      const result = await GmApi.post("/api/disconnect", { account: row.account });
      reportSuccess(`已断开账号 ${row.account} 的连接`, result);
      state.online.rows = await loadOnlineView();
      render();
    })));
  }

  /* ───────────── 背包写操作 ───────────── */
  const refOf = item => `${item.list}:${item.slot}:${item.uidText || item.uid}`;
  function inventoryExtraPanel(data) {
    if (!data) return "";
    const items = Array.isArray(data.items) ? data.items : [];
    const deletable = items.filter(item => item.deletable && !item.locked);
    const editable = items.filter(item => !item.locked);
    const deleteList = deletable.length
      ? `<div class="gm-ops-checks">${deletable.map(item => `<label class="checkbox-label"><input type="checkbox" name="opInvRef" value="${esc(refOf(item))}"><span>${esc(item.listName || item.list)} · 槽位 ${esc(item.slot)} · <strong>${esc(item.name || "未命名")}</strong> ×${fmt(item.count)} · UID ${esc(item.uidText || item.uid)}</span></label>`).join("")}</div>`
      : '<p class="notice">当前没有可由 GM 删除的物品（锁定、不可删除或没有物品）。</p>';
    const editOptions = editable.map(item => `<option value="${esc(refOf(item))}">${esc(item.listName || item.list)} · 槽位 ${esc(item.slot)} · ${esc(item.name || "未命名")} (${esc(item.id)})</option>`).join("");
    return panel("物品删除 / 清空 / 编辑", `
      <p class="notice">删除与清空不可恢复；角色在线时勾选“先小退”才会自动回到选角后重试。编辑只提交与当前值不同的字段。</p>
      <label class="checkbox-label"><input type="checkbox" id="opInvReturnFirst"><span>角色在线时先强制小退（returnFirst）</span></label>
      <h3>删除物品</h3>
      ${deleteList}
      <div class="form-actions"><small>一次最多 20 件；服务端会再次检查锁定与删除规则。</small><button type="button" class="danger-button" id="opInvDelete"${deletable.length ? "" : " disabled"}>删除选中</button></div>
      <hr class="form-divider">
      <h3>清空容器</h3>
      <div class="form-grid">
        <label>容器<select id="opInvContainer">
          <option value="0">主背包（Main）</option>
          <option value="1">装扮栏（Avatar）</option>
          <option value="2">个人仓库（PersonalCargo）</option>
          <option value="7">宠物栏（Pet）</option>
          <option value="12">账号金库（AccountCargo，账号共享）</option>
        </select></label>
        <label>说明<span class="muted">只删除可删除且未锁定的物品；账号金库会影响同账号其他角色。</span></label>
      </div>
      <div class="form-actions"><small>清空后不能撤销。</small><button type="button" class="danger-button" id="opInvClear">清空该容器</button></div>
      <hr class="form-divider">
      <h3>编辑物品</h3>
      <div class="form-grid">
        <label>物品<select id="opInvEditSelect"><option value="">选择要编辑的物品</option>${editOptions}</select></label>
        <label>强化等级（0–31）<input id="opInvEditUpgrade" type="number" min="0" max="31" placeholder="留空不改"></label>
        <label>锻造等级（0–127）<input id="opInvEditRefine" type="number" min="0" max="127" placeholder="留空不改"></label>
        <label>增幅类型<select id="opInvEditAmpType">
          <option value="keep">保持不变</option>
          <option value="0">取消增幅（改回强化）</option>
          <option value="1">体力</option><option value="2">精神</option><option value="3">力量</option><option value="4">智力</option>
        </select></label>
        <label>异次元值（1–65535）<input id="opInvEditAmpValue" type="number" min="1" max="65535" placeholder="选择增幅类型后填写" disabled></label>
        <label>能力值（时装，0–65535）<input id="opInvEditAbility" type="number" min="0" max="65535" placeholder="留空不改"></label>
        <label>堆叠数量（1–99999）<input id="opInvEditCount" type="number" min="1" max="99999" placeholder="留空不改"></label>
        <label>到期时间（Unix 秒，留空不改）<input id="opInvEditExpire" type="number" min="1" placeholder="例如 1798761600"></label>
        <label class="checkbox-label"><input type="checkbox" id="opInvEditClearPeriod"><span>改为不过期（period:off）</span></label>
      </div>
      <p class="notice">强化/锻造/增幅只对对应装备生效；能力值只对时装生效；数量只对可堆叠物品生效。服务端拒绝时整件物品保持原样。</p>
      <div class="form-actions"><small>编辑会重新读取当前物品并校验实例 UID，迟到请求不会改到新物品。</small><button type="button" class="primary" id="opInvEditSave">保存修改</button></div>`);
  }
  function bindInventoryExtra(data) {
    if (!data) return;
    const value = currentDetail();
    if (!value) return;
    const items = Array.isArray(data.items) ? data.items : [];
    const byRef = new Map(items.map(item => [refOf(item), item]));
    const returnFirst = () => Boolean(document.querySelector("#opInvReturnFirst") && document.querySelector("#opInvReturnFirst").checked);
    const deleteButton = document.querySelector("#opInvDelete");
    if (deleteButton) deleteButton.addEventListener("click", () => run(async () => {
      const refs = [...document.querySelectorAll('input[name="opInvRef"]:checked')].map(input => input.value);
      if (!refs.length) { feedback("请先勾选要删除的物品。", true); return; }
      if (refs.length > 20) { feedback("一次最多删除 20 件物品。", true); return; }
      if (!await confirmAction([`删除账号 ${value.account} / 角色 ${value.name} 的 ${refs.length} 件物品。`, "删除后不可恢复；锁定或实例已变化的物品会被服务端整批拒绝。"])) return;
      const result = await GmApi.post("/api/items/delete", { account: value.account, name: value.name, refs, returnFirst: returnFirst() });
      reportSuccess("物品删除请求已完成", result);
      await loadInventory(true);
    }));
    const clearButton = document.querySelector("#opInvClear");
    if (clearButton) clearButton.addEventListener("click", () => run(async () => {
      const container = Number(document.querySelector("#opInvContainer").value);
      const label = document.querySelector("#opInvContainer").selectedOptions[0].textContent;
      if (!await confirmAction([`清空账号 ${value.account} / 角色 ${value.name} 的容器：${label}。`, container === 12 ? "账号金库为账号共享，会影响同账号其他角色。" : "清理后不可恢复；锁定物品会保留。"])) return;
      const result = await GmApi.post("/api/items/clear", { account: value.account, name: value.name, container, returnFirst: returnFirst() });
      reportSuccess("容器清理请求已完成", result);
      await loadInventory(true);
    }));
    const select = document.querySelector("#opInvEditSelect");
    const ampType = document.querySelector("#opInvEditAmpType");
    const ampValue = document.querySelector("#opInvEditAmpValue");
    const clearPeriod = document.querySelector("#opInvEditClearPeriod");
    const fill = () => {
      if (!select) return;
      const item = byRef.get(select.value);
      const set = (id, text) => { const element = document.querySelector(id); if (element) element.value = text; };
      if (!item) { set("#opInvEditUpgrade", ""); set("#opInvEditRefine", ""); set("#opInvEditAbility", ""); set("#opInvEditCount", ""); set("#opInvEditExpire", ""); if (ampType) ampType.value = "keep"; if (ampValue) { ampValue.value = ""; ampValue.disabled = true; } if (clearPeriod) clearPeriod.checked = false; return; }
      set("#opInvEditUpgrade", String(item.upgrade ?? 0));
      set("#opInvEditRefine", String(item.refine ?? 0));
      set("#opInvEditAbility", item.ability ? String(item.ability) : "0");
      set("#opInvEditCount", String(item.count ?? 1));
      set("#opInvEditExpire", item.expire ? String(item.expire) : "");
      if (ampType) ampType.value = "keep";
      if (ampValue) { ampValue.value = ""; ampValue.disabled = true; }
      if (clearPeriod) clearPeriod.checked = false;
    };
    if (select) select.addEventListener("change", fill);
    if (ampType) ampType.addEventListener("change", () => {
      if (ampValue) {
        ampValue.disabled = ampType.value === "keep" || ampType.value === "0";
        if (ampValue.disabled) ampValue.value = "";
      }
    });
    const save = document.querySelector("#opInvEditSave");
    if (save) save.addEventListener("click", () => run(async () => {
      const item = select ? byRef.get(select.value) : null;
      if (!item) { feedback("请选择要编辑的物品。", true); return; }
      const body = { account: value.account, name: value.name, list: Number(item.list), slot: Number(item.slot), uid: String(item.uidText ?? item.uid), returnFirst: returnFirst() };
      const changes = [];
      const read = id => { const element = document.querySelector(id); return element ? element.value.trim() : ""; };
      const numberChange = (id, current, key, label) => {
        const raw = read(id);
        if (raw === "") return;
        const next = Number(raw);
        if (!Number.isInteger(next)) { throw new Error(label + "须为整数。"); }
        if (next !== Number(current || 0)) { body[key] = next; changes.push(`${label} ${current || 0} → ${next}`); }
      };
      try {
        numberChange("#opInvEditUpgrade", item.upgrade, "upgrade", "强化等级");
        numberChange("#opInvEditRefine", item.refine, "refine", "锻造等级");
        numberChange("#opInvEditAbility", item.ability, "ability", "能力值");
        numberChange("#opInvEditCount", item.count, "count", "数量");
      } catch (error) { feedback(error.message, true); return; }
      const type = ampType ? Number(ampType.value) : 0;
      if (ampType && ampType.value !== "keep") {
        if (type === 0) {
          if (Number(item.amplifyType || 0) !== 0) { body.amp = "amp:0:0"; changes.push("取消增幅"); }
        } else {
          const next = Number(ampValue ? ampValue.value : "");
          if (!Number.isInteger(next) || next < 1 || next > 65535) { feedback("增幅异次元值须为 1–65535。", true); return; }
          if (type !== Number(item.amplifyType || 0) || next !== Number(item.amplifyValue || 0)) {
            body.amp = `amp:${type}:${next}`; changes.push(`增幅类型/异次元值改为 ${type}/${next}`);
          }
        }
      }
      if (clearPeriod && clearPeriod.checked) {
        body.clearPeriod = true; changes.push("期限改为不过期");
      } else {
        const raw = read("#opInvEditExpire");
        if (raw !== "") {
          const next = Number(raw);
          if (!Number.isInteger(next) || next < 1) { feedback("到期时间须为正整数 Unix 秒。", true); return; }
          if (next !== Number(item.expire || 0)) { body.expire = next; changes.push(`到期时间 ${secondsText(item.expire)} → ${secondsText(next)}`); }
        }
      }
      if (!changes.length) { feedback("没有修改项。", true); return; }
      if (!await confirmAction([`编辑账号 ${value.account} / 角色 ${value.name} 的物品「${item.name || "#" + item.id}」：`, ...changes])) return;
      const result = await GmApi.post("/api/items/edit", body);
      reportSuccess("物品属性已保存", result);
      await loadInventory(true);
    }));
  }

  /* ───────────── 邮箱写操作 ───────────── */
  function mailExtraPanel(data) {
    if (!data) return "";
    const mails = Array.isArray(data.mails) ? data.mails : [];
    const deletable = mails.filter(mail => mail.deletable).length;
    const list = mails.length ? `<div class="gm-ops-checks">${mails.map(mail => {
      const attachments = Array.isArray(mail.attachments) ? mail.attachments.length : 0;
      return `<label class="checkbox-label"><input type="checkbox" name="opMailPick" value="${esc(mail.id)}" data-op-mail-deletable="${mail.deletable ? "1" : "0"}"${mail.deletable ? "" : " disabled"}><span>#${esc(mail.id)} · ${esc(mail.sender || "-")} · ${esc(mail.text || "（无正文）")} · 金币 ${fmt(mail.gold)} · 附件 ${fmt(attachments)}${mail.deletable ? "" : " · 不可删除"}</span></label>`;
    }).join("")}</div>` : '<p class="empty-cart">邮箱是空的。</p>';
    return panel("邮件操作", `
      <p class="notice">删除邮件会检查未领取金币与附件；默认只能删除空邮件。勾选“强制删除”后才会删除带金币/附件的邮件，且不可恢复。</p>
      <label class="checkbox-label"><input type="checkbox" id="opMailReturnFirst"><span>角色在线时先强制小退（returnFirst）</span></label>
      <label class="checkbox-label"><input type="checkbox" id="opMailForce"><span>强制删除（忽略未领取的金币、附件和过期状态）</span></label>
      ${list}
      <div class="form-actions"><small>当前可安全删除 ${fmt(deletable)} 封；一次最多选择 20 封。</small>
        <button type="button" class="danger-button" id="opMailDelete">删除选中</button>
        <button type="button" class="quiet" id="opMailDeleteAll">清理全部可删除邮件</button>
      </div>
      <hr class="form-divider">
      <h3>发送金币邮件</h3>
      <form id="opMailGoldForm">
        <div class="form-grid">
          <label>金币（1–2000000000）<input id="opMailGold" type="number" min="1" max="2000000000"></label>
          <label>正文（最多 60 字）<input id="opMailGoldText" maxlength="60" placeholder="开发GM发放金币"></label>
        </div>
        <div class="form-actions"><small>金币邮件走真实邮箱投递；在线角色会收到新邮件提醒。</small><button class="primary" type="submit">发送金币邮件</button></div>
      </form>`);
  }
  function bindMailExtra(data) {
    if (!data) return;
    const value = currentDetail();
    if (!value) return;
    const force = document.querySelector("#opMailForce");
    const returnFirst = () => Boolean(document.querySelector("#opMailReturnFirst") && document.querySelector("#opMailReturnFirst").checked);
    const syncForce = () => {
      document.querySelectorAll('input[name="opMailPick"]').forEach(input => {
        input.disabled = !(force && force.checked) && input.dataset.opMailDeletable !== "1";
      });
    };
    if (force) force.addEventListener("change", syncForce);
    const remove = async (body, message) => {
      const result = await GmApi.post("/api/mails/delete", body);
      reportSuccess(message, result);
      await loadMailbox(true);
    };
    const deleteButton = document.querySelector("#opMailDelete");
    if (deleteButton) deleteButton.addEventListener("click", () => run(async () => {
      const ids = [...document.querySelectorAll('input[name="opMailPick"]:checked')].map(input => Number(input.value));
      if (!ids.length) { feedback("请先勾选要删除的邮件。", true); return; }
      if (ids.length > 20) { feedback("一次最多删除 20 封邮件。", true); return; }
      const forced = Boolean(force && force.checked);
      if (!await confirmAction([`删除账号 ${value.account} / 角色 ${value.name} 的 ${ids.length} 封邮件。`, forced ? "已勾选强制删除：其中的金币和附件会一并销毁，不可恢复。" : "只删除空邮件；带金币/附件的邮件会被服务端拒绝。"])) return;
      await remove({ account: value.account, name: value.name, ids, force: forced, returnFirst: returnFirst() }, "邮件删除请求已完成");
    }));
    const allButton = document.querySelector("#opMailDeleteAll");
    if (allButton) allButton.addEventListener("click", () => run(async () => {
      if (!await confirmAction([`清理账号 ${value.account} / 角色 ${value.name} 的全部可删除邮件。`, "只清理无金币、无附件且未过期的邮件；不会强制删除其他邮件。"])) return;
      await remove({ account: value.account, name: value.name, all: true, force: false, returnFirst: returnFirst() }, "可删除邮件已清理");
    }));
    const goldForm = document.querySelector("#opMailGoldForm");
    if (goldForm) goldForm.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        const gold = Number(document.querySelector("#opMailGold").value);
        const text = document.querySelector("#opMailGoldText").value.trim();
        if (!Number.isInteger(gold) || gold < 1 || gold > 2_000_000_000) { feedback("金币须为 1–2000000000 的整数。", true); return; }
        if (text.length > 60) { feedback("邮件正文最多 60 个字。", true); return; }
        if (!await confirmAction([`给账号 ${value.account} / 角色 ${value.name} 发送金币邮件：${fmt(gold)} 金币。`, text ? `正文：${text}` : "正文使用默认文字。"])) return;
        const result = await GmApi.post("/api/mail/gold", { account: value.account, name: value.name, gold, text: text || null });
        reportSuccess("金币邮件已发送", result);
        await loadMailbox(true);
      });
    };
  }

  /* ───────────── 活动与配置 ───────────── */
  function promotionList() {
    const events = state.events;
    if (Array.isArray(events.promotions)) return events.promotions;
    const related = events.catalog && events.catalog.relatedBusiness;
    return related && Array.isArray(related.promotions) ? related.promotions : [];
  }
  async function loadEventsView() {
    const results = await Promise.all([
      settle(GmApi.get("/api/events/catalog")),
      settle(GmApi.get("/api/events/promotions")),
      settle(GmApi.get("/api/raid-windows")),
      ...CONFIG_NAMES.map(name => settle(GmApi.get("/api/configurations/" + enc(name)))),
      settle(GmApi.get("/api/auto-welfare"))
    ]);
    const [catalog, promotions, raids, ...tail] = results;
    const welfareResult = tail.pop();
    const configs = tail;
    const events = state.events;
    if (catalog.error) events.catalogError = catalog.error.message;
    else { events.catalog = catalog.value; events.catalogError = ""; }
    if (promotions.error) events.promotionError = promotions.error.message;
    else { events.promotions = promotions.value ?? null; events.promotionError = ""; }
    if (raids.error) { events.raidError = raids.error.message; events.raids = null; }
    else { events.raids = raids.value ?? null; events.raidError = ""; }
    CONFIG_NAMES.forEach((name, index) => {
      const item = configs[index];
      if (item.error) { events.configErrors[name] = item.error.message; events.configs[name] = null; }
      else { events.configErrors[name] = ""; events.configs[name] = item.value ?? null; }
    });
    if (welfareResult.error) { events.welfare = null; events.welfareError = welfareResult.error.message; }
    else { events.welfare = welfareResult.value ?? null; events.welfareError = ""; }
  }
  async function enterEvents() {
    state.events.loading = true;
    render();
    try { await loadEventsView(); }
    finally { state.events.loading = false; }
    render();
  }
  function configDraft(name, data) {
    if (name === "raid-start") return { Minimum: data.minimum ?? null };
    return { Enabled: Boolean(data.enabled), Rules: data.rules ?? [] };
  }
  function configMeta(name, data) {
    if (name === "monster-ai")
      return `生效范围 ${data.effective || "-"} · 全部地下城 ${data.allDungeons} · 生命/防御 ${data.healthDefense}`;
    if (name === "drop-control")
      return `生效 ${data.effective || "-"} · 版本 ${data.version ?? "-"} · 地狱装备倍率 ${data.hellEquipmentMultiplier} · 低品质过滤 ${data.lowQualityFilters}`;
    return `当前下限 ${data.minimum ?? "默认"} · 生效下限 ${data.effectiveMinimum ?? "默认"} · 最大人数 ${data.maximum ?? "-"} · 保存后需重启 ${data.restartRequired ? "是" : "否"}`;
  }
  function eventCard(event) {
    const id = Number(event.id);
    const current = event.state;
    const modeNames = { on: "手动开启", off: "手动关闭", auto: "自动", schedule: "定时" };
    const mode = current && current.mode ? current.mode : "";
    const modeText = modeNames[mode] || mode;
    const stateText = event.stateError
      ? `<span class="pill danger">读取失败</span><span class="gm-ops-subtle">${esc(event.stateError)}</span>`
      : current
        ? `<span class="pill ${current.active ? "success" : "neutral"}"><i class="dot ${current.active ? "success" : ""}" aria-hidden="true"></i>${current.active ? "生效中" : "未生效"}</span>`
          + (modeText ? `<span class="pill tertiary">${esc(modeText)}</span>` : "")
          + `<span class="gm-ops-subtle">版本 ${esc(current.revision)}</span>`
          + (current.startsAt ? `<span class="gm-ops-subtle">开始 ${esc(secondsText(current.startsAt))}</span>` : "")
          + (current.endsAt ? `<span class="gm-ops-subtle">结束 ${esc(secondsText(current.endsAt))}</span>` : "")
        : '<span class="pill neutral">暂无状态</span>';
    const modeButton = (op, label) => `<button type="button" class="${mode === op ? "active" : ""}" data-op-event-op="${op}" data-op-event-id="${id}" aria-pressed="${mode === op}">${label}</button>`;
    const scheduled = mode === "schedule";
    const control = event.supportsControl === false ? `<p class="notice">${esc(event.controlReason || "该活动未开放控制。")}</p>` : `
      <div class="gm-ops-actions event-actions">
        <div class="seg" role="group" aria-label="${esc(event.name || "#" + id)} 状态控制">
          ${modeButton("on", "开启")}${modeButton("off", "关闭")}${modeButton("auto", "恢复自动")}
        </div>
        ${id === 312 || id === 2520 ? `<button type="button" class="quiet event-reset" data-op-event-default="${id}">初始化默认</button>` : ""}
      </div>
      ${event.supportsSchedule ? `<div class="form-grid gm-ops-schedule">
        <label>定时开始（本地时间）<input type="datetime-local" step="1" data-op-event-start="${id}" value="${esc(localInputText(current && current.startsAt))}"></label>
        <label>定时结束（本地时间）<input type="datetime-local" step="1" data-op-event-end="${id}" value="${esc(localInputText(current && current.endsAt))}"></label>
        <div class="form-actions"><small>按浏览器本地时区换算为 UTC；开始须早于结束。</small><button type="button" class="quiet${scheduled ? " is-current" : ""}" data-op-event-op="schedule" data-op-event-id="${id}" aria-pressed="${scheduled}">${scheduled ? "更新定时" : "设置定时"}</button></div>
      </div>` : ""}`;
    return `<article class="gm-ops-event">
      <div class="gm-ops-event-head"><h3>${esc(event.name || "#" + id)} <small>#${id}</small></h3><div>${stateText}</div></div>
      ${event.purpose ? `<p>${esc(event.purpose)}</p>` : ""}
      ${event.conditions ? `<p class="gm-ops-subtle">条件：${esc(event.conditions)}</p>` : ""}
      ${control}
    </article>`;
  }
  function raidRowHtml(row = { weekday: 1, start: "00:00", end: "24:00" }) {
    const weekday = Number(row.weekday) || 1;
    const options = [1, 2, 3, 4, 5, 6, 7].map(day => `<option value="${day}"${day === weekday ? " selected" : ""}>周${"一二三四五六日"[day - 1]}</option>`).join("");
    return `<tr data-op-raid-row><td><select data-op-raid-field="weekday">${options}</select></td><td><input data-op-raid-field="start" maxlength="5" value="${esc(row.start || "00:00")}" placeholder="00:00"></td><td><input data-op-raid-field="end" maxlength="5" value="${esc(row.end || "24:00")}" placeholder="24:00"></td><td><button type="button" class="quiet" data-op-raid-remove>移除</button></td></tr>`;
  }
  function setWelfareRowError(row, message) {
    if (!row) return;
    row.classList.toggle("is-invalid", Boolean(message));
    const error = row.querySelector(".welfare-row-error");
    if (error) { error.textContent = message || ""; error.hidden = !message; }
    row.querySelectorAll("input").forEach(input => {
      if (message) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    });
  }
  function clearWelfareRowErrors() {
    document.querySelectorAll("#opWelfareItems tr.is-invalid").forEach(row => setWelfareRowError(row, ""));
  }
  function welfareItemRowHtml(row) {
    const item = row && typeof row === "object" ? row : {};
    return `<tr data-welfare-row><td><input data-welfare-field="itemId" inputmode="numeric" maxlength="10" value="${item.itemId ? esc(item.itemId) : ""}" aria-label="物品 ID" placeholder="物品 ID"></td><td><input data-welfare-field="count" type="number" inputmode="numeric" min="1" max="99999" value="${item.count ? esc(item.count) : 1}" aria-label="数量"></td><td><span data-welfare-name>${esc(item.name || "保存后校验")}</span><span class="welfare-row-error" role="alert" hidden></span></td><td><button type="button" class="quiet" data-welfare-remove>移除</button></td></tr>`;
  }
  function renderEvents() {
    const content = document.querySelector("#content");
    if (!content) return;
    const events = state.events;
    const catalog = events.catalog;
    const catalogEvents = catalog && Array.isArray(catalog.events) ? catalog.events : [];
    let eventsBody;
    if (events.loading && !catalogEvents.length) eventsBody = '<p class="empty-cart">正在读取活动目录…</p>';
    else if (events.catalogError) eventsBody = failure(events.catalogError);
    else if (!catalogEvents.length) eventsBody = '<p class="empty-cart">服务端没有已注册的活动。</p>';
    else eventsBody = `<div class="gm-ops-events">${catalogEvents.map(eventCard).join("")}</div>`;

    const welfare = events.welfare;
    let welfareBody;
    if (events.welfareError) welfareBody = failure(events.welfareError);
    else if (!welfare || typeof welfare !== "object") welfareBody = '<p class="empty-cart">尚未读取自动福利。</p>';
    else {
      const welfareItems = Array.isArray(welfare.items) ? welfare.items : [];
      welfareBody = `<div class="gm-ops-config">
        <h3>新角色自动福利 ${welfare.enabled ? '<span class="pill success">已开启</span>' : '<span class="pill">已关闭</span>'} <span class="pill">版本 ${esc(welfare.revision)}</span></h3>
        <p class="gm-ops-subtle">开启后，新创建的角色会自动收到配置的物品邮件；只对开启后新建的角色生效，不追溯已有角色。发放记录持久化，后台每 5 秒检查一次。每项物品通过现有 GM 邮件通道单独发一封（发送者显示“开发GM”）。</p>
        <form id="opWelfareForm">
          <div class="form-grid">
            <label class="checkbox-label"><input type="checkbox" id="opWelfareEnabled"${welfare.enabled ? " checked" : ""}><span>启用自动福利</span></label>
            <label>发放范围<select id="opWelfareMode"><option value="perCharacter"${welfare.mode === "perCharacter" ? " selected" : ""}>每个新角色一次</option><option value="perAccount"${welfare.mode === "perAccount" ? " selected" : ""}>每个账号仅首个新角色一次</option></select></label>
          </div>
          <div class="table-wrap"><table><thead><tr><th>物品 ID</th><th>数量</th><th>物品</th><th>操作</th></tr></thead><tbody id="opWelfareItems">${welfareItems.map(welfareItemRowHtml).join("")}</tbody></table></div>
          <div class="form-actions"><button type="button" class="quiet" id="opWelfareAddItem">添加物品</button><small>最多 10 种；装备数量 1–10，道具不超过堆叠上限。物品 ID 可在物品资源库中查找。</small></div>
          <p class="gm-ops-subtle">已发放 ${fmt(welfare.deliveredCount)} 人次${welfare.lastGrant ? ` · 最近：${esc(welfare.lastGrant)}${welfare.lastGrantAt ? "（" + esc(secondsText(welfare.lastGrantAt)) + "）" : ""}` : ""}${welfare.lastError ? " · 最近错误：" + esc(welfare.lastError) : ""}</p>
          <div class="form-actions"><small>「清空已发放记录」只影响之后的新角色，不会立即补发已有角色。</small><div><button type="button" class="quiet" id="opWelfareReset">清空已发放记录</button><button type="button" class="primary" id="opWelfareSave">保存自动福利设置</button></div></div>
        </form>
      </div>`;
    }

    const promos = promotionList();
    const businesses = catalog && catalog.relatedBusiness && Array.isArray(catalog.relatedBusiness.businesses) ? catalog.relatedBusiness.businesses : [];
    const promoBody = `${events.promotionError ? `<p class="notice">读礼包活动失败：${esc(events.promotionError)}</p>` : ""}
      ${promos.length ? `<div class="table-wrap"><table><thead><tr><th>礼包活动</th><th>状态</th><th>说明</th><th>版本</th><th>操作</th></tr></thead><tbody>${promos.map((row, index) => `<tr>
        <td><strong>${esc(row.name || row.key || "礼包活动")}</strong><small>${esc(row.purpose || "")}</small></td>
        <td>${esc(row.statusText || (row.enabled ? "已开启" : "已关闭"))}${row.active ? ' <span class="pill">生效中</span>' : ""}</td>
        <td>${esc(row.reason || row.controlReason || "-")}</td><td>${esc(row.revision ?? "-")}</td>
        <td><button type="button" class="quiet" data-op-promotion="${index}"${row.supportsControl ? "" : " disabled"}>${row.enabled ? "停用" : "启用"}</button></td>
      </tr>`).join("")}</tbody></table></div>` : '<p class="empty-cart">服务端没有可控制的礼包活动。</p>'}
      ${businesses.length ? `<h3>关联业务（只读）</h3><div class="table-wrap"><table><thead><tr><th>业务</th><th>说明</th><th>状态</th></tr></thead><tbody>${businesses.map(row => `<tr><td>${esc(row.name || row.key || "-")}</td><td>${esc(row.purpose || "")}</td><td>${row.supportsControl ? "可控制" : esc(row.controlReason || "只读")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;

    const configBody = CONFIG_NAMES.map(name => {
      if (events.configErrors[name]) return `<div class="gm-ops-config"><h3>${esc(CONFIG_LABELS[name])} <small>${esc(name)}</small></h3>${failure(events.configErrors[name])}</div>`;
      const data = events.configs[name];
      if (!data) return `<div class="gm-ops-config"><h3>${esc(CONFIG_LABELS[name])} <small>${esc(name)}</small></h3><p class="empty-cart">尚未读取。</p></div>`;
      return `<div class="gm-ops-config">
        <h3>${esc(CONFIG_LABELS[name])} <small>${esc(name)}</small> <span class="pill">版本 ${esc(data.revision)}</span></h3>
        <p class="gm-ops-subtle">${esc(configMeta(name, data))}</p>
        <label>运行配置 JSON<textarea id="opConfig-${esc(name)}" class="gm-ops-json" spellcheck="false">${esc(JSON.stringify(configDraft(name, data), null, 2))}</textarea></label>
        <div class="form-actions"><small>保存使用 expectedRevision=${esc(data.revision)}；配置被其他操作修改时会拒绝。</small><button type="button" class="primary" data-op-config-save="${esc(name)}">保存 ${esc(CONFIG_LABELS[name])}</button></div>
      </div>`;
    }).join("");

    const raids = events.raids;
    let raidBody;
    if (events.raidError) raidBody = failure(events.raidError);
    else if (!raids) raidBody = '<p class="empty-cart">尚未读取团本时段。</p>';
    else raidBody = `<div id="opRaidEditor">${Object.keys(RAID_LABELS).map(key => {
      const rows = Array.isArray(raids[key]) ? raids[key] : [];
      return `<div class="gm-ops-raid" data-op-raid="${key}">
        <h3>${esc(RAID_LABELS[key])} <small>${esc(key)}</small> <button type="button" class="quiet" data-op-raid-add="${key}">添加时段</button></h3>
        <div class="table-wrap"><table><thead><tr><th>星期</th><th>开始（UTC+8）</th><th>结束（UTC+8）</th><th>操作</th></tr></thead><tbody>${rows.map(raidRowHtml).join("")}</tbody></table></div>
      </div>`;
    }).join("")}
      <div class="form-actions"><small>时刻按 UTC+8；结束不含在时段内，结束可为 24:00。空数组表示该团本全关。</small><button type="button" class="primary" id="opRaidSave">保存团本时段</button></div>
    </div>`;

    const tabKeys = ["events", "promo", "config", "raid", "welfare"];
    const currentTab = tabKeys.includes(events.tab) ? events.tab : "events";
    const tabs = [
      ["events", "活动开关", catalogEvents.length],
      ["promo", "礼包活动", promos.length],
      ["config", "运行配置", CONFIG_NAMES.length],
      ["raid", "团本时段", Object.keys(RAID_LABELS).length],
      ["welfare", "自动福利", welfare && typeof welfare === "object" ? (welfare.enabled ? "开" : "关") : "—"]
    ];
    const tabBar = `<div class="tabs gm-ops-tabs" role="tablist" aria-label="活动与配置分区">${tabs.map(([key, label, count]) =>
      `<button type="button" role="tab" class="tab${key === currentTab ? " active" : ""}" id="opEventsTab-${key}" aria-selected="${key === currentTab}" aria-controls="opEventsPane-${key}" tabindex="${key === currentTab ? "0" : "-1"}" data-op-events-tab="${key}">${label}<span class="count">${count}</span></button>`).join("")}</div>`;
    const pane = (key, title, body) => `<div class="gm-tab-pane" id="opEventsPane-${key}" role="tabpanel" aria-labelledby="opEventsTab-${key}"${key === currentTab ? "" : " hidden"}>${panel(title, body)}</div>`;
    content.innerHTML = banner("活动与配置", "EVENT CONTROL", "管理活动开关、礼包活动、运行配置与团本每周时段；每次变更需二次确认并记录审计。", fmt(catalogEvents.length), "个已注册活动")
      + tabBar
      + pane("events", "活动总览", eventsBody)
      + pane("promo", "礼包活动", promoBody)
      + pane("config", "运行配置", configBody)
      + pane("raid", "团本每周入场时段", raidBody)
      + pane("welfare", "自动福利", welfareBody);
    bindEvents();
  }
  function bindEvents() {
    // 事件页分区：活动 / 礼包 / 运行配置 / 团本时段。切换只显隐面板，不重新请求；刷新或操作后由 state.events.tab 记住当前分区。
    const tabs = [...document.querySelectorAll("[data-op-events-tab]")];
    const selectTab = (key, focus = false) => {
      state.events.tab = key;
      tabs.forEach(tab => {
        const on = tab.dataset.opEventsTab === key;
        tab.classList.toggle("active", on);
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      });
      document.querySelectorAll(".gm-tab-pane").forEach(pane => { pane.hidden = pane.id !== "opEventsPane-" + key; });
    };
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => selectTab(tab.dataset.opEventsTab));
      tab.addEventListener("keydown", event => {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        let next = index;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        selectTab(tabs[next].dataset.opEventsTab, true);
      });
    });
    document.querySelectorAll("[data-op-event-op]").forEach(button => button.addEventListener("click", () => run(async () => {
      const id = Number(button.dataset.opEventId);
      const op = button.dataset.opEventOp;
      const event = (state.events.catalog && state.events.catalog.events || []).find(row => Number(row.id) === id);
      const label = event ? event.name : "#" + id;
      const body = { id, op };
      const lines = [`活动 ${label}（#${id}）：${{ on: "开启", off: "关闭", auto: "恢复自动", schedule: "设置定时" }[op] || op}`];
      if (op === "schedule") {
        const startInput = document.querySelector(`[data-op-event-start="${id}"]`);
        const endInput = document.querySelector(`[data-op-event-end="${id}"]`);
        const start = isoFromLocal(startInput && startInput.value);
        const end = isoFromLocal(endInput && endInput.value);
        if (!start || !end) { feedback("请填写完整的开始和结束时间。", true); return; }
        body.start = start; body.end = end;
        lines.push(`开始：${startInput.value.replace("T", " ")}`, `结束：${endInput.value.replace("T", " ")}`);
      }
      if (!await confirmAction(lines)) return;
      const result = await GmApi.post("/api/events", body);
      reportSuccess("活动状态已更新", result);
      await loadEventsView();
      render();
    })));
    document.querySelectorAll("[data-op-event-default]").forEach(button => button.addEventListener("click", () => run(async () => {
      const id = Number(button.dataset.opEventDefault);
      if (!await confirmAction([`初始化活动 #${id} 的默认状态。`, "只支持 312 / 2520 的首次默认初始化；已有自定义状态时由服务端决定是否允许。"])) return;
      const current = await GmApi.status();
      const result = await GmApi.post("/api/events/default", { id, expectedPid: current.pid });
      reportSuccess("活动默认状态已初始化", result);
      await loadEventsView();
      render();
    })));
    document.querySelectorAll("[data-op-promotion]").forEach(button => button.addEventListener("click", () => run(async () => {
      const row = promotionList()[Number(button.dataset.opPromotion)];
      if (!row) return;
      if (!await confirmAction([`${row.enabled ? "停用" : "启用"}礼包活动：${row.name || row.key}。`, row.reason || row.controlReason || "服务端会重新校验真实商品、奖励与消费者。"])) return;
      const result = await GmApi.post("/api/events/promotions", { scope: row.scope, expectedRevision: row.revision, enabled: !row.enabled });
      reportSuccess("礼包活动状态已更新", result);
      await loadEventsView();
      render();
    })));
    document.querySelectorAll("[data-op-config-save]").forEach(button => button.addEventListener("click", () => run(async () => {
      const name = button.dataset.opConfigSave;
      const data = state.events.configs[name];
      const textarea = document.getElementById("opConfig-" + name);
      if (!data || !textarea) return;
      let configuration;
      try { configuration = JSON.parse(textarea.value); }
      catch (error) { feedback("JSON 解析失败：" + error.message, true); return; }
      if (!configuration || typeof configuration !== "object" || Array.isArray(configuration)) { feedback("运行配置必须是 JSON 对象。", true); return; }
      if (!await confirmAction([`保存运行配置：${CONFIG_LABELS[name]}（${name}）。`, `当前版本 ${data.revision}；若配置已被其他操作修改，服务端会拒绝。`])) return;
      const result = await GmApi.post("/api/configurations/" + enc(name), { expectedRevision: data.revision, configuration });
      reportSuccess("运行配置已保存", result);
      await loadEventsView();
      render();
    })));
    const welfareForm = document.querySelector("#opWelfareForm");
    if (welfareForm) {
      const welfareItems = document.querySelector("#opWelfareItems");
      const addWelfare = document.querySelector("#opWelfareAddItem");
      if (addWelfare) addWelfare.addEventListener("click", () => {
        if (!welfareItems) return;
        if (welfareItems.querySelectorAll("tr").length >= 10) { feedback("自动福利最多配置 10 种物品。", true); return; }
        welfareItems.insertAdjacentHTML("beforeend", welfareItemRowHtml({}));
      });
      if (welfareItems) welfareItems.addEventListener("click", event => {
        const remove = event.target.closest("[data-welfare-remove]");
        if (!remove) return;
        const row = remove.closest("tr");
        if (row) row.remove();
      });
      const welfareSave = document.querySelector("#opWelfareSave");
      if (welfareSave) welfareSave.addEventListener("click", () => run(async () => {
        const current = state.events.welfare;
        if (!current || typeof current !== "object") return;
        const enabled = Boolean(document.querySelector("#opWelfareEnabled") && document.querySelector("#opWelfareEnabled").checked);
        const mode = (document.querySelector("#opWelfareMode") || {}).value || "perCharacter";
        const rows = [...document.querySelectorAll("#opWelfareItems tr")];
        clearWelfareRowErrors();
        const items = rows.map(row => ({
          itemId: Number((row.querySelector('[data-welfare-field="itemId"]') || {}).value),
          count: Number((row.querySelector('[data-welfare-field="count"]') || {}).value)
        }));
        const seenIds = new Set();
        let firstInvalid = null;
        rows.forEach((row, index) => {
          const item = items[index];
          let message = "";
          if (!Number.isSafeInteger(item.itemId) || item.itemId <= 0) message = "请输入正整数物品 ID。";
          else if (!Number.isSafeInteger(item.count) || item.count <= 0) message = "数量必须为正整数。";
          else if (seenIds.has(item.itemId)) message = `物品 #${item.itemId} 重复配置。`;
          if (item.itemId > 0) seenIds.add(item.itemId);
          if (message) { setWelfareRowError(row, message); firstInvalid ??= row; }
        });
        if (firstInvalid) {
          feedback("请先修正标红的物品行。", true);
          const input = firstInvalid.querySelector("input");
          if (input) input.focus();
          return;
        }
        if (enabled && !items.length) { feedback("启用自动福利前至少配置一种物品。", true); return; }
        const lines = [
          `${enabled ? "开启" : "关闭"}自动福利；发放范围：${mode === "perAccount" ? "每个账号仅首个新角色一次" : "每个新角色一次"}。`,
          `物品：${items.length ? items.map(item => `#${item.itemId} × ${item.count}`).join("、") : "无"}。`,
          "只对开启后新建的角色生效；已发放记录会被保留，重启或重复扫描不会重复发放。"
        ];
        if (!await confirmAction(lines)) return;
        try {
          const result = await GmApi.post("/api/auto-welfare", { expectedRevision: current.revision, enabled, mode, items });
          reportSuccess("自动福利设置已保存", result);
          await loadEventsView();
          render();
        } catch (error) {
          // 服务端在 config 校验失败时带 field=items / index，把错误直接定位到对应行。
          if (error && error.payload && error.payload.field === "items" && Number.isInteger(error.payload.index)) {
            const freshRows = [...document.querySelectorAll("#opWelfareItems tr")];
            const row = freshRows[error.payload.index];
            if (row) { setWelfareRowError(row, error.message); const input = row.querySelector("input"); if (input) input.focus(); }
          }
          throw error;
        }
      }));
      const welfareReset = document.querySelector("#opWelfareReset");
      if (welfareReset) welfareReset.addEventListener("click", () => run(async () => {
        const current = state.events.welfare;
        if (!current || typeof current !== "object") return;
        if (!await confirmAction(["清空自动福利已发放记录。", `当前已发放 ${fmt(current.deliveredCount)} 人次。`, "清空后只对之后新建的角色生效，不会立即补发已有角色。"])) return;
        const result = await GmApi.post("/api/auto-welfare/reset", { expectedRevision: current.revision });
        reportSuccess("自动福利已发放记录已清空", result);
        await loadEventsView();
        render();
      }));
    }
    const editor = document.querySelector("#opRaidEditor");
    if (editor) editor.addEventListener("click", event => {
      const add = event.target.closest("[data-op-raid-add]");
      if (add) {
        const box = add.closest("[data-op-raid]");
        const tbody = box && box.querySelector("tbody");
        if (tbody) tbody.insertAdjacentHTML("beforeend", raidRowHtml());
        return;
      }
      const remove = event.target.closest("[data-op-raid-remove]");
      if (remove) { const row = remove.closest("tr"); if (row) row.remove(); return; }
      if (event.target.closest("#opRaidSave")) run(async () => {
        const result = {};
        for (const box of editor.querySelectorAll("[data-op-raid]")) {
          result[box.dataset.opRaid] = [...box.querySelectorAll("tbody tr")].map(row => {
            const read = name => row.querySelector(`[data-op-raid-field="${name}"]`).value.trim();
            return { weekday: Number(read("weekday")), start: read("start"), end: read("end") };
          });
        }
        const time = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$|^24:00$/;
        for (const key of Object.keys(result)) for (const row of result[key]) {
          if (!Number.isInteger(row.weekday) || row.weekday < 1 || row.weekday > 7) { feedback("星期须为 1–7。", true); return; }
          if (!time.test(row.start) || !time.test(row.end)) { feedback("时刻须为 HH:mm，结束可为 24:00。", true); return; }
        }
        if (!await confirmAction(["保存团本每周入场时段。", "修改后的时段在下一次入城/换频道时按新表下发；空数组表示关闭。"])) return;
        const saved = await GmApi.post("/api/raid-windows", result);
        reportSuccess("团本每周入场时段已保存", saved);
        await loadEventsView();
        render();
      });
    });
  }

  /* ───────────── 角色工具 ───────────── */
  async function loadToolsView() {
    const account = currentAccount();
    const [quick, adventure] = await Promise.all([
      settle(GmApi.get("/api/quick-items")),
      account ? settle(GmApi.get("/api/accounts/" + enc(account) + "/adventure")) : Promise.resolve({ value: null })
    ]);
    if (quick.error) { state.tools.quickError = quick.error.message; state.tools.quick = null; }
    else { state.tools.quick = quick.value ?? []; state.tools.quickError = ""; }
    if (adventure.error) { state.tools.adventureError = adventure.error.message; state.tools.adventure = null; }
    else { state.tools.adventure = adventure.value ?? null; state.tools.adventureError = ""; }
  }
  async function enterTools() {
    state.tools.loading = true;
    render();
    try { await loadToolsView(); }
    finally { state.tools.loading = false; }
    render();
  }
  function renderTools() {
    const content = document.querySelector("#content");
    if (!content) return;
    const value = currentDetail();
    const account = currentAccount();
    const adventure = state.tools.adventure;
    const quick = state.tools.quick;
    const characterNotice = value
      ? `<p class="notice">当前角色：账号 <strong>${esc(value.account)}</strong> / <strong>${esc(value.name)}</strong> · 版本 ${esc(value.revision)}。带“在线时先小退”的操作会先断开当前角色再重试。</p>`
      : '<p class="notice">当前没有选中的角色。账号级操作仍可使用；角色操作请先在上方选择账号与角色。</p>';
    const characterOps = value ? `
      ${panel("角色身份操作", `
        <form id="opRenameForm"><div class="form-grid">
          <label>当前角色<input readonly value="${esc(value.name)}"></label>
          <label>新角色名（1–32 字符，不能含空白）<input id="opRenameValue" maxlength="32" autocomplete="off"></label>
        </div><div class="form-actions"><label class="checkbox-label"><input type="checkbox" id="opRenameReturn"><span>在线时先小退</span></label><button class="primary" type="submit">改名</button></div></form>
        <form id="opCopyForm" class="form-divider"><div class="form-grid">
          <label>原角色<input readonly value="${esc(value.name)} (#${esc(value.id)})"></label>
          <label>复制出的新角色名<input id="opCopyValue" maxlength="32" autocomplete="off"></label>
        </div><div class="form-actions"><small>按当前源角色快照复制到同账号的新角色；源角色必须在选角界面。</small><button class="primary" type="submit">复制角色</button></div></form>
        <form id="opDeleteForm" class="form-divider"><div class="form-grid">
          <label>永久删除（不可恢复）<input readonly value="${esc(value.name)}"></label>
          <label>输入当前角色名确认<input id="opDeleteConfirm" autocomplete="off" placeholder="${esc(value.name)}"></label>
        </div><div class="form-actions"><label class="checkbox-label"><input type="checkbox" id="opDeleteReturn"><span>在线时先小退</span></label><button type="submit" class="danger-button">永久删除角色</button></div></form>`)}
      ${panel("称号、好感、装备栏与资格", `
        <form id="opTitleForm"><div class="form-grid">
          <label>称号/成就范围<input id="opTitleSpec" placeholder="all / book / book:general / 1001,1002" autocomplete="off"></label>
          <label>说明<span class="muted">完成成就可能发称号、奖励与邮件，请谨慎批量执行。</span></label>
        </div><div class="form-actions"><label class="checkbox-label"><input type="checkbox" id="opTitleReturn"><span>在线时先小退</span></label><button class="primary" type="submit">完成称号/成就</button></div></form>
        <div class="form-actions form-divider"><small>NPC 好感直接拉满；不改变任务或剧情。</small><button type="button" class="quiet" id="opNpcFavor">NPC 好感全满</button></div>
        <form id="opEquipSlotsForm" class="form-divider"><fieldset class="equipment-fieldset"><legend>扩展装备栏（只增不减）</legend>
          <label class="checkbox-label"><input type="checkbox" name="opEquipFlag" value="1"><span>辅助装备（1）</span></label>
          <label class="checkbox-label"><input type="checkbox" name="opEquipFlag" value="2"><span>魔法石（2）</span></label>
          <label class="checkbox-label"><input type="checkbox" name="opEquipFlag" value="16"><span>耳环（16）</span></label>
        </fieldset><div class="form-actions"><label class="checkbox-label"><input type="checkbox" id="opEquipReturn"><span>在线时先小退</span></label><button class="primary" type="submit">开通所选装备栏</button></div></form>
        <form id="opBlackDiamondForm" class="form-divider"><div class="form-grid">
          <label>黑钻会员天数（0–3650）<input id="opBlackDiamondDays" type="number" min="0" max="3650" placeholder="0 表示清空到期时间"></label>
        </div><div class="form-actions"><small>黑钻为账号级资格，天数 0 清空到期时间。</small><button class="primary" type="submit">设置黑钻</button></div></form>
        <form id="opExpertJobForm" class="form-divider"><div class="form-grid">
          <label>副职业类型（1–4）<input id="opExpertJobType" type="number" min="1" max="4" placeholder="1–4"></label>
          <label>副职业等级（1–11）<input id="opExpertJobLevel" type="number" min="1" max="11" placeholder="1–11"></label>
        </div><div class="form-actions"><small>等级按 PVF 熟练度阈值换算。</small><button class="primary" type="submit">设置副职业</button></div></form>
        <form id="opStoryForm" class="form-divider"><div class="form-grid">
          <label>剧情等级（0–95）<input id="opStoryLevel" type="number" min="0" max="95" placeholder="不改角色等级与任务"></label>
        </div><div class="form-actions"><small>只改剧情进度等级，不改等级、经验、任务。</small><button class="primary" type="submit">设置剧情等级</button></div></form>`)}
      ${panel("账号金库", `<form id="opVaultForm"><div class="form-grid">
          <label>操作<select id="opVaultOp"><option value="set">设为 set</option><option value="add">增加 add</option><option value="sub">减少 sub</option></select></label>
          <label>金币数量（0–2147483647）<input id="opVaultAmount" type="number" min="0" max="2147483647"></label>
        </div><div class="form-actions"><small>账号金库为同账号角色共享；金库未开通时服务端会拒绝。</small><button class="primary" type="submit">修改金库金币</button></div></form>`)}
      ${panel("冒险家福利", `<div class="gm-ops-actions">
          <button type="button" class="quiet" data-op-benefit="lucky-on">开启幸运职业</button>
          <button type="button" class="quiet" data-op-benefit="lucky-off">关闭幸运职业</button>
          <button type="button" class="quiet" data-op-benefit="returning">发放回归冒险家权益</button>
        </div><p class="notice">这三个接口直接按当前角色执行；没有撤销按钮，操作前请确认。</p>`)}` : "";
    const adventureBody = !account
      ? '<p class="empty-cart">先在上方选择登录账号。</p>'
      : state.tools.adventureError
        ? failure(state.tools.adventureError)
        : !adventure
          ? (state.tools.loading ? '<p class="empty-cart">正在读取冒险团…</p>' : '<p class="empty-cart">尚未读取冒险团状态。</p>')
          : `<p class="notice">账号 ${esc(adventure.account)} · 名称 ${esc(adventure.name || "未命名")} · 等级 ${esc(adventure.level ?? "-")} / ${esc(adventure.maximumLevel ?? "-")} · 版本 ${esc(adventure.revision)}${adventure.online ? " · 账号在线，修改前必须先退出整个账号" : ""}</p>
            <form id="opAdventureForm"><div class="form-grid">
              <label>冒险团名称（1–16 位字母/数字/下划线）<input id="opAdventureName" maxlength="16" value="${esc(adventure.name || "")}"></label>
              <label>冒险团等级<input id="opAdventureLevel" type="number" min="1" max="${esc(adventure.maximumLevel || 255)}" value="${esc(adventure.level ?? 1)}"></label>
            </div><div class="form-actions"><small>修改前请退出整个账号，下次登录生效。</small><button type="button" class="quiet" data-op-adventure="name">保存名称</button><button type="button" class="quiet" data-op-adventure="level">保存等级</button></div></form>`;
    const resetBody = !account
      ? '<p class="empty-cart">先在上方选择登录账号。</p>'
      : `<div class="gm-ops-actions">${Object.keys(RESET_LABELS).map(key => `<button type="button" class="danger-button" data-op-reset="${key}">${esc(RESET_LABELS[key][0])}</button>`).join("")}</div><p class="notice">会对账号 ${esc(account)} 下所有角色生效；每个操作单独确认。</p>`;
    const quickText = quick == null ? "[]" : JSON.stringify(Array.isArray(quick) ? quick : [], null, 2);
    const quickBody = state.tools.quickError
      ? failure(state.tools.quickError)
      : `<form id="opQuickItemsForm"><label>快捷物品清单（JSON 数组，最多 100 个）<textarea id="opQuickItems" class="gm-ops-json" spellcheck="false">${esc(quickText)}</textarea></label>
        <div class="form-actions"><small>每项字段：id、label（最多 30 字）、count（1–99999）、upgrade（0–31）、refine（0–99）。保存后写入数据目录 gm-quick-items.json，不进角色存档。</small><button class="primary" type="submit">保存快捷物品</button></div></form>`;
    content.innerHTML = banner("角色工具", "CHARACTER OPERATIONS", "角色身份、称号与好感、装备资格、账号金库、冒险团及快捷物品等常用操作。", value ? "1" : "0", "个当前角色")
      + panel("当前上下文", characterNotice, false)
      + characterOps
      + panel("冒险团", adventureBody)
      + panel("账号次数重置", resetBody)
      + panel("快捷物品", quickBody);
    bindTools();
  }
  function bindTools() {
    const value = currentDetail();
    const account = currentAccount();
    const checkboxValue = id => Boolean(document.querySelector(id) && document.querySelector(id).checked);
    if (value) {
      const rename = document.querySelector("#opRenameForm");
      if (rename) rename.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const newName = document.querySelector("#opRenameValue").value.trim();
          if (!newName) { feedback("请输入新角色名。", true); return; }
          if (newName === value.name) { feedback("新角色名与当前名称相同。", true); return; }
          const returnFirst = checkboxValue("#opRenameReturn");
          if (!await confirmAction([`把角色 ${value.account} / ${value.name} 改名为 ${newName}。`, returnFirst ? "角色在线时会先强制回到选角。" : "角色在线时服务端会拒绝。"])) return;
          const result = await GmApi.post("/api/characters/rename", { account: value.account, name: value.name, newName, returnFirst });
          reportSuccess("角色已改名", result);
          await reloadAccountsAndCharacter();
        });
      };
      const copy = document.querySelector("#opCopyForm");
      if (copy) copy.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const newName = document.querySelector("#opCopyValue").value.trim();
          if (!newName) { feedback("请输入新角色名。", true); return; }
          if (newName === value.name) { feedback("新角色名不能与原角色相同。", true); return; }
          if (!await confirmAction([`复制角色 ${value.account} / ${value.name} 到新角色 ${newName}。`, "按当前快照创建一个同账号的新角色；源角色必须在选角界面。"])) return;
          const result = await GmApi.post("/api/characters/copy", { account: value.account, name: value.name, sourceId: value.id, revision: value.revision, newName });
          reportSuccess("角色已复制", result);
          await reloadAccountsAndCharacter();
        });
      };
      const remove = document.querySelector("#opDeleteForm");
      if (remove) remove.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const confirmName = document.querySelector("#opDeleteConfirm").value.trim();
          if (confirmName !== value.name) { feedback("确认角色名与当前角色不一致。", true); return; }
          const returnFirst = checkboxValue("#opDeleteReturn");
          if (!await confirmAction([`永久删除角色 ${value.account} / ${value.name}（#${value.id}）。`, "这是永久删除，没有软删除，角色存档不可恢复。", returnFirst ? "角色在线时会先强制回到选角。" : "角色在线时服务端会拒绝。"])) return;
          const result = await GmApi.post("/api/characters/delete", { account: value.account, name: value.name, confirmName, returnFirst });
          reportSuccess("角色已永久删除", result);
          await reloadAccountsAndCharacter();
        });
      };
      const title = document.querySelector("#opTitleForm");
      if (title) title.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const spec = document.querySelector("#opTitleSpec").value.trim();
          if (!spec) { feedback("请输入称号/成就范围。", true); return; }
          if (!await confirmAction([`给账号 ${value.account} / 角色 ${value.name} 完成称号/成就：${spec}。`, "可能发放称号、奖励与邮件，请确认范围。" ])) return;
          const result = await GmApi.post("/api/titles/complete", { account: value.account, name: value.name, spec, returnFirst: checkboxValue("#opTitleReturn") });
          reportSuccess("称号/成就完成请求已执行", result);
          await refreshCharacterView();
        });
      };
      const npc = document.querySelector("#opNpcFavor");
      if (npc) npc.addEventListener("click", () => run(async () => {
        if (!await confirmAction([`把账号 ${value.account} / 角色 ${value.name} 的 NPC 好感全部拉满。`])) return;
        const result = await GmApi.post("/api/npc-favor/max", { account: value.account, name: value.name });
        reportSuccess("NPC 好感已拉满", result);
        await refreshCharacterView();
      }));
      const equip = document.querySelector("#opEquipSlotsForm");
      if (equip) equip.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const flags = [...document.querySelectorAll('input[name="opEquipFlag"]:checked')].reduce((sum, input) => sum + Number(input.value), 0);
          if (!flags) { feedback("请至少选择一个装备栏。", true); return; }
          if (!await confirmAction([`为账号 ${value.account} / 角色 ${value.name} 开通扩展装备栏（flags=${flags}）。`, "服务端只增不减，已有栏位不会关闭。" ])) return;
          const result = await GmApi.post("/api/equip-slots", { account: value.account, name: value.name, flags, returnFirst: checkboxValue("#opEquipReturn") });
          reportSuccess("扩展装备栏已更新", result);
          await refreshCharacterView();
        });
      };
      const diamond = document.querySelector("#opBlackDiamondForm");
      if (diamond) diamond.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const days = Number(document.querySelector("#opBlackDiamondDays").value);
          if (!Number.isInteger(days) || days < 0 || days > 3650) { feedback("黑钻天数须为 0–3650 的整数。", true); return; }
          if (!await confirmAction([`设置账号 ${value.account} / 角色 ${value.name} 的黑钻会员天数为 ${days}。`, days === 0 ? "0 表示清空到期时间。" : "黑钻为账号级资格。" ])) return;
          const result = await GmApi.post("/api/black-diamond", { account: value.account, name: value.name, days });
          reportSuccess("黑钻会员已更新", result);
          await refreshCharacterView();
        });
      };
      const expert = document.querySelector("#opExpertJobForm");
      if (expert) expert.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const type = Number(document.querySelector("#opExpertJobType").value);
          const level = Number(document.querySelector("#opExpertJobLevel").value);
          if (!Number.isInteger(type) || type < 1 || type > 4) { feedback("副职业类型须为 1–4。", true); return; }
          if (!Number.isInteger(level) || level < 1 || level > 11) { feedback("副职业等级须为 1–11。", true); return; }
          if (!await confirmAction([`设置账号 ${value.account} / 角色 ${value.name} 的副职业类型 ${type}、等级 ${level}。`])) return;
          const result = await GmApi.post("/api/expert-job", { account: value.account, name: value.name, type, level });
          reportSuccess("副职业已更新", result);
          await refreshCharacterView();
        });
      };
      const story = document.querySelector("#opStoryForm");
      if (story) story.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const level = Number(document.querySelector("#opStoryLevel").value);
          if (!Number.isInteger(level) || level < 0 || level > 95) { feedback("剧情等级须为 0–95 的整数。", true); return; }
          if (!await confirmAction([`设置账号 ${value.account} / 角色 ${value.name} 的剧情等级为 ${level}。`, "只改剧情进度等级，不改角色等级、经验、任务。" ])) return;
          const result = await GmApi.post("/api/story", { account: value.account, name: value.name, level });
          reportSuccess("剧情等级已更新", result);
          await refreshCharacterView();
        });
      };
      const vault = document.querySelector("#opVaultForm");
      if (vault) vault.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const op = document.querySelector("#opVaultOp").value;
          const amount = Number(document.querySelector("#opVaultAmount").value);
          if (!Number.isInteger(amount) || amount < 0 || amount > 2147483647) { feedback("金库金币数量须为 0–2147483647 的整数。", true); return; }
          if (!await confirmAction([`修改账号 ${value.account} / 角色 ${value.name} 的账号金库金币：${op} ${fmt(amount)}。`, "账号金库为同账号角色共享。" ])) return;
          const result = await GmApi.post("/api/vault-gold", { account: value.account, name: value.name, op, amount });
          reportSuccess("账号金库金币已更新", result);
          await refreshCharacterView();
        });
      };
      document.querySelectorAll("[data-op-benefit]").forEach(button => button.addEventListener("click", () => run(async () => {
        const action = button.dataset.opBenefit;
        const body = { account: value.account, name: value.name };
        let message;
        if (action === "returning") { body.action = "returning-adventurer"; message = "发放回归冒险家权益"; }
        else { body.action = "lucky-profession"; body.enabled = action === "lucky-on"; message = action === "lucky-on" ? "开启幸运职业" : "关闭幸运职业"; }
        if (!await confirmAction([`${message}：账号 ${value.account} / 角色 ${value.name}。`])) return;
        const result = await GmApi.post("/api/adventurer-benefit", body);
        reportSuccess(message + "请求已执行", result);
      })));
    }
    if (account) {
      const adventure = document.querySelector("#opAdventureForm");
      if (adventure) {
        document.querySelectorAll("[data-op-adventure]").forEach(button => button.addEventListener("click", () => run(async () => {
          const current = state.tools.adventure;
          if (!current) return;
          const action = button.dataset.opAdventure;
          const body = { account: current.account, action, revision: current.revision };
          if (action === "level") {
            const level = Number(document.querySelector("#opAdventureLevel").value);
            if (!Number.isInteger(level) || level < 1 || level > 255) { feedback("冒险团等级须为 1–255 的整数。", true); return; }
            body.level = level;
          } else {
            const name = document.querySelector("#opAdventureName").value.trim();
            if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) { feedback("冒险团名称须为 1–16 位字母、数字或下划线。", true); return; }
            body.newName = name;
          }
          if (!await confirmAction([`修改账号 ${current.account} 的冒险团${action === "level" ? "等级为 " + body.level : "名称为 " + body.newName}。`, "修改前请退出整个账号；下次登录生效。" ])) return;
          const result = await GmApi.post("/api/adventure", body);
          reportSuccess("冒险团设置已保存", result);
          await loadToolsView();
          render();
        })));
      }
    }
    document.querySelectorAll("[data-op-reset]").forEach(button => button.addEventListener("click", () => run(async () => {
      const key = button.dataset.opReset;
      const label = RESET_LABELS[key];
      if (!label) return;
      if (!await confirmAction([`${label[0]}：账号 ${account}。`, label[1], "此操作立即生效，会写入操作记录。" ])) return;
      const result = await GmApi.post("/api/" + key, { account });
      reportSuccess(label[0] + "请求已执行", result);
    })));
    const quickForm = document.querySelector("#opQuickItemsForm");
    if (quickForm) quickForm.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        let items;
        try { items = JSON.parse(document.querySelector("#opQuickItems").value); }
        catch (error) { feedback("快捷物品 JSON 解析失败：" + error.message, true); return; }
        if (!Array.isArray(items)) { feedback("快捷物品清单必须是 JSON 数组。", true); return; }
        if (items.length > 100) { feedback("快捷物品最多 100 个。", true); return; }
        if (!await confirmAction([`保存 ${items.length} 个快捷物品。`, "写入数据目录 gm-quick-items.json，不进角色存档。"])) return;
        const result = await GmApi.post("/api/quick-items", { items });
        reportSuccess("快捷物品已保存", result);
        await loadToolsView();
        render();
      });
    };
  }

  /* 扩展页的入口由 app.js 调用；后续页面在文件下方追加。 */
  window.GmOps = {
    pages: PAGES,
    async enter(page) {
      if (page === "accounts") return enterAccounts();
      if (page === "online") return enterOnline();
      if (page === "events") return enterEvents();
      if (page === "tools") return enterTools();
    },
    async refresh(page) {
      if (page === "accounts") return enterAccounts();
      if (page === "online") return enterOnline();
      if (page === "events") return enterEvents();
      if (page === "tools") return enterTools();
    },
    render(page) {
      if (page === "accounts") renderAccounts();
      else if (page === "online") renderOnline();
      else if (page === "events") renderEvents();
      else if (page === "tools") renderTools();
    },
    inventoryExtraPanel,
    bindInventoryExtra,
    mailExtraPanel,
    bindMailExtra
  };
})();
