'use strict';

(() => {
  // 登录页跟随工作台最近一次主题选择（缺省浅色）；主题只影响外观，不涉及令牌。
  try {
    const theme = window.localStorage.getItem('gm100.theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch (_) {}
  const tokenInput = document.getElementById('token');
  const form = document.getElementById('login-form');
  const submitButton = document.getElementById('submit');
  const toggleButton = document.getElementById('toggle-token');
  const fileInput = document.getElementById('token-file');
  const errorBox = document.getElementById('error');
  const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
  const MAX_TOKEN_FILE_BYTES = 64 * 1024;
  let busy = false;

  function setError(message) {
    if (!errorBox) return;
    errorBox.textContent = message || '';
    errorBox.hidden = !message;
  }

  function setBusy(value) {
    busy = value;
    if (submitButton) {
      submitButton.disabled = value;
      submitButton.textContent = value ? '正在验证…' : '进入 GM 工作台';
    }
    if (tokenInput) tokenInput.disabled = value;
    if (toggleButton) toggleButton.disabled = value;
  }

  // 文件格式：纯令牌文本、GM_TOKEN=... 的 .env/配置文件，或含 token / gm.token 的 JSON。
  function extractToken(raw) {
    const text = String(raw || '').replace(/^\uFEFF/, '').trim();
    if (!text) return '';
    if (text.startsWith('{')) {
      try {
        const object = JSON.parse(text);
        const candidates = [
          object.token,
          object.gmToken,
          object.gm_token,
          object.gm && object.gm.token,
          object.data && object.data.token,
        ];
        for (const value of candidates) {
          if (typeof value === 'string' && value.trim()) return value.trim();
        }
      } catch (_) {
        // 不是合法 JSON 时继续按行解析。
      }
    }
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?(?:GM_TOKEN|gm_token|token)\s*=\s*(.+?)\s*$/);
      if (!match) continue;
      let value = match[1].trim();
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1).trim();
      }
      if (value) return value;
    }
    return /\s/.test(text) ? '' : text;
  }

  async function login(rawToken) {
    const token = String(rawToken || '').trim();
    if (!TOKEN_PATTERN.test(token)) {
      setError('令牌格式不正确：应为 8–128 位字母、数字或 . _ ~ -');
      return;
    }
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-GM-Request': '1',
        },
        body: JSON.stringify({ token }),
      });
      let payload = null;
      try { payload = await response.json(); } catch (_) { payload = null; }
      if (response.ok && payload && payload.ok) {
        window.location.replace('/gm/');
        return;
      }
      setError(payload && typeof payload.error === 'string'
        ? payload.error
        : (response.status === 403 ? '令牌不正确，或服务端未启用 GM 令牌' : '登录失败（HTTP ' + response.status + '）'));
    } catch (_) {
      setError('无法连接 GM 服务，请确认地址和端口是否正确');
    } finally {
      setBusy(false);
    }
  }

  if (!tokenInput || !form) return;

  form.addEventListener('submit', event => {
    event.preventDefault();
    login(tokenInput.value);
  });

  if (toggleButton) {
    toggleButton.addEventListener('click', () => {
      const showing = tokenInput.type === 'text';
      tokenInput.type = showing ? 'password' : 'text';
      toggleButton.textContent = showing ? '显示' : '隐藏';
      toggleButton.setAttribute('aria-label', showing ? '显示令牌' : '隐藏令牌');
      tokenInput.focus();
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      setError('');
      if (file.size > MAX_TOKEN_FILE_BYTES) {
        setError('令牌文件过大（不能超过 64 KB）');
        return;
      }
      try {
        const token = extractToken(await file.text());
        if (!token) {
          setError('没有在文件中找到有效令牌。支持纯令牌、GM_TOKEN=... 或 JSON 中的 token / gm.token 字段');
          return;
        }
        tokenInput.value = token;
        await login(token);
      } catch (_) {
        setError('读取令牌文件失败');
      }
    });
  }
})();
