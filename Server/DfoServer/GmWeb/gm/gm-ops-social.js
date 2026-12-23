/* 社交与进度页 + 调试与支援兵页
 * 依赖 gm-ops.js 暴露的 window.GmOps.support 扩展接口（见 gm-ops.js 末尾）。
 */
"use strict";
(() => {
  const enc = value => encodeURIComponent(String(value ?? ""));
  const fmt = value => Number(value || 0).toLocaleString("zh-CN");
  const settle = promise => promise.then(value => ({ value }), error => ({ error }));
  const state = {
    social: { loading: false, progress: null, progressError: "", social: null, socialError: "", appearance: null, appearanceError: "", createCost: null, createCostError: "" },
    debug: { loading: false, debug: null, debugError: "", support: null, supportError: "" }
  };
  const currentDetail = () => (typeof detail !== "undefined" && detail ? detail.detail : null);
  const currentAccount = () => {
    const value = currentDetail();
    const select = document.querySelector("#accounts");
    return (value && value.account) || (select && select.value) || "";
  };
  const $ = selector => document.querySelector(selector);
  function failure(error) { return `<p class="empty-cart danger">${esc(error && error.message ? error.message : String(error || "读取失败"))}</p>`; }
  function banner(title, eyebrow, description, count, label) {
    return `<div class="catalog-banner"><div><p class="eyebrow">${esc(eyebrow)}</p><h2>${esc(title)}</h2><p>${esc(description)}</p></div><span class="library-count">${esc(count ?? "—")}<small>${esc(label)}</small></span></div>`;
  }
  async function enterSocial() {
    const value = currentDetail();
    state.social.loading = true;
    render();
    const account = value ? value.account : "";
    const [progress, social, appearance, cost] = await Promise.all([
      value ? settle(GmApi.get(`/api/characters/${enc(value.account)}/${enc(value.name)}/management-progress`)) : Promise.resolve({ value: null }),
      value ? settle(GmApi.get(`/api/characters/${enc(value.account)}/${enc(value.name)}/management-social`)) : Promise.resolve({ value: null }),
      value ? settle(GmApi.get(`/api/characters/${enc(value.account)}/${enc(value.name)}/management-appearance`)) : Promise.resolve({ value: null }),
      value ? settle(GmApi.get(`/api/characters/${enc(account)}/${enc(value.name)}/guild-create-info`)) : Promise.resolve({ value: null })
    ]);
    state.social.progress = progress.value ?? null;
    state.social.progressError = progress.error ? progress.error.message : "";
    state.social.social = social.value ?? null;
    state.social.socialError = social.error ? social.error.message : "";
    state.social.appearance = appearance.value ?? null;
    state.social.appearanceError = appearance.error ? appearance.error.message : "";
    state.social.createCost = cost.value ?? null;
    state.social.createCostError = cost.error ? cost.error.message : "";
    state.social.loading = false;
    render();
  }
  function renderSocial() {
    const content = $("#content");
    if (!content) return;
    const value = currentDetail();
    const s = state.social;
    if (!value) {
      content.innerHTML = banner("社交与进度", "SOCIAL & PROGRESS", "管理公会、婚姻、荣誉/决斗与外观；写操作经服务端校验并记录审计。", "0", "个当前角色")
        + panel("请选择角色", '<p class="notice">请先在上方选择账号与角色，再管理公会、婚姻、荣誉/决斗与外观。</p>', false);
      return;
    }
    const progress = s.progress;
    const social = s.social;
    const appearance = s.appearance;
    const guild = social && social.guild;
    const marriage = social && social.marriage;
    let socialBody = "";
    if (s.socialError) socialBody += failure(s.socialError);
    else if (!social) socialBody += s.loading ? '<p class="empty-cart">正在读取公会与婚姻…</p>' : '<p class="empty-cart">尚未读取。</p>';
    else {
      if (guild) {
        socialBody += `<p class="notice">公会：${esc(guild.name || "-")} · 等级 ${esc(guild.level)} / 阶段 ${esc(guild.tier)} · 经验 ${esc(guild.experience)} · 公共资金 ${fmt(guild.publicFunds)} · 晶体 ${fmt(guild.crystal)} · 贡献 ${fmt(guild.contribution)} · 成员 ${esc(Array.isArray(guild.members) ? guild.members.length : 0)} · 版本 ${esc(guild.revision)}</p>`;
        socialBody += `<div class="gm-ops-checks" style="max-height:none"><div class="muted">公会 NPC 好感（上限）</div>${(guild.npcs || []).map(npc => `<span>#${esc(npc.id)} · 等级 ${esc(npc.level)} / ${esc(npc.maximum)} · 契约至 ${esc(npc.contractUntil ? new Date(Number(npc.contractUntil) * 1000).toLocaleString("zh-CN", { hour12: false }) : "-")}</span>`).join("")}</div>`;
        socialBody += `<div class="gm-ops-actions"><button type="button" class="quiet" data-op-social-max-npcs>NPC 好感全部拉满</button></div>`;
        socialBody += `<form id="opSocialGuildName" class="form-divider"><div class="form-grid"><label>新公会名（最多 7 个汉字 / 14 个字母）<input id="opSocialGuildNameValue" maxlength="14"></label></div><div class="form-actions"><small>公会名须为游戏支持的字符；写入后所有成员下次重登可见。</small><button class="primary" type="submit">修改公会名</button></div></form>`;
        socialBody += `<form id="opSocialGuildValues" class="form-divider"><div class="form-grid">
          <label>操作<select id="opSocialGuildMode"><option value="set">设为 set</option><option value="add">增加 add</option><option value="sub">减少 sub</option></select></label>
          <label>等级（1–10）<input id="opSocialGuildLevel" type="number" min="0" max="10" placeholder="留空不改"></label>
          <label>阶段（0–4）<input id="opSocialGuildTier" type="number" min="0" max="4" placeholder="留空不改"></label>
          <label>经验<input id="opSocialGuildExperience" type="number" min="0" placeholder="留空不改"></label>
          <label>公共资金<input id="opSocialGuildFunds" type="number" min="0" placeholder="留空不改"></label>
          <label>晶体<input id="opSocialGuildCrystal" type="number" min="0" placeholder="留空不改"></label>
          <label>贡献<input id="opSocialGuildContribution" type="number" min="0" placeholder="留空不改"></label>
        </div><div class="form-actions"><small>至少填写一项；增加/减少由服务端按上下限夹取，设为须在允许范围内。</small><button class="primary" type="submit">修改公会数值</button></div></form>`;
      } else {
        socialBody += `<p class="notice">当前角色尚未加入公会。服务端确认版本 ${esc(social.revision)}、角色 #${esc(social.characterId)}。</p>`;
        socialBody += `<form id="opGuildCreate" class="form-divider"><div class="form-grid"><label>新公会名（最多 7 个汉字 / 14 个字母）<input id="opGuildCreateName" maxlength="14"></label><label>建会费用（服务端确认）<input id="opGuildCreateCost" type="number" min="0" value="${esc(s.createCost && s.createCost.createCost != null ? s.createCost.createCost : "")}" readonly></label></div><div class="form-actions"><small>创建公会要求当前账号完全离线；费用从角色金币扣除。${s.createCostError ? esc(s.createCostError) : ""}</small><button type="submit" class="primary">创建公会</button></div></form>`;
      }
      if (marriage) {
        socialBody += `<hr class="form-divider"><p class="notice">婚姻：配偶 ${esc(marriage.partner || "-")} · 状态 ${esc(marriage.state)} · 婚戒 ${esc(marriage.ringLevel)} / ${esc(marriage.ringMaximum)} · 家具评分 ${fmt(marriage.score)} · 版本 ${esc(marriage.revision)}</p>`;
        socialBody += `<div class="form-actions"><small>婚戒与婚房会全部提升到上限，并把被替换的家具放入储物格。</small><button type="button" class="danger-button" data-op-social-marriage-max>婚戒/婚房拉满</button></div>`;
      } else {
        socialBody += `<hr class="form-divider"><p class="notice">当前角色没有婚姻关系。</p>
          <form id="opMarriageCreate"><div class="form-grid"><label>配偶账号<input id="opMarriagePartnerAccount" maxlength="30"></label><label>配偶角色名<input id="opMarriagePartnerName" maxlength="32"></label></div><div class="form-actions"><small>直接建立婚姻关系，双方角色必须存在；不能与自己结婚。</small><button type="submit" class="primary">建立婚姻</button></div></form>`;
      }
    }
    let progressBody = "";
    if (s.progressError) progressBody += failure(s.progressError);
    else if (!progress) progressBody += s.loading ? '<p class="empty-cart">正在读取荣誉与决斗…</p>' : '<p class="empty-cart">尚未读取。</p>';
    else {
      const honor = progress.honor || {};
      const pvp = progress.pvp || {};
      progressBody += `<p class="notice">版本 ${esc(progress.revision)} · 角色 #${esc(progress.characterId)} · 荣誉等级 ${esc(honor.level ?? "-")} / ${esc(honor.maximum ?? "-")} · 决斗等级 ${esc(pvp.grade ?? "-")} · 经验 ${esc(pvp.experience ?? 0)} · Rating ${esc(pvp.rating ?? 0)} · 称谓 ${esc(pvp.powerTitle ?? 0)} · 决斗版本 ${esc(pvp.revision ?? 0)}</p>`;
      progressBody += `<form id="opHonorForm"><div class="form-grid"><label>荣誉等级（0–${esc(honor.maximum ?? "-")}）<input id="opHonorLevel" type="number" min="0" max="${esc(honor.maximum ?? 0)}"></label></div><div class="form-actions"><small>设置荣誉等级；角色在线时服务端会拒绝。</small><button class="primary" type="submit">保存荣誉等级</button></div></form>`;
      const grades = Array.isArray(pvp.grades) ? pvp.grades : [];
      progressBody += `<form id="opPvpForm" class="form-divider"><div class="form-grid">
        <label>决斗等级<select id="opPvpLevel">${grades.map(g => `<option value="${esc(g.value)}"${Number(g.value) === Number(pvp.experience !== undefined ? computeGradeIndex(grades, pvp.experience) : 0) ? " selected" : ""}>${esc(g.label)} (${esc(g.value)})</option>`).join("")}</select></label>
        <label>Rating（留空保持当前值）<input id="opPvpRating" type="number" min="0" placeholder="${esc(pvp.rating ?? 0)}"></label>
        <label>战斗力称谓<select id="opPvpTitle">${(Array.isArray(pvp.titles) ? pvp.titles : []).map(t => `<option value="${esc(t.value)}"${Number(t.value) === Number(pvp.powerTitle || 0) ? " selected" : ""}>${esc(t.label)} (${esc(t.value)})</option>`).join("")}</select></label>
      </div><div class="form-actions"><small>修改决斗等级/称谓；Rating 留空使用当前值。角色在线时服务端会拒绝。</small><button class="primary" type="submit">保存决斗进度</button></div></form>`;
    }
    let appearanceBody = "";
    if (s.appearanceError) appearanceBody += failure(s.appearanceError);
    else if (!appearance) appearanceBody += s.loading ? '<p class="empty-cart">正在读取外观…</p>' : '<p class="empty-cart">尚未读取。</p>';
    else {
      appearanceBody += `<p class="notice">角色 #${esc(appearance.characterId)} · ${esc(appearance.name)} · 职业 ${esc(appearance.job)} · 角色版本 ${esc(appearance.revision)} · 已拥有武器外观 ${esc((appearance.ownedWeapons || []).length)} · 已选武器外观 ${esc(appearance.selectedWeapon ?? 0)} · 武器装扮 ${esc((appearance.ownedAvatars || []).length)} / ${esc(appearance.avatarCapacity)} · 伤害字体 ${esc(appearance.damageFonts)} · 过场 ${esc(appearance.cutscenes)} · 组队边框 ${esc(appearance.partyFrames)} · 表情 ${esc(appearance.emoticons)}</p>`;
      appearanceBody += `<form id="opAppearanceForm"><div class="form-grid">
        <label>外观操作<select id="opAppearanceMode">
          <option value="extra">解锁伤害字体与过场动画</option>
          <option value="emoticons">解锁全部表情（永久）</option>
          <option value="partyFrames">组队边框升级永久</option>
          <option value="expand">装扮栏扩容到上限</option>
          <option value="reset">清理重复武器外观（保留已选）</option>
          <option value="job">解锁武器外观（填编号）</option>
          <option value="avatar">发放武器装扮（填编号）</option>
          <option value="all">全部解锁（同时填武器外观与武器装扮）</option>
        </select></label>
        <label>武器外观编号（逗号分隔，0–16000 个）<input id="opAppearanceWeapons" placeholder="例如 10001,10002"></label>
        <label>武器装扮编号（逗号分隔）<input id="opAppearanceAvatars" placeholder="例如 20001"></label>
      </div><p class="notice">只有“解锁武器外观 / 发放武器装扮 / 全部解锁”等对应模式可以填编号；其他模式必须留空。外观要求账号离线，服务端会逐项校验资源与职业适用性。</p>
      <div class="form-actions"><small>外观修改同时写角色库存事务；失败会整体回滚。</small><button class="primary" type="submit">执行外观操作</button></div></form>`;
    }
    content.innerHTML = banner("社交与进度", "SOCIAL & PROGRESS", "管理公会、婚姻、荣誉/决斗与外观；写操作经服务端校验并记录审计。", "1", "个当前角色")
      + panel("公会与婚姻", socialBody)
      + panel("荣誉与决斗", progressBody)
      + panel("外观管理", appearanceBody);
    bindSocial(value);
  }
  function computeGradeIndex(grades, experience) {
    let index = 0;
    grades.forEach(row => { if (Number(row.experience) <= Number(experience)) index = Number(row.value); });
    return index;
  }
  function parseIds(text) {
    const raw = String(text || "").trim();
    if (!raw) return [];
    const ids = raw.split(/[\s,，]+/).filter(Boolean).map(Number);
    if (ids.some(id => !Number.isInteger(id) || id <= 0)) throw new Error("编号须为逗号分隔的正整数。");
    if (new Set(ids).size !== ids.length) throw new Error("编号不能重复。");
    if (ids.length > 16000) throw new Error("一次最多 16000 个编号。");
    return ids;
  }
  function bindSocial(value) {
    const s = state.social;
    const social = s.social;
    const guild = social && social.guild;
    const marriage = social && social.marriage;
    if (guild) {
      const npcs = $("[data-op-social-max-npcs]");
      if (npcs) npcs.addEventListener("click", () => run(async () => {
        if (!await confirmAction([`把公会「${guild.name}」的 NPC 好感全部拉满。`, "会写公会被审计记录；请确认公会数据正确。"])) return;
        await GmApi.post("/api/characters/social", { account: social.account, name: social.name, operation: "guild-npcs-max", characterId: social.characterId, revision: social.revision, guildId: guild.id, guildRevision: guild.revision });
        reportSuccess("公会 NPC 好感已拉满", null);
        await enterSocial();
      }));
      const nameForm = $("#opSocialGuildName");
      if (nameForm) nameForm.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const newName = $("#opSocialGuildNameValue").value.trim();
          if (!newName) { feedback("请输入新的公会名。", true); return; }
          if (!await confirmAction([`把公会「${guild.name}」改名为「${newName}」。`])) return;
          await GmApi.post("/api/characters/social", { account: social.account, name: social.name, operation: "guild-name", characterId: social.characterId, revision: social.revision, guildId: guild.id, guildRevision: guild.revision, newName });
          reportSuccess("公会名已修改", null);
          await enterSocial();
        });
      };
      const values = $("#opSocialGuildValues");
      if (values) values.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const mode = $("#opSocialGuildMode").value;
          const read = id => { const raw = $(id).value.trim(); return raw === "" ? null : Number(raw); };
          const body = { account: social.account, name: social.name, operation: "guild-values", characterId: social.characterId, revision: social.revision, guildId: guild.id, guildRevision: guild.revision, mode };
          const fields = [["#opSocialGuildLevel", "level"], ["#opSocialGuildTier", "tier"], ["#opSocialGuildExperience", "experience"], ["#opSocialGuildFunds", "publicFunds"], ["#opSocialGuildCrystal", "crystal"], ["#opSocialGuildContribution", "contribution"]];
          const changed = [];
          for (const [selector, key] of fields) {
            const next = read(selector);
            if (next !== null) {
              if (!Number.isInteger(next) || next < 0) { feedback("公会数值须为非负整数。", true); return; }
              body[key] = next; changed.push(`${key}=${next}`);
            }
          }
          if (!changed.length) { feedback("至少填写一项公会数值。", true); return; }
          if (!await confirmAction([`修改公会「${guild.name}」数值（${mode}）：`, changed.join("、")])) return;
          await GmApi.post("/api/characters/social", body);
          reportSuccess("公会数值已修改", null);
          await enterSocial();
        });
      };
    } else if (social) {
      const create = $("#opGuildCreate");
      if (create) create.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const guildName = $("#opGuildCreateName").value.trim();
          if (!guildName) { feedback("请输入公会名。", true); return; }
          const expectedCost = Number($("#opGuildCreateCost").value);
          if (!Number.isInteger(expectedCost) || expectedCost < 0) { feedback("缺少建会费用，请刷新当前数据。", true); return; }
          if (!await confirmAction([`由角色 ${social.account} / ${social.name} 创建公会「${guildName}」，预计消耗 ${fmt(expectedCost)} 金币。`, "创建前必须让整个账号离线。"])) return;
          await GmApi.post("/api/guild/create", { account: social.account, name: social.name, guildName, expectedCost });
          reportSuccess("公会已创建", null);
          await enterSocial();
        });
      };
      const marriageCreate = $("#opMarriageCreate");
      if (marriageCreate) marriageCreate.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const partnerAccount = $("#opMarriagePartnerAccount").value.trim();
          const partnerName = $("#opMarriagePartnerName").value.trim();
          if (!partnerAccount || !partnerName) { feedback("请填写配偶账号与角色名。", true); return; }
          if (!await confirmAction([`在 ${social.account} / ${social.name} 与 ${partnerAccount} / ${partnerName} 之间建立婚姻关系。`])) return;
          await GmApi.post("/api/marriage/create", { account: social.account, name: social.name, partnerAccount, partnerName });
          reportSuccess("婚姻关系已建立", null);
          await enterSocial();
        });
      };
    }
    const marriageMax = $("[data-op-social-marriage-max]");
    if (marriageMax && marriage) marriageMax.addEventListener("click", () => run(async () => {
      if (!await confirmAction([`把 ${social.account} / ${social.name} 与 ${marriage.partner} 的婚戒和婚房提升到上限。`, "会提升双方关系与家具；请确认后执行。"])) return;
      await GmApi.post("/api/characters/social", { account: social.account, name: social.name, operation: "marriage-max", characterId: social.characterId, revision: social.revision, marriageId: marriage.id, marriageRevision: marriage.revision });
      reportSuccess("婚姻等级与婚房已拉满", null);
      await enterSocial();
    }));

    const progress = s.progress;
    if (progress) {
      const honorForm = $("#opHonorForm");
      if (honorForm) honorForm.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const level = Number($("#opHonorLevel").value);
          const maximum = Number((progress.honor || {}).maximum ?? 0);
          if (!Number.isInteger(level) || level < 0 || level > maximum) { feedback(`荣誉等级须为 0–${maximum} 的整数。`, true); return; }
          if (!await confirmAction([`设置角色 ${progress.account} / ${progress.name} 的荣誉等级为 ${level}。`])) return;
          await GmApi.post("/api/characters/progress", { account: progress.account, name: progress.name, operation: "honor", characterId: progress.characterId, revision: progress.revision, level });
          reportSuccess("荣誉等级已保存", null);
          await enterSocial();
        });
      };
      const pvpForm = $("#opPvpForm");
      if (pvpForm) pvpForm.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const pvp = progress.pvp || {};
          const level = Number($("#opPvpLevel").value);
          const ratingRaw = $("#opPvpRating").value.trim();
          const rating = ratingRaw === "" ? null : Number(ratingRaw);
          if (rating !== null && (!Number.isInteger(rating) || rating < 0)) { feedback("Rating 须为非负整数或留空。", true); return; }
          const powerTitle = Number($("#opPvpTitle").value);
          const body = { account: progress.account, name: progress.name, operation: "pvp", characterId: progress.characterId, revision: progress.revision, pvpRevision: pvp.revision, level, powerTitle };
          if (rating !== null) body.rating = rating;
          if (!await confirmAction([`设置角色 ${progress.account} / ${progress.name} 的决斗等级为 ${level}、称谓为 ${powerTitle}${rating === null ? "" : "、Rating " + rating}。`])) return;
          await GmApi.post("/api/characters/progress", body);
          reportSuccess("决斗进度已保存", null);
          await enterSocial();
        });
      };
    }

    const appearance = s.appearance;
    if (appearance) {
      const appearanceForm = $("#opAppearanceForm");
      if (appearanceForm) appearanceForm.onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const mode = $("#opAppearanceMode").value;
          let weaponIds; let avatarIds;
          try { weaponIds = parseIds($("#opAppearanceWeapons").value); avatarIds = parseIds($("#opAppearanceAvatars").value); }
          catch (error) { feedback(error.message, true); return; }
          const modeLabels = { extra: "解锁伤害字体与过场动画", emoticons: "解锁全部表情", partyFrames: "组队边框升级永久", expand: "装扮栏扩容到上限", reset: "清理重复武器外观", job: "解锁武器外观", avatar: "发放武器装扮", all: "全部解锁" };
          if (!await confirmAction([`对角色 ${appearance.Name || appearance.name} 执行外观操作：${modeLabels[mode] || mode}。`, `角色版本 ${appearance.revision}；若版本已变化，服务端会拒绝。`, weaponIds.length ? `武器外观编号：${weaponIds.join(",")}` : "", avatarIds.length ? `武器装扮编号：${avatarIds.join(",")}` : ""].filter(Boolean))) return;
          await GmApi.post("/api/characters/appearance", { account: currentDetail().account, name: currentDetail().name, characterId: appearance.characterId, revision: appearance.revision, mode, weaponIds, avatarIds });
          reportSuccess("外观操作已执行", null);
          await enterSocial();
        });
      };
    }
  }

  /* ───────────── 调试与支援兵 ───────────── */
  async function enterDebug() {
    state.debug.loading = true;
    render();
    const account = currentAccount();
    const [debug, support] = await Promise.all([
      settle(GmApi.get("/api/debug" + (account ? "?account=" + enc(account) : ""))),
      settle(GmApi.get("/api/support-companions"))
    ]);
    state.debug.debug = debug.value ?? null;
    state.debug.debugError = debug.error ? debug.error.message : "";
    state.debug.support = support.value ?? null;
    state.debug.supportError = support.error ? support.error.message : "";
    state.debug.loading = false;
    render();
  }
  function renderDebug() {
    const content = $("#content");
    if (!content) return;
    const d = state.debug;
    const account = currentAccount();
    const debug = d.debug;
    const support = d.support;
    let debugBody = "";
    if (d.debugError) debugBody += failure(d.debugError);
    else if (!debug) debugBody += d.loading ? '<p class="empty-cart">正在读取调试状态…</p>' : '<p class="empty-cart">尚未读取。</p>';
    else {
      const switchRow = (label, detail, checked, attrs, disabled = false) => `<div class="switch-row">
        <div class="switch-copy"><strong>${esc(label)}</strong><small>${esc(detail)}</small></div>
        <button type="button" class="switch-control" role="switch" aria-checked="${Boolean(checked)}" aria-label="${esc(label)}：${checked ? "已开启" : "已关闭"}"${attrs}${disabled ? " disabled" : ""}>
          <span class="switch-state">${checked ? "已开启" : "已关闭"}</span><span class="switch${checked ? " on" : ""}" aria-hidden="true"></span>
        </button></div>`;
      const flag = (name, label, key, accountOnly = false) => switchRow(label,
        accountOnly ? "账号级 · 仅对当前账号生效；切换后立即生效，重启恢复默认" : "全局 · 切换后立即生效，重启恢复默认",
        Boolean(debug[name]), ` data-op-debug-key="${esc(key)}" data-op-debug-value="${debug[name] ? "off" : "on"}"`, accountOnly && !account);
      debugBody += `<p class="notice">当前账号 <strong>${esc(account || "-")}</strong>。调试开关直接修改运行中的服务进程，重启后恢复默认；切换前会二次确认。</p>`;
      debugBody += `<div class="switch-list">`
        + flag("infiniteFatigue", "无限疲劳", "infinite-fatigue", true)
        + flag("ignoreAbsoluteExpiration", "忽略绝对到期时间", "cash-shop-expiration")
        + flag("ignoreUsablePeriod", "忽略使用期限", "cash-shop-usable-period")
        + flag("premiumPcRoom", "网吧身份", "pc-room")
        + `</div>`;
      debugBody += `<div class="switch-section-title"><h4>旧版召唤开关</h4><span class="gm-ops-subtle">兼容旧流程的召唤入口，按实际状态显示</span></div><div class="switch-list">`;
      for (const [key, field, label] of [["summon-wangfugui", "summonWangFugui", "王富贵"], ["summon-guangbing", "summonGuangbing", "光兵"], ["summon-female-crusader", "summonFemaleCrusader", "女圣骑士"], ["summon-enchantress", "summonEnchantress", "小魔女"]]) {
        const checked = Boolean(debug[field]);
        debugBody += switchRow(label, "旧版召唤开关", checked, ` data-op-debug-key="${key}" data-op-debug-value="${checked ? "off" : "on"}"`);
      }
      debugBody += `</div>`;
    }
    let supportBody = "";
    if (d.supportError) supportBody += failure(d.supportError);
    else if (!support) supportBody += d.loading ? '<p class="empty-cart">正在读取支援兵配置…</p>' : '<p class="empty-cart">尚未读取。</p>';
    else {
      const choices = Array.isArray(support.choices) ? support.choices : [];
      const selected = Array.isArray(support.supportCompanions) ? support.supportCompanions : [];
      const tiers = support.supportCompanionTiers || {};
      const tierOptions = (name, current) => ["entry", "graduate", "huge"].map(tier => `<option value="${tier}"${tier === current ? " selected" : ""}>${tier === "entry" ? "门槛" : tier === "graduate" ? "毕业" : "超大"}</option>`).join("");
      supportBody += `<p class="notice">当前选择：${selected.length ? selected.map(name => esc(name)).join("、") : "无"}。辅助职业最多 1 名（王富贵 / 女圣骑士 / 小魔女），协同职业最多 2 名（光兵 / 高调的木木）。</p>`;
      supportBody += `<form id="opSupportProfile"><div class="gm-ops-checks">${choices.map(row => {
        const name = row.name; const checked = selected.includes(name);
        return `<label class="checkbox-label"><input type="checkbox" name="opSupportPick" value="${esc(name)}"${checked ? " checked" : ""}${row.available ? "" : " disabled"}><span>${esc(row.displayName || name)} · ${esc(row.group === "auxiliary" ? "辅助" : "协同")} · ${row.available ? "可用" : "缺少资源"}${row.name === "wangfugui" || row.name === "female-crusader" || row.name === "enchantress" ? ` · 档次 <select data-op-support-tier="${esc(name)}">${tierOptions(name, tiers[name] || "entry")}</select>` : ""}</span></label>`;
      }).join("")}</div>
      <div class="form-actions"><small>支援配置会先校验所选档次的 PVF 资源，再原子保存；辅助最多 1 个，协同最多 2 个。</small><button type="button" class="quiet" data-op-support-off>清空支援兵</button><button type="submit" class="primary">保存支援兵配置</button></div></form>`;
      supportBody += `<hr class="form-divider"><div class="gm-ops-checks">${(Array.isArray(support.profiles) ? support.profiles : []).map(p => `<span>${esc(p.companion)} · ${esc(p.tier)} · 模板 ${esc(p.templateId)} · ${esc(p.setName)} 套装 · Lv.${esc(p.level)}</span>`).join("")}</div>`;
    }
    content.innerHTML = banner("调试与支援兵", "DEBUG & SUPPORT", "调整运行中的全局/账号调试开关与支援兵配置；重启后恢复默认。", debug ? "ONLINE" : "—", "调试状态")
      + panel("调试开关", debugBody)
      + panel("支援兵配置", supportBody);
    bindDebug();
  }
  function bindDebug() {
    document.querySelectorAll("[data-op-debug-key]").forEach(button => button.addEventListener("click", () => run(async () => {
      const key = button.dataset.opDebugKey;
      const value = button.dataset.opDebugValue;
      const account = currentAccount();
      const body = { key, value };
      if (key === "infinite-fatigue") {
        if (!account) { feedback("请先选择账号。", true); return; }
        body.account = account;
      }
      if (!await confirmAction([`${value === "on" ? "开启" : "关闭"}调试开关 ${key}${body.account ? "（账号 " + body.account + "）" : ""}。`, "修改立即在运行中的服务进程生效，重启后恢复默认。"])) return;
      await GmApi.post("/api/debug", body);
      reportSuccess("调试开关已更新", null);
      await enterDebug();
    })));
    const supportForm = $("#opSupportProfile");
    if (supportForm) supportForm.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        const companions = [...document.querySelectorAll('input[name="opSupportPick"]:checked')].map(input => input.value);
        const auxiliary = companions.filter(name => ["wangfugui", "female-crusader", "enchantress"].includes(name));
        const synergy = companions.filter(name => ["guangbing", "nen-emperor"].includes(name));
        if (auxiliary.length > 1) { feedback("辅助职业最多选择 1 名。", true); return; }
        if (synergy.length > 2) { feedback("协同职业最多选择 2 名。", true); return; }
        if (!companions.length) { feedback("至少选择 1 名支援兵，或使用“清空支援兵”。", true); return; }
        const tiers = {};
        for (const name of ["wangfugui", "female-crusader", "enchantress"]) {
          const select = document.querySelector(`[data-op-support-tier="${name}"]`);
          tiers[name] = select ? select.value : "entry";
        }
        if (!await confirmAction([`保存支援兵配置：${companions.join("、")}。`, `辅助档次：王富贵 ${tiers.wangfugui} · 女圣骑士 ${tiers["female-crusader"]} · 小魔女 ${tiers.enchantress}。`])) return;
        await GmApi.post("/api/support-companions", { companions, tiers });
        reportSuccess("支援兵配置已保存", null);
        await enterDebug();
      });
    };
    const clear = $("[data-op-support-off]");
    if (clear) clear.addEventListener("click", () => run(async () => {
      if (!await confirmAction(["清空全部支援兵选择。", "会保留当前三个辅助档次，仅把启用名单置为 off。"])) return;
      await GmApi.post("/api/debug", { key: "support-companions", value: "off" });
      reportSuccess("支援兵已清空", null);
      await enterDebug();
    }));
  }

  const base = window.GmOps;
  if (!base) throw new Error("gm-ops.js 尚未加载");
  base.pages.push("social", "debug");
  const originalEnter = base.enter;
  base.enter = async function (page) {
    if (page === "social") return enterSocial();
    if (page === "debug") return enterDebug();
    return originalEnter.call(this, page);
  };
  const originalRefresh = base.refresh;
  base.refresh = async function (page) {
    if (page === "social") return enterSocial();
    if (page === "debug") return enterDebug();
    return originalRefresh.call(this, page);
  };
  const originalRender = base.render;
  base.render = function (page) {
    if (page === "social") return renderSocial();
    if (page === "debug") return renderDebug();
    return originalRender.call(this, page);
  };
})();
