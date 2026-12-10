const PROVIDERS = [
  {
    id: 'xiaodou',
    name: '小豆',
    sub: '豆包',
    loginUrl: 'https://www.doubao.com/',
    matchHosts: ['doubao.com'],
    cookieDomains: ['doubao.com'],
    authHints: ['sessionid', 'sid_tt', 'sessionid_ss'],
    authMode: 'exact',
  },
  {
    id: 'muse',
    name: 'Muse',
    sub: 'Meta',
    loginUrl: 'https://muse.ai/',
    matchHosts: ['muse.ai', 'meta.ai'],
    cookieDomains: ['muse.ai', 'meta.ai', 'meta.com', 'facebook.com'],
    authHints: ['abra_sess', 'c_user', 'xs', 'datr', 'session', 'auth'],
    authMode: 'includes',
  },
  {
    id: 'hark',
    name: 'Hark',
    sub: 'Hark AI',
    loginUrl: 'https://app.hark.com/',
    matchHosts: ['hark.com'],
    cookieDomains: ['app.hark.com', 'hark.com'],
    authHints: ['session', 'token', 'auth', 'hark'],
    authMode: 'includes',
  },
  {
    id: 'cue',
    name: 'Cue',
    sub: 'Manus',
    loginUrl: 'https://cue.im/',
    matchHosts: ['cue.im', 'manus.im'],
    cookieDomains: ['cue.im', 'manus.im', 'api.manus.im'],
    authHints: ['token', 'session', 'manus', 'cue', 'auth'],
    authMode: 'includes',
  },
  {
    id: 'dot',
    name: 'Dot',
    sub: 'ChatGPT',
    loginUrl: 'https://chatgpt.com/dots',
    matchHosts: ['chatgpt.com', 'openai.com'],
    cookieDomains: ['chatgpt.com', 'chat.openai.com', 'openai.com'],
    authHints: [
      '__secure-next-auth.session-token',
      '__secure-next-auth.session-token.0',
      'next-auth.session-token',
      'authjs.session-token',
    ],
    authMode: 'includes',
  },
];

let selectedId = 'xiaodou';
let currentCookieHeader = '';

const providerGrid = document.getElementById('providerGrid');
const autoTag = document.getElementById('autoTag');
const statusDot = document.getElementById('statusDot');
const statusTitle = document.getElementById('statusTitle');
const statusMeta = document.getElementById('statusMeta');
const copyBtn = document.getElementById('copyBtn');
const copyBtnText = document.getElementById('copyBtnText');
const openSiteBtn = document.getElementById('openSiteBtn');
const cookieOutput = document.getElementById('cookieOutput');

function getProvider(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

function renderProviders() {
  providerGrid.innerHTML = '';
  for (const p of PROVIDERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `provider-btn${p.id === selectedId ? ' active' : ''}`;
    btn.innerHTML = `<span class="provider-name">${p.name}</span><span class="provider-sub">${p.sub}</span>`;
    btn.addEventListener('click', () => {
      selectedId = p.id;
      autoTag.hidden = true;
      renderProviders();
      extractForSelected();
    });
    providerGrid.appendChild(btn);
  }
}

async function collectCookiesForProvider(provider) {
  const seen = new Map();
  for (const domain of provider.cookieDomains) {
    try {
      const list = await chrome.cookies.getAll({ domain });
      for (const c of list) {
        if (!c.name || !c.value) continue;
        // Prefer more specific domain or secure/httpOnly cookie when duplicates exist
        const prev = seen.get(c.name);
        if (!prev) {
          seen.set(c.name, c);
        } else {
          const prevScore = (prev.httpOnly ? 2 : 0) + (prev.secure ? 1 : 0) + prev.domain.length / 100;
          const nextScore = (c.httpOnly ? 2 : 0) + (c.secure ? 1 : 0) + c.domain.length / 100;
          if (nextScore > prevScore) seen.set(c.name, c);
        }
      }
    } catch (_) {
      // Ignore inaccessible domain
    }
  }
  return Array.from(seen.values());
}

function hasAuthCookie(provider, cookies) {
  const names = cookies.map((c) => c.name.toLowerCase());
  if (provider.authMode === 'exact') {
    return provider.authHints.some((hint) => names.includes(hint));
  }
  return provider.authHints.some((hint) => names.some((n) => n.includes(hint)));
}

async function extractForSelected() {
  const provider = getProvider(selectedId);
  copyBtn.disabled = true;
  copyBtn.classList.remove('copied');
  copyBtnText.textContent = '一键提取并复制 Cookie';
  statusDot.className = 'status-dot';
  statusTitle.textContent = `正在读取 ${provider.name}（${provider.sub}）Cookie…`;
  statusMeta.textContent = '包含 HttpOnly 登录凭据，仅保存在本地剪贴板。';

  const cookies = await collectCookiesForProvider(provider);
  const httpOnlyCount = cookies.filter((c) => c.httpOnly).length;
  const header = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  currentCookieHeader = header;
  cookieOutput.value = header;

  if (cookies.length === 0) {
    statusDot.className = 'status-dot empty';
    statusTitle.textContent = `未找到 ${provider.name} 的浏览器 Cookie`;
    statusMeta.textContent = `请先点击右侧「打开官网」登录 ${provider.sub}，登录成功后再点本插件提取。`;
    copyBtn.disabled = true;
    return;
  }

  const loggedIn = hasAuthCookie(provider, cookies);
  if (loggedIn) {
    statusDot.className = 'status-dot ok';
    statusTitle.textContent = `已检测到 ${provider.name} 登录态（共 ${cookies.length} 条）`;
    statusMeta.textContent = `含 ${httpOnlyCount} 条 HttpOnly 安全凭据 · 点击下方按钮一键复制。`;
  } else {
    statusDot.className = 'status-dot warn';
    statusTitle.textContent = `读到 ${cookies.length} 条 Cookie，但可能尚未登录`;
    statusMeta.textContent = `建议先在「打开官网」确认已登录后再提取，也可直接复制尝试导入。`;
  }
  copyBtn.disabled = false;
}

copyBtn.addEventListener('click', async () => {
  if (!currentCookieHeader) return;
  try {
    await navigator.clipboard.writeText(currentCookieHeader);
  } catch (_) {
    cookieOutput.select();
    document.execCommand('copy');
  }
  copyBtn.classList.add('copied');
  copyBtnText.textContent = '已复制！去 diehao-web 粘贴即可';
  setTimeout(() => {
    copyBtn.classList.remove('copied');
    copyBtnText.textContent = '一键提取并复制 Cookie';
  }, 2200);
});

openSiteBtn.addEventListener('click', () => {
  const provider = getProvider(selectedId);
  chrome.tabs.create({ url: provider.loginUrl });
});

async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      const host = new URL(tab.url).hostname.toLowerCase();
      const matched = PROVIDERS.find((p) =>
        p.matchHosts.some((h) => host === h || host.endsWith(`.${h}`))
      );
      if (matched) {
        selectedId = matched.id;
        autoTag.hidden = false;
      }
    }
  } catch (_) {
    // Fallback to default provider
  }
  renderProviders();
  await extractForSelected();
}

init();
