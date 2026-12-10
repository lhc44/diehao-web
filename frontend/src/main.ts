import './styles.css';

interface MeInfo {
  authenticated: boolean;
  username?: string;
  role?: 'admin' | 'user';
  authMode?: string;
  siteTitle?: string;
  allowUserGroups?: boolean;
  trustProxySso?: boolean;
}

interface ProviderInfo {
  id: string;
  name: string;
  badge: string;
}

interface PublicAccount {
  uuid: string;
  providerId: string;
  providerName: string;
  alias: string;
  enabled: boolean;
  isExternal: boolean;
  model?: string;
  onlineStatus: string;
  quotaText?: string;
  quotaPercent?: number;
  cueAgents?: { id: string; name: string }[];
}

interface AdminAccount extends PublicAccount {
  hasCookie: boolean;
  hasApiKey: boolean;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  proxyUrl?: string;
  timezone?: string;
  email?: string;
  lastError?: string;
  lastCheckedMs: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  senderName?: string;
  providerId?: string;
  accountUuid?: string;
  media?: { kind: string; url: string; name?: string }[];
  createdAtMs: number;
}

interface WebGroupMember {
  accountUuid: string;
  rolePrompt: string;
  cueAgentId?: string;
}

interface WebGroup {
  id: string;
  owner: string;
  name: string;
  mode: string;
  sharedContext: string;
  commanderUuid?: string;
  members: WebGroupMember[];
  messages: ChatMessage[];
}

interface WebNote {
  id: string;
  owner: string;
  title: string;
  content: string;
  pinned: boolean;
  tags: string[];
  updatedAtMs: number;
}

interface WebSettings {
  siteTitle: string;
  defaultProxyUrl?: string;
  autoApproveSafeTools: boolean;
  allowUserGroups: boolean;
}

interface StandaloneUser {
  username: string;
  role: 'admin' | 'user';
  note: string;
  enabled: boolean;
}

type NavTab = 'chat' | 'groups' | 'notes' | 'accounts' | 'settings';

const state = {
  me: null as MeInfo | null,
  tab: 'chat' as NavTab,
  theme: (localStorage.getItem('diehao_theme') || 'dark') as 'dark' | 'light',
  listCollapsed: false,
  mobileShowList: false,
  search: '',
  providers: [] as ProviderInfo[],
  accounts: [] as PublicAccount[],
  adminAccounts: [] as AdminAccount[],
  groups: [] as WebGroup[],
  notes: [] as WebNote[],
  settings: null as WebSettings | null,
  users: [] as StandaloneUser[],
  // Active selection
  activeChatKey: '' as string, // account uuid or "auto:<providerId>"
  chatMessages: [] as ChatMessage[],
  streaming: false,
  activeGroupId: '' as string,
  activeNoteId: '' as string,
  // Modal state
  modal: null as null | 'account' | 'group' | 'user',
  editingAccount: null as AdminAccount | null,
  editingGroup: null as WebGroup | null,
  editingUser: null as StandaloneUser | null,
  // QR & OAuth helper state
  qrToken: '',
  qrImg: '',
  qrStatus: '',
  qrTimer: 0 as number,
  harkNonce: '',
  harkAuthUrl: '',
};

document.documentElement.setAttribute('data-theme', state.theme);

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMarkdown(raw: string): string {
  let text = esc(raw || '');
  // Code blocks
  text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_m, _lang, code) => `<pre><code>${code}</code></pre>`);
  // Inline code
  text = text.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  // Bold
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Links
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--accent)">$1</a>');
  // Line breaks
  text = text.replace(/\n/g, '<br>');
  return text;
}

function showToast(msg: string) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

async function api<T = any>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts?.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

async function bootstrap() {
  try {
    state.me = await api<MeInfo>('/api/me');
  } catch {
    state.me = { authenticated: false };
  }
  if (state.me?.siteTitle) {
    document.title = state.me.siteTitle;
  }
  if (state.me?.authenticated) {
    await refreshAllData();
  }
  render();
}

async function refreshAllData() {
  const ch = await api<{ providers: ProviderInfo[]; accounts: PublicAccount[] }>('/api/chat/channels');
  state.providers = ch.providers || [];
  state.accounts = ch.accounts || [];

  const g = await api<{ groups: WebGroup[] }>('/api/groups');
  state.groups = g.groups || [];

  const n = await api<{ notes: WebNote[] }>('/api/notes');
  state.notes = n.notes || [];

  if (state.me?.role === 'admin') {
    const [aa, st, us] = await Promise.all([
      api<{ accounts: AdminAccount[] }>('/api/admin/accounts'),
      api<{ settings: WebSettings }>('/api/admin/settings'),
      api<{ users: StandaloneUser[] }>('/api/admin/users'),
    ]);
    state.adminAccounts = aa.accounts || [];
    state.settings = st.settings;
    state.users = us.users || [];
  }

  if (!state.activeChatKey && state.accounts.length > 0) {
    state.activeChatKey = state.accounts[0].uuid;
    await loadChatHistory(state.activeChatKey);
  }
  if (!state.activeGroupId && state.groups.length > 0) {
    state.activeGroupId = state.groups[0].id;
  }
  if (!state.activeNoteId && state.notes.length > 0) {
    state.activeNoteId = state.notes[0].id;
  }
}

async function loadChatHistory(key: string) {
  if (!key) return;
  try {
    const res = await api<{ messages: ChatMessage[] }>(`/api/chat/history/${encodeURIComponent(key)}`);
    state.chatMessages = res.messages || [];
  } catch {
    state.chatMessages = [];
  }
}

// ==================== SSE HELPERS ====================

async function sendDirectChat(prompt: string, clearContext = false) {
  if (state.streaming || !prompt.trim()) return;
  const key = state.activeChatKey;
  if (!key) {
    showToast('请先在左侧选择一个 AI 渠道或账号');
    return;
  }
  state.streaming = true;
  const isAuto = key.startsWith('auto:');
  const body: any = { prompt: prompt.trim(), clearContext, historyKey: key };
  if (isAuto) {
    body.providerId = key.slice(5);
  } else {
    body.accountUuid = key;
  }

  state.chatMessages.push({
    id: 'tmp-u-' + Date.now(),
    role: 'user',
    content: prompt.trim(),
    senderName: state.me?.username,
    createdAtMs: Date.now(),
  });
  const aiPlaceholder: ChatMessage = {
    id: 'tmp-a-' + Date.now(),
    role: 'assistant',
    content: '正在连接原生协议通道…',
    senderName: isAuto ? `智能切号 (${key.slice(5)})` : (state.accounts.find(a => a.uuid === key)?.alias || 'AI'),
    createdAtMs: Date.now(),
  };
  state.chatMessages.push(aiPlaceholder);
  render();
  scrollChatBottom();

  try {
    const res = await fetch('/api/chat/send', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      aiPlaceholder.content = `❌ ${err.error || '发送失败'}`;
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let curEvent = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (line.startsWith('event:')) {
          curEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;
          try {
            const payload = JSON.parse(dataStr);
            if (curEvent === 'meta') {
              aiPlaceholder.senderName = `${payload.alias} (${payload.providerName})`;
            } else if (curEvent === 'delta') {
              aiPlaceholder.content = payload.text || '';
              updateLastBubble(aiPlaceholder.content);
            } else if (curEvent === 'done') {
              aiPlaceholder.content = payload.content || aiPlaceholder.content;
              aiPlaceholder.media = payload.media || [];
              render();
              scrollChatBottom();
            } else if (curEvent === 'error') {
              aiPlaceholder.content = `❌ ${payload.error || '请求异常'}`;
              render();
            }
          } catch {}
        }
      }
    }
  } catch (e: any) {
    aiPlaceholder.content = `❌ 网络错误: ${e?.message || e}`;
  } finally {
    state.streaming = false;
    render();
    scrollChatBottom();
  }
}

async function sendGroupChat(prompt: string) {
  if (state.streaming || !prompt.trim()) return;
  const g = state.groups.find(x => x.id === state.activeGroupId);
  if (!g) return;
  state.streaming = true;
  g.messages.push({
    id: 'tmp-gu-' + Date.now(),
    role: 'user',
    content: prompt.trim(),
    senderName: state.me?.username,
    createdAtMs: Date.now(),
  });
  const liveMap = new Map<string, ChatMessage>();
  render();
  scrollChatBottom();

  try {
    const res = await fetch(`/api/groups/${encodeURIComponent(g.id)}/send`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: prompt.trim(), mode: g.mode }),
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      showToast(err.error || '群聊发送失败');
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let curEvent = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (line.startsWith('event:')) {
          curEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;
          try {
            const p = JSON.parse(dataStr);
            if (curEvent === 'member_start') {
              const m: ChatMessage = {
                id: 'tmp-gm-' + p.accountUuid + '-' + Date.now(),
                role: 'assistant',
                content: '思考中…',
                senderName: p.alias,
                providerId: p.providerId,
                accountUuid: p.accountUuid,
                createdAtMs: Date.now(),
              };
              liveMap.set(p.accountUuid, m);
              g.messages.push(m);
              render();
              scrollChatBottom();
            } else if (curEvent === 'member_delta') {
              const m = liveMap.get(p.accountUuid);
              if (m) {
                m.content = p.text || '';
                const el = document.getElementById('bubble_' + m.id);
                if (el) el.innerHTML = renderMarkdown(m.content);
                scrollChatBottom();
              }
            } else if (curEvent === 'member_done') {
              const m = liveMap.get(p.accountUuid);
              if (m) {
                m.content = p.content || m.content;
                m.media = p.media || [];
              }
              render();
              scrollChatBottom();
            } else if (curEvent === 'member_error') {
              const m = liveMap.get(p.accountUuid);
              if (m) m.content = `❌ ${p.error}`;
              render();
            }
          } catch {}
        }
      }
    }
  } finally {
    state.streaming = false;
    render();
    scrollChatBottom();
  }
}

function updateLastBubble(content: string) {
  const last = state.chatMessages[state.chatMessages.length - 1];
  if (!last) return;
  const el = document.getElementById('bubble_' + last.id);
  if (el) {
    el.innerHTML = renderMarkdown(content);
    scrollChatBottom();
  }
}

function scrollChatBottom() {
  const box = document.getElementById('chatScrollBox');
  if (box) box.scrollTop = box.scrollHeight;
}

// ==================== RENDERING ====================

function render() {
  const app = document.getElementById('app')!;
  if (!state.me?.authenticated) {
    app.innerHTML = renderLogin();
    bindLoginEvents();
    return;
  }

  const isAdmin = state.me.role === 'admin';
  const wideView = state.tab === 'accounts' || state.tab === 'settings';
  const wbCls = [
    'workbench',
    wideView ? 'wide-view' : '',
    !wideView && state.listCollapsed ? 'list-collapsed' : '',
    state.mobileShowList ? 'mobile-show-list' : '',
  ].filter(Boolean).join(' ');

  app.innerHTML = `
    <div class="${wbCls}">
      ${renderNavRail(isAdmin)}
      ${wideView ? '' : renderListPanel(isAdmin)}
      <main class="main-panel">
        ${state.tab === 'chat' ? renderChatMain() : ''}
        ${state.tab === 'groups' ? renderGroupMain() : ''}
        ${state.tab === 'notes' ? renderNotesMain() : ''}
        ${state.tab === 'accounts' && isAdmin ? renderAdminAccountsMain() : ''}
        ${state.tab === 'settings' && isAdmin ? renderAdminSettingsMain() : ''}
      </main>
    </div>
    ${state.modal ? renderModal() : ''}
  `;

  bindWorkbenchEvents();
}

function renderLogin(): string {
  return `
    <div class="login-shell">
      <div class="login-card">
        <div class="login-logo">
          <div class="login-logo-icon">叠</div>
          <div>
            <h1>${esc(state.me?.siteTitle || '叠号 Web')}</h1>
            <p>多 AI 账号协同工作台 · 管理员 / 授权人隔离</p>
          </div>
        </div>
        <form id="loginForm" class="form-grid">
          <div class="field">
            <label>用户名</label>
            <input id="loginUser" placeholder="请输入用户名" autocomplete="username" required />
          </div>
          <div class="field">
            <label>密码</label>
            <input id="loginPass" type="password" placeholder="请输入密码" autocomplete="current-password" required />
          </div>
          <button class="btn primary" type="submit" style="width:100%;margin-top:6px;padding:10px">登录工作台</button>
        </form>
      </div>
    </div>
  `;
}

function renderNavRail(isAdmin: boolean): string {
  return `
    <aside class="nav-rail">
      <div class="rail-brand" title="叠号 Web">叠</div>
      <button class="rail-btn ${state.tab === 'chat' ? 'active' : ''}" data-tab="chat" title="AI 单聊">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      </button>
      <button class="rail-btn ${state.tab === 'groups' ? 'active' : ''}" data-tab="groups" title="多 AI 群聊">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
      </button>
      <button class="rail-btn ${state.tab === 'notes' ? 'active' : ''}" data-tab="notes" title="全局笔记本">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
      </button>
      ${isAdmin ? `
        <button class="rail-btn ${state.tab === 'accounts' ? 'active' : ''}" data-tab="accounts" title="账号管理（仅管理员）">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        </button>
        <button class="rail-btn ${state.tab === 'settings' ? 'active' : ''}" data-tab="settings" title="系统与授权设置（仅管理员）">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </button>
      ` : ''}
      <div class="rail-spacer"></div>
      <span class="role-pill ${isAdmin ? 'admin' : 'user'}" title="${esc(state.me?.username || '')}">${isAdmin ? '管理员' : '授权'}</span>
      <button class="rail-btn" id="toggleThemeBtn" title="切换深浅主题">
        ${state.theme === 'dark'
          ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>'
          : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'}
      </button>
      ${state.me?.authMode === 'standalone' ? `
        <button class="rail-btn" id="logoutBtn" title="退出登录">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        </button>
      ` : ''}
    </aside>
  `;
}

function renderListPanel(isAdmin: boolean): string {
  if (state.tab === 'chat') {
    const q = state.search.trim().toLowerCase();
    const groupsHtml = state.providers.map(p => {
      const list = state.accounts.filter(a =>
        a.providerId === p.id &&
        (!q || a.alias.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
      );
      if (list.length === 0) return '';
      const autoKey = `auto:${p.id}`;
      return `
        <div class="group-label">
          <span>${esc(p.name)}</span>
          <span>${list.length} 号</span>
        </div>
        ${list.length > 1 ? `
          <div class="list-item ${state.activeChatKey === autoKey ? 'active' : ''}" data-chat-key="${esc(autoKey)}">
            <div class="item-top">
              <div class="item-name-wrap">
                <span class="status-dot online"></span>
                <span class="item-name">⚡ 智能选号（最高额度）</span>
              </div>
              <span class="item-badge">自动</span>
            </div>
          </div>
        ` : ''}
        ${list.map(a => {
          const pct = typeof a.quotaPercent === 'number' ? Math.max(0, Math.min(100, a.quotaPercent)) : null;
          const fillCls = pct === null ? '' : pct < 20 ? 'low' : pct < 50 ? 'warn' : '';
          return `
            <div class="list-item ${state.activeChatKey === a.uuid ? 'active' : ''}" data-chat-key="${esc(a.uuid)}">
              <div class="item-top">
                <div class="item-name-wrap">
                  <span class="status-dot ${esc(a.onlineStatus)}"></span>
                  <span class="item-name">${esc(a.alias)}</span>
                </div>
                <span class="item-badge">${esc(a.model || p.badge)}</span>
              </div>
              ${pct !== null || a.quotaText ? `
                <div class="quota-row">
                  <div class="quota-track"><div class="quota-fill ${fillCls}" style="width:${pct ?? 100}%"></div></div>
                  <span class="quota-text">${esc(a.quotaText || (pct !== null ? `${Math.round(pct)}%` : ''))}</span>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      `;
    }).join('');

    return `
      <aside class="list-panel">
        <div class="list-header">
          <div class="list-header-row">
            <span class="list-title">AI 渠道与账号</span>
            ${isAdmin ? '<button class="btn sm primary" id="quickAddAccountBtn">+ 加号</button>' : ''}
          </div>
          <input class="search-input" id="listSearchInput" value="${esc(state.search)}" placeholder="搜索渠道或账号…" />
        </div>
        <div class="list-body">
          ${groupsHtml || `<div class="empty-state" style="padding:20px 10px"><p>${isAdmin ? '暂无启用账号，点击右上角「+ 加号」添加。' : '暂无可用通道，请联系管理员在后台启用账号。'}</p></div>`}
        </div>
      </aside>
    `;
  }

  if (state.tab === 'groups') {
    return `
      <aside class="list-panel">
        <div class="list-header">
          <div class="list-header-row">
            <span class="list-title">多 AI 协同群聊</span>
            ${isAdmin || state.me?.allowUserGroups ? '<button class="btn sm primary" id="newGroupBtn">+ 建群</button>' : ''}
          </div>
        </div>
        <div class="list-body">
          ${state.groups.map(g => `
            <div class="list-item ${state.activeGroupId === g.id ? 'active' : ''}" data-group-id="${esc(g.id)}">
              <div class="item-top">
                <span class="item-name">${esc(g.name)}</span>
                <span class="item-badge">${esc(modeLabel(g.mode))}</span>
              </div>
              <div class="quota-text">${g.members.length} 个 AI 成员 · ${g.messages.length} 条消息</div>
            </div>
          `).join('') || '<div class="empty-state"><p>暂无群聊，点击「+ 建群」发起多 AI 协作。</p></div>'}
        </div>
      </aside>
    `;
  }

  return `
    <aside class="list-panel">
      <div class="list-header">
        <div class="list-header-row">
          <span class="list-title">Markdown 笔记本</span>
          <button class="btn sm primary" id="newNoteBtn">+ 新建</button>
        </div>
      </div>
      <div class="list-body">
        ${state.notes.map(n => `
          <div class="list-item ${state.activeNoteId === n.id ? 'active' : ''}" data-note-id="${esc(n.id)}">
            <div class="item-top">
              <span class="item-name">${n.pinned ? '📌 ' : ''}${esc(n.title)}</span>
            </div>
            <div class="quota-text">${esc((n.content || '').slice(0, 36) || '空笔记')}</div>
          </div>
        `).join('') || '<div class="empty-state"><p>点击「+ 新建」记录灵感或收藏 AI 回复。</p></div>'}
      </div>
    </aside>
  `;
}

function modeLabel(m: string): string {
  if (m === 'review') return '评审流';
  if (m === 'a2a') return 'A2A 接力';
  if (m === 'commander') return '指挥官';
  return '并行讨论';
}

function renderChatMain(): string {
  const key = state.activeChatKey;
  const isAuto = key.startsWith('auto:');
  const acct = isAuto ? null : state.accounts.find(a => a.uuid === key);
  const prov = isAuto ? state.providers.find(p => p.id === key.slice(5)) : null;
  const title = isAuto ? `⚡ ${prov?.name || key.slice(5)} · 智能切号` : (acct ? acct.alias : '请选择对话渠道');
  const sub = isAuto ? '自动选择同平台剩余额度最高账号' : (acct ? `${acct.providerName}${acct.quotaText ? ' · ' + acct.quotaText : ''}` : '');

  return `
    <header class="main-header">
      <div class="main-header-left">
        <button class="btn sm" id="toggleListBtn" title="折叠/展开列表">☰</button>
        <div>
          <div class="main-header-title">${esc(title)}</div>
          ${sub ? `<div class="main-header-sub">${esc(sub)}</div>` : ''}
        </div>
      </div>
      <div class="main-header-actions">
        ${key ? '<button class="btn sm" id="clearChatBtn">清空会话</button>' : ''}
      </div>
    </header>
    <div class="chat-messages" id="chatScrollBox">
      ${state.chatMessages.length === 0 ? `
        <div class="empty-state">
          <h3>${esc(title)}</h3>
          <p>纯服务端原生协议直连通道，授权人仅使用对话、零凭据暴露。输入问题即可开始流式对话。</p>
        </div>
      ` : state.chatMessages.map(m => `
        <div class="msg-row ${m.role}">
          <div class="msg-meta">
            <span>${esc(m.senderName || (m.role === 'user' ? '我' : 'AI'))}</span>
          </div>
          <div class="msg-bubble" id="bubble_${esc(m.id)}">${renderMarkdown(m.content)}</div>
          ${m.media && m.media.length > 0 ? `
            <div class="msg-media">
              ${m.media.map(md => md.kind === 'image' ? `<img src="${esc(md.url)}" alt="${esc(md.name || 'image')}" />` : `<a class="chip" href="${esc(md.url)}" target="_blank">${esc(md.name || md.url)}</a>`).join('')}
            </div>
          ` : ''}
        </div>
      `).join('')}
    </div>
    <div class="composer-wrap">
      <div class="composer-box">
        <textarea class="composer-input" id="chatInput" placeholder="输入消息，Enter 发送，Shift+Enter 换行…" ${!key || state.streaming ? 'disabled' : ''}></textarea>
        <button class="btn primary" id="sendChatBtn" style="height:44px;padding:0 18px" ${!key || state.streaming ? 'disabled' : ''}>${state.streaming ? '回复中…' : '发送'}</button>
      </div>
    </div>
  `;
}

function renderGroupMain(): string {
  const g = state.groups.find(x => x.id === state.activeGroupId);
  if (!g) {
    return `
      <header class="main-header"><div class="main-header-title">多 AI 协同群聊</div></header>
      <div class="empty-state"><h3>选择一个群聊或新建群聊</h3><p>支持将 Muse / Hark / Cue / 小豆 / ChatGPT Dot / OpenAI API 混编进同一群聊，进行并行讨论、评审流与 A2A 接力。</p></div>
    `;
  }
  const memberChips = g.members.map(m => {
    const a = state.accounts.find(x => x.uuid === m.accountUuid);
    return a ? `<button class="chip" data-insert-mention="@${esc(a.alias)} ">@${esc(a.alias)}</button>` : '';
  }).join('');

  return `
    <header class="main-header">
      <div class="main-header-left">
        <button class="btn sm" id="toggleListBtn">☰</button>
        <div>
          <div class="main-header-title">${esc(g.name)}</div>
          <div class="main-header-sub">${g.members.length} 个成员 · 模式：${esc(modeLabel(g.mode))}</div>
        </div>
      </div>
      <div class="main-header-actions">
        <select id="groupModeSelect" class="btn sm" style="background:var(--bg-input)">
          <option value="parallel" ${g.mode === 'parallel' ? 'selected' : ''}>并行讨论</option>
          <option value="review" ${g.mode === 'review' ? 'selected' : ''}>评审流</option>
          <option value="a2a" ${g.mode === 'a2a' ? 'selected' : ''}>A2A 接力</option>
        </select>
        <button class="btn sm" id="editGroupBtn">群设置</button>
        <button class="btn sm danger" id="deleteGroupBtn">删除</button>
      </div>
    </header>
    <div class="chat-messages" id="chatScrollBox">
      ${g.messages.length === 0 ? `
        <div class="empty-state"><h3>${esc(g.name)}</h3><p>直接发送即可向全员提问，或点击下方 @成员 标签精准点名。</p></div>
      ` : g.messages.map(m => `
        <div class="msg-row ${m.role}">
          <div class="msg-meta">
            <span>${esc(m.senderName || (m.role === 'user' ? '我' : 'AI'))}</span>
            ${m.providerId ? `<span class="item-badge">${esc(m.providerId)}</span>` : ''}
          </div>
          <div class="msg-bubble" id="bubble_${esc(m.id)}">${renderMarkdown(m.content)}</div>
        </div>
      `).join('')}
    </div>
    <div class="composer-wrap">
      <div class="composer-chips">
        <button class="chip" data-insert-mention="@全体 ">@全体</button>
        ${memberChips}
      </div>
      <div class="composer-box">
        <textarea class="composer-input" id="groupInput" placeholder="向群聊发送协作指令…" ${state.streaming ? 'disabled' : ''}></textarea>
        <button class="btn primary" id="sendGroupBtn" style="height:44px;padding:0 18px" ${state.streaming ? 'disabled' : ''}>${state.streaming ? '协作中…' : '发送'}</button>
      </div>
    </div>
  `;
}

function renderNotesMain(): string {
  const n = state.notes.find(x => x.id === state.activeNoteId);
  if (!n) {
    return `
      <header class="main-header"><div class="main-header-title">全局笔记本</div></header>
      <div class="empty-state"><h3>暂无选中笔记</h3><p>在左侧点击「+ 新建」创建 Markdown 笔记。</p></div>
    `;
  }
  return `
    <header class="main-header">
      <div class="main-header-left">
        <button class="btn sm" id="toggleListBtn">☰</button>
        <div class="main-header-title">编辑笔记</div>
      </div>
      <div class="main-header-actions">
        <button class="btn sm primary" id="saveNoteBtn">保存</button>
        <button class="btn sm danger" id="deleteNoteBtn">删除</button>
      </div>
    </header>
    <div class="note-editor-wrap">
      <input class="note-title-input" id="noteTitleInput" value="${esc(n.title)}" placeholder="笔记标题" />
      <textarea class="note-body-input" id="noteBodyInput" placeholder="支持 Markdown 格式…">${esc(n.content)}</textarea>
    </div>
  `;
}

function renderAdminAccountsMain(): string {
  return `
    <header class="main-header">
      <div class="main-header-left">
        <div>
          <div class="main-header-title">账号池管理（仅管理员可见）</div>
          <div class="main-header-sub">支持 Muse / Hark / Cue / 小豆 / ChatGPT Dot 原生协议与 OpenAI 兼容 API · 授权人仅可使用、零凭据暴露</div>
        </div>
      </div>
      <div class="main-header-actions">
        <button class="btn sm" id="refreshAllBtn">🔄 全部刷额度</button>
        <button class="btn sm primary" id="openAddAccountBtn">+ 新增账号</button>
      </div>
    </header>
    <div class="admin-scroll">
      <div class="card-grid">
        ${state.adminAccounts.map(a => {
          const pct = typeof a.quotaPercent === 'number' ? Math.max(0, Math.min(100, a.quotaPercent)) : null;
          return `
            <div class="admin-card">
              <div class="admin-card-head">
                <div>
                  <div style="display:flex;align-items:center;gap:7px">
                    <span class="status-dot ${esc(a.onlineStatus)}"></span>
                    <strong>${esc(a.alias)}</strong>
                    ${!a.enabled ? '<span class="item-badge" style="color:#f87171">已禁用</span>' : ''}
                  </div>
                  <div class="main-header-sub" style="margin-top:2px">${esc(a.providerName)}${a.email ? ' · ' + esc(a.email) : ''}</div>
                </div>
                <span class="item-badge">${a.providerId === 'openai_api' ? (a.hasApiKey ? '已配 Key' : '无 Key') : (a.hasCookie ? '已录 Cookie' : '未登录')}</span>
              </div>
              ${pct !== null || a.quotaText ? `
                <div class="quota-row">
                  <div class="quota-track"><div class="quota-fill ${pct !== null && pct < 20 ? 'low' : pct !== null && pct < 50 ? 'warn' : ''}" style="width:${pct ?? 100}%"></div></div>
                  <span class="quota-text">${esc(a.quotaText || (pct !== null ? `${Math.round(pct)}%` : ''))}</span>
                </div>
              ` : ''}
              <div class="admin-card-meta">
                ${a.providerId === 'openai_api' ? `<div>接口：${esc(a.baseUrl || '-')} · 模型：${esc(a.model || '-')}</div>` : ''}
                <div>代理：${esc(a.proxyUrl || '跟随全局默认代理')}</div>
                ${a.lastError ? `<div style="color:#f87171">最近异常：${esc(a.lastError)}</div>` : ''}
              </div>
              <div class="admin-card-actions">
                <button class="btn sm" data-refresh-acct="${esc(a.uuid)}">刷额度</button>
                ${a.providerId === 'cue' ? `<button class="btn sm" data-sync-cue="${esc(a.uuid)}">同步 Agent</button>` : ''}
                <button class="btn sm" data-edit-acct="${esc(a.uuid)}">编辑</button>
                <button class="btn sm" data-toggle-acct="${esc(a.uuid)}">${a.enabled ? '禁用' : '启用'}</button>
                <button class="btn sm danger" data-del-acct="${esc(a.uuid)}">删除</button>
              </div>
            </div>
          `;
        }).join('') || '<div class="empty-state"><h3>还没有任何账号</h3><p>点击右上角「+ 新增账号」录入 Muse / Hark / Cue / 小豆 / ChatGPT Dot 或 OpenAI API 账号。</p></div>'}
      </div>
    </div>
  `;
}

function renderAdminSettingsMain(): string {
  const s = state.settings || { siteTitle: '叠号 Web', defaultProxyUrl: '', autoApproveSafeTools: true, allowUserGroups: true };
  return `
    <header class="main-header">
      <div class="main-header-title">系统设置与用户授权（仅管理员）</div>
    </header>
    <div class="admin-scroll">
      <div class="settings-box">
        <div class="section-card">
          <h2>全局运行与网络代理</h2>
          <div class="form-grid">
            <div class="field">
              <label>站点标题</label>
              <input id="setSiteTitle" value="${esc(s.siteTitle)}" />
            </div>
            <div class="field">
              <label>全局默认出站代理（HTTP / SOCKS5，如 http://127.0.0.1:10808）</label>
              <input id="setDefaultProxy" value="${esc(s.defaultProxyUrl || '')}" placeholder="留空直连" />
            </div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
              <input type="checkbox" id="setAutoApprove" ${s.autoApproveSafeTools ? 'checked' : ''} />
              <span>协议通道自动审批安全读写工具请求（仍拦截删除/付款/改密等高危操作）</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
              <input type="checkbox" id="setAllowUserGroups" ${s.allowUserGroups ? 'checked' : ''} />
              <span>允许普通授权用户创建和管理自己的多 AI 群聊</span>
            </label>
            <div>
              <button class="btn primary" id="saveSettingsBtn">保存全局设置</button>
            </div>
          </div>
        </div>

        <div class="section-card">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <h2>独立用户与 RBAC 授权管理</h2>
            <button class="btn sm primary" id="openAddUserBtn">+ 新增用户</button>
          </div>
          ${state.me?.trustProxySso ? '<p style="font-size:12px;color:var(--green)">当前已启用反向代理门户 SSO 模式：通过 Homelab 门户进入的用户会自动按门户角色（admin / 授权人）映射权限；下方用户表供独立访问时使用。</p>' : ''}
          <table class="user-table">
            <thead><tr><th>用户名</th><th>角色</th><th>备注</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              ${state.users.map(u => `
                <tr>
                  <td><strong>${esc(u.username)}</strong></td>
                  <td><span class="role-pill ${u.role}">${u.role === 'admin' ? '管理员' : '授权人'}</span></td>
                  <td>${esc(u.note || '-')}</td>
                  <td>${u.enabled ? '启用' : '禁用'}</td>
                  <td>
                    <button class="btn sm" data-edit-user="${esc(u.username)}">编辑</button>
                    ${u.username !== state.me?.username ? `<button class="btn sm danger" data-del-user="${esc(u.username)}">删除</button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderModal(): string {
  if (state.modal === 'account') {
    const a = state.editingAccount;
    const pid = a?.providerId || 'dot';
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head">
            <h3>${a ? '编辑账号' : '新增 AI 账号'}</h3>
            <button class="btn sm" id="closeModalBtn">✕</button>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>渠道类型</label>
              <select id="acctProvider" ${a ? 'disabled' : ''}>
                <option value="dot" ${pid === 'dot' ? 'selected' : ''}>ChatGPT · Dot（Aeon 原生直连）</option>
                <option value="muse" ${pid === 'muse' ? 'selected' : ''}>Muse · Meta（Noise+Protobuf 原生）</option>
                <option value="hark" ${pid === 'hark' ? 'selected' : ''}>Hark（原生协议 + PKCE）</option>
                <option value="cue" ${pid === 'cue' ? 'selected' : ''}>Cue（RPC + Socket.IO 原生）</option>
                <option value="xiaodou" ${pid === 'xiaodou' ? 'selected' : ''}>小豆 · 豆包（原生直连 + 扫码登录）</option>
                <option value="openai_api" ${pid === 'openai_api' ? 'selected' : ''}>OpenAI 兼容 API</option>
              </select>
            </div>
            <div class="field">
              <label>账号备注名称（授权人可见）</label>
              <input id="acctAlias" value="${esc(a?.alias || '')}" placeholder="如：ChatGPT 主号 / 豆包 1 号 / Qwen 125B" />
            </div>

            <div id="cookieSection" class="form-grid">
              <div class="field">
                <label>Cookie / Token 凭据${a?.hasCookie ? '（留空保持原 Cookie 不变）' : ''}</label>
                <textarea id="acctCookie" placeholder="粘贴对应平台的完整 Cookie Header（如 sessionid=...; __Secure-next-auth.session-token=...）"></textarea>
              </div>
              <div id="xiaodouQrSection" style="display:none">
                <button class="btn sm primary" type="button" id="startXiaodouQrBtn">📱 生成小豆 / 豆包登录二维码</button>
                ${state.qrImg ? `
                  <div class="qr-box" style="margin-top:8px">
                    <img src="${esc(state.qrImg)}" alt="小豆扫码登录" />
                    <div style="font-size:12px;color:var(--text-muted)">${esc(state.qrStatus || '请使用豆包 / 抖音 App 扫码')}</div>
                  </div>
                ` : ''}
              </div>
              <div id="harkOauthSection" style="display:none">
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button class="btn sm primary" type="button" id="startHarkOauthBtn">🔗 生成 Hark OAuth 授权链接</button>
                </div>
                ${state.harkAuthUrl ? `
                  <div class="field" style="margin-top:8px">
                    <label>1. 打开链接登录授权：</label>
                    <a href="${esc(state.harkAuthUrl)}" target="_blank" style="color:var(--accent);word-break:break-all;font-size:12px">${esc(state.harkAuthUrl)}</a>
                    <label style="margin-top:6px">2. 登录完成后粘贴浏览器跳转的回调 URL：</label>
                    <div style="display:flex;gap:6px">
                      <input id="harkCallbackInput" placeholder="粘贴回调 URL (含 code=...)" />
                      <button class="btn sm primary" type="button" id="redeemHarkBtn">换取 Cookie</button>
                    </div>
                  </div>
                ` : ''}
              </div>
            </div>

            <div id="openaiSection" class="form-grid" style="display:none">
              <div class="field">
                <label>API Base URL</label>
                <input id="acctBaseUrl" value="${esc(a?.baseUrl || '')}" placeholder="如 https://api.openai.com/v1" />
              </div>
              <div class="field">
                <label>API Key${a?.hasApiKey ? '（留空保持原 Key 不变）' : ''}</label>
                <input id="acctApiKey" type="password" placeholder="sk-..." />
              </div>
              <div class="field">
                <label>模型名称</label>
                <input id="acctModel" value="${esc(a?.model || '')}" placeholder="如 gpt-4o / qwen-2.5-72b" />
              </div>
              <div class="field">
                <label>系统提示词（可选）</label>
                <textarea id="acctSysPrompt" placeholder="可选人设或指令">${esc(a?.systemPrompt || '')}</textarea>
              </div>
            </div>

            <div class="field">
              <label>独立代理地址（可选，留空继承全局代理）</label>
              <input id="acctProxy" value="${esc(a?.proxyUrl || '')}" placeholder="http://127.0.0.1:10808 或 socks5://..." />
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" id="cancelModalBtn">取消</button>
            <button class="btn primary" id="saveAccountBtn">保存账号</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'group') {
    const g = state.editingGroup;
    const selectedSet = new Set((g?.members || []).map(m => m.accountUuid));
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head">
            <h3>${g ? '编辑群聊' : '新建多 AI 群聊'}</h3>
            <button class="btn sm" id="closeModalBtn">✕</button>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>群聊名称</label>
              <input id="grpName" value="${esc(g?.name || '')}" placeholder="如：架构评审小组 / 全平台对比群" />
            </div>
            <div class="field">
              <label>协作模式</label>
              <select id="grpMode">
                <option value="parallel" ${(g?.mode || 'parallel') === 'parallel' ? 'selected' : ''}>并行讨论（同时回复）</option>
                <option value="review" ${g?.mode === 'review' ? 'selected' : ''}>评审流（依次评审补充）</option>
                <option value="a2a" ${g?.mode === 'a2a' ? 'selected' : ''}>A2A 接力（依次推进）</option>
              </select>
            </div>
            <div class="field">
              <label>共享上下文 / 技能指令（可选）</label>
              <textarea id="grpContext" placeholder="所有群成员共享的背景信息…">${esc(g?.sharedContext || '')}</textarea>
            </div>
            <div class="field">
              <label>勾选加入群聊的 AI 成员</label>
              <div style="display:flex;flex-direction:column;gap:6px;max-height:180px;overflow-y:auto;padding:8px;background:var(--bg-input);border-radius:9px">
                ${state.accounts.map(a => `
                  <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
                    <input type="checkbox" class="grp-member-chk" value="${esc(a.uuid)}" ${selectedSet.has(a.uuid) ? 'checked' : ''} />
                    <span>${esc(a.alias)} <small style="color:var(--text-dim)">(${esc(a.providerName)})</small></span>
                  </label>
                `).join('') || '<span style="color:var(--text-dim)">暂无可用账号</span>'}
              </div>
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn" id="cancelModalBtn">取消</button>
            <button class="btn primary" id="saveGroupBtn">保存群聊</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'user') {
    const u = state.editingUser;
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head">
            <h3>${u ? '编辑用户' : '新增授权用户'}</h3>
            <button class="btn sm" id="closeModalBtn">✕</button>
          </div>
          <div class="form-grid">
            <div class="field">
              <label>用户名</label>
              <input id="usrName" value="${esc(u?.username || '')}" ${u ? 'disabled' : ''} placeholder="字母或数字" />
            </div>
            <div class="field">
              <label>密码${u ? '（留空不修改）' : '（至少 6 位）'}</label>
              <input id="usrPass" type="password" placeholder="请输入密码" />
            </div>
            <div class="field">
              <label>角色权限</label>
              <select id="usrRole">
                <option value="user" ${(u?.role || 'user') === 'user' ? 'selected' : ''}>授权人（仅使用权，不可管理账号）</option>
                <option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>管理员（完整账号与系统管理权）</option>
              </select>
            </div>
            <div class="field">
              <label>备注</label>
              <input id="usrNote" value="${esc(u?.note || '')}" placeholder="如：团队成员" />
            </div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
              <input type="checkbox" id="usrEnabled" ${u ? (u.enabled ? 'checked' : '') : 'checked'} />
              <span>启用该账号</span>
            </label>
          </div>
          <div class="modal-foot">
            <button class="btn" id="cancelModalBtn">取消</button>
            <button class="btn primary" id="saveUserBtn">保存用户</button>
          </div>
        </div>
      </div>
    `;
  }
  return '';
}

// ==================== EVENT BINDING ====================

function bindLoginEvents() {
  const form = document.getElementById('loginForm');
  form?.addEventListener('submit', async e => {
    e.preventDefault();
    const username = (document.getElementById('loginUser') as HTMLInputElement).value.trim();
    const password = (document.getElementById('loginPass') as HTMLInputElement).value;
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
      await bootstrap();
    } catch (err: any) {
      showToast(err.message || '登录失败');
    }
  });
}

function stopQrPoll() {
  if (state.qrTimer) {
    clearInterval(state.qrTimer);
    state.qrTimer = 0;
  }
}

function updateAccountModalVisibility() {
  const sel = document.getElementById('acctProvider') as HTMLSelectElement | null;
  if (!sel) return;
  const pid = sel.value;
  const cookieSec = document.getElementById('cookieSection');
  const openaiSec = document.getElementById('openaiSection');
  const qrSec = document.getElementById('xiaodouQrSection');
  const harkSec = document.getElementById('harkOauthSection');
  if (cookieSec) cookieSec.style.display = pid === 'openai_api' ? 'none' : 'flex';
  if (openaiSec) openaiSec.style.display = pid === 'openai_api' ? 'flex' : 'none';
  if (qrSec) qrSec.style.display = pid === 'xiaodou' ? 'block' : 'none';
  if (harkSec) harkSec.style.display = pid === 'hark' ? 'block' : 'none';
}

function bindWorkbenchEvents() {
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(btn => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab as NavTab;
      state.mobileShowList = false;
      render();
    };
  });

  document.getElementById('toggleThemeBtn')?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('diehao_theme', state.theme);
    document.documentElement.setAttribute('data-theme', state.theme);
    render();
  });

  document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.me = { authenticated: false };
    render();
  });

  document.getElementById('toggleListBtn')?.addEventListener('click', () => {
    if (window.innerWidth <= 768) {
      state.mobileShowList = !state.mobileShowList;
    } else {
      state.listCollapsed = !state.listCollapsed;
    }
    render();
  });

  const searchEl = document.getElementById('listSearchInput') as HTMLInputElement | null;
  searchEl?.addEventListener('input', () => {
    state.search = searchEl.value;
    render();
    const el = document.getElementById('listSearchInput') as HTMLInputElement | null;
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });

  document.querySelectorAll<HTMLElement>('[data-chat-key]').forEach(el => {
    el.onclick = async () => {
      state.activeChatKey = el.dataset.chatKey || '';
      state.mobileShowList = false;
      await loadChatHistory(state.activeChatKey);
      render();
      scrollChatBottom();
    };
  });

  const sendChatHandler = () => {
    const inp = document.getElementById('chatInput') as HTMLTextAreaElement | null;
    if (!inp) return;
    const val = inp.value;
    if (!val.trim()) return;
    inp.value = '';
    sendDirectChat(val);
  };
  document.getElementById('sendChatBtn')?.addEventListener('click', sendChatHandler);
  document.getElementById('chatInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatHandler();
    }
  });
  document.getElementById('clearChatBtn')?.addEventListener('click', async () => {
    if (!confirm('确认清空当前对话记录？')) return;
    await api(`/api/chat/history/${encodeURIComponent(state.activeChatKey)}`, { method: 'DELETE' });
    state.chatMessages = [];
    render();
  });

  // Groups
  document.querySelectorAll<HTMLElement>('[data-group-id]').forEach(el => {
    el.onclick = () => {
      state.activeGroupId = el.dataset.groupId || '';
      state.mobileShowList = false;
      render();
      scrollChatBottom();
    };
  });
  document.getElementById('newGroupBtn')?.addEventListener('click', () => {
    state.editingGroup = null;
    state.modal = 'group';
    render();
  });
  document.getElementById('editGroupBtn')?.addEventListener('click', () => {
    state.editingGroup = state.groups.find(g => g.id === state.activeGroupId) || null;
    state.modal = 'group';
    render();
  });
  document.getElementById('deleteGroupBtn')?.addEventListener('click', async () => {
    if (!confirm('确认删除该群聊？')) return;
    await api(`/api/groups/${encodeURIComponent(state.activeGroupId)}`, { method: 'DELETE' });
    state.activeGroupId = '';
    await refreshAllData();
    render();
  });
  document.getElementById('groupModeSelect')?.addEventListener('change', async e => {
    const g = state.groups.find(x => x.id === state.activeGroupId);
    if (!g) return;
    g.mode = (e.target as HTMLSelectElement).value;
    await api(`/api/groups/${encodeURIComponent(g.id)}`, {
      method: 'PUT',
      body: JSON.stringify({ name: g.name, mode: g.mode, sharedContext: g.sharedContext, members: g.members }),
    });
    render();
  });
  document.querySelectorAll<HTMLElement>('[data-insert-mention]').forEach(btn => {
    btn.onclick = () => {
      const inp = document.getElementById('groupInput') as HTMLTextAreaElement | null;
      if (inp) { inp.value += btn.dataset.insertMention || ''; inp.focus(); }
    };
  });
  const sendGroupHandler = () => {
    const inp = document.getElementById('groupInput') as HTMLTextAreaElement | null;
    if (!inp || !inp.value.trim()) return;
    const val = inp.value;
    inp.value = '';
    sendGroupChat(val);
  };
  document.getElementById('sendGroupBtn')?.addEventListener('click', sendGroupHandler);
  document.getElementById('groupInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendGroupHandler(); }
  });

  // Notes
  document.querySelectorAll<HTMLElement>('[data-note-id]').forEach(el => {
    el.onclick = () => { state.activeNoteId = el.dataset.noteId || ''; state.mobileShowList = false; render(); };
  });
  document.getElementById('newNoteBtn')?.addEventListener('click', async () => {
    const res = await api<{ note: WebNote }>('/api/notes', { method: 'POST', body: JSON.stringify({ title: '新笔记', content: '' }) });
    state.notes.unshift(res.note);
    state.activeNoteId = res.note.id;
    render();
  });
  document.getElementById('saveNoteBtn')?.addEventListener('click', async () => {
    const n = state.notes.find(x => x.id === state.activeNoteId);
    if (!n) return;
    const title = (document.getElementById('noteTitleInput') as HTMLInputElement).value;
    const content = (document.getElementById('noteBodyInput') as HTMLTextAreaElement).value;
    await api(`/api/notes/${encodeURIComponent(n.id)}`, { method: 'PUT', body: JSON.stringify({ title, content, pinned: n.pinned, tags: n.tags }) });
    n.title = title;
    n.content = content;
    showToast('笔记已保存');
    render();
  });
  document.getElementById('deleteNoteBtn')?.addEventListener('click', async () => {
    if (!confirm('确认删除该笔记？')) return;
    await api(`/api/notes/${encodeURIComponent(state.activeNoteId)}`, { method: 'DELETE' });
    state.activeNoteId = '';
    await refreshAllData();
    render();
  });

  // Admin accounts
  const openAddAcct = () => {
    stopQrPoll();
    state.editingAccount = null;
    state.qrImg = '';
    state.qrToken = '';
    state.harkAuthUrl = '';
    state.harkNonce = '';
    state.modal = 'account';
    render();
  };
  document.getElementById('quickAddAccountBtn')?.addEventListener('click', openAddAcct);
  document.getElementById('openAddAccountBtn')?.addEventListener('click', openAddAcct);
  document.getElementById('refreshAllBtn')?.addEventListener('click', async () => {
    showToast('正在批量刷新所有启用账号额度…');
    try {
      await api('/api/admin/accounts/refresh-all', { method: 'POST' });
      await refreshAllData();
      showToast('全部额度刷新完成');
      render();
    } catch (e: any) { showToast(e.message); }
  });
  document.querySelectorAll<HTMLElement>('[data-refresh-acct]').forEach(btn => {
    btn.onclick = async () => {
      showToast('正在校验登录态与额度…');
      try {
        await api(`/api/admin/accounts/${encodeURIComponent(btn.dataset.refreshAcct!)}/refresh`, { method: 'POST' });
        await refreshAllData();
        showToast('刷新完成');
        render();
      } catch (e: any) { showToast(e.message); }
    };
  });
  document.querySelectorAll<HTMLElement>('[data-sync-cue]').forEach(btn => {
    btn.onclick = async () => {
      try {
        const res = await api(`/api/admin/accounts/${encodeURIComponent(btn.dataset.syncCue!)}/sync-cue-agents`, { method: 'POST' });
        await refreshAllData();
        showToast(`已同步 ${(res.agents || []).length} 个官方 Agent`);
        render();
      } catch (e: any) { showToast(e.message); }
    };
  });
  document.querySelectorAll<HTMLElement>('[data-edit-acct]').forEach(btn => {
    btn.onclick = () => {
      stopQrPoll();
      state.editingAccount = state.adminAccounts.find(x => x.uuid === btn.dataset.editAcct) || null;
      state.qrImg = '';
      state.harkAuthUrl = '';
      state.modal = 'account';
      render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-toggle-acct]').forEach(btn => {
    btn.onclick = async () => {
      const a = state.adminAccounts.find(x => x.uuid === btn.dataset.toggleAcct);
      if (!a) return;
      await api(`/api/admin/accounts/${encodeURIComponent(a.uuid)}`, { method: 'PUT', body: JSON.stringify({ enabled: !a.enabled }) });
      await refreshAllData();
      render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-del-acct]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('确认删除该账号？')) return;
      await api(`/api/admin/accounts/${encodeURIComponent(btn.dataset.delAcct!)}`, { method: 'DELETE' });
      await refreshAllData();
      render();
    };
  });

  // Admin settings & users
  document.getElementById('saveSettingsBtn')?.addEventListener('click', async () => {
    const payload: WebSettings = {
      siteTitle: (document.getElementById('setSiteTitle') as HTMLInputElement).value.trim() || '叠号 Web',
      defaultProxyUrl: (document.getElementById('setDefaultProxy') as HTMLInputElement).value.trim() || undefined,
      autoApproveSafeTools: (document.getElementById('setAutoApprove') as HTMLInputElement).checked,
      allowUserGroups: (document.getElementById('setAllowUserGroups') as HTMLInputElement).checked,
    };
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
    state.settings = payload;
    document.title = payload.siteTitle;
    showToast('全局设置已保存');
  });
  document.getElementById('openAddUserBtn')?.addEventListener('click', () => {
    state.editingUser = null;
    state.modal = 'user';
    render();
  });
  document.querySelectorAll<HTMLElement>('[data-edit-user]').forEach(btn => {
    btn.onclick = () => {
      state.editingUser = state.users.find(u => u.username === btn.dataset.editUser) || null;
      state.modal = 'user';
      render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-del-user]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm(`确认删除用户 ${btn.dataset.delUser}？`)) return;
      await api(`/api/admin/users/${encodeURIComponent(btn.dataset.delUser!)}`, { method: 'DELETE' });
      await refreshAllData();
      render();
    };
  });

  // Modal close & submit
  const closeModal = () => { stopQrPoll(); state.modal = null; render(); };
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);

  if (state.modal === 'account') {
    updateAccountModalVisibility();
    document.getElementById('acctProvider')?.addEventListener('change', updateAccountModalVisibility);

    document.getElementById('startXiaodouQrBtn')?.addEventListener('click', async () => {
      stopQrPoll();
      try {
        const proxyUrl = (document.getElementById('acctProxy') as HTMLInputElement)?.value.trim() || undefined;
        const res = await api('/api/admin/xiaodou/qr/start', { method: 'POST', body: JSON.stringify({ proxyUrl }) });
        state.qrToken = res.token;
        state.qrImg = res.qrPngBase64?.startsWith('data:') ? res.qrPngBase64 : `data:image/png;base64,${res.qrPngBase64}`;
        state.qrStatus = '请使用豆包 / 抖音 App 扫码登录…';
        render();
        state.qrTimer = window.setInterval(async () => {
          try {
            const p = await api('/api/admin/xiaodou/qr/poll', { method: 'POST', body: JSON.stringify({ token: state.qrToken, proxyUrl }) });
            if (p.status === 'scanned') {
              state.qrStatus = '已扫码，请在手机上点击确认…';
              render();
            } else if (p.status === 'confirmed') {
              stopQrPoll();
              state.qrStatus = `✅ 登录成功 (${p.displayName || '小豆'})，已自动填入 Cookie！`;
              render();
              const ck = document.getElementById('acctCookie') as HTMLTextAreaElement | null;
              if (ck) ck.value = p.cookieHeader || '';
              const al = document.getElementById('acctAlias') as HTMLInputElement | null;
              if (al && !al.value && p.displayName) al.value = p.displayName;
            } else if (p.status === 'expired' || p.status === 'failed') {
              stopQrPoll();
              state.qrStatus = `❌ ${p.error || '二维码已过期'}`;
              render();
            }
          } catch {}
        }, 2200);
      } catch (e: any) { showToast(e.message); }
    });

    document.getElementById('startHarkOauthBtn')?.addEventListener('click', async () => {
      try {
        const proxyUrl = (document.getElementById('acctProxy') as HTMLInputElement)?.value.trim() || undefined;
        const res = await api('/api/admin/hark/oauth/start', { method: 'POST', body: JSON.stringify({ proxyUrl }) });
        state.harkNonce = res.nonce;
        state.harkAuthUrl = res.authUrl;
        render();
      } catch (e: any) { showToast(e.message); }
    });

    document.getElementById('redeemHarkBtn')?.addEventListener('click', async () => {
      const callbackUrl = (document.getElementById('harkCallbackInput') as HTMLInputElement)?.value.trim();
      if (!callbackUrl) return showToast('请粘贴回调链接');
      try {
        const proxyUrl = (document.getElementById('acctProxy') as HTMLInputElement)?.value.trim() || undefined;
        const res = await api('/api/admin/hark/oauth/redeem', {
          method: 'POST',
          body: JSON.stringify({ nonce: state.harkNonce, callbackUrl, proxyUrl }),
        });
        const ck = document.getElementById('acctCookie') as HTMLTextAreaElement | null;
        if (ck) ck.value = res.cookieHeader || '';
        showToast('Hark Cookie 换取成功，点击保存即可');
      } catch (e: any) { showToast(e.message); }
    });

    document.getElementById('saveAccountBtn')?.addEventListener('click', async () => {
      const providerId = (document.getElementById('acctProvider') as HTMLSelectElement).value;
      const alias = (document.getElementById('acctAlias') as HTMLInputElement).value.trim();
      const cookieHeader = (document.getElementById('acctCookie') as HTMLTextAreaElement)?.value.trim() || '';
      const baseUrl = (document.getElementById('acctBaseUrl') as HTMLInputElement)?.value.trim() || '';
      const apiKey = (document.getElementById('acctApiKey') as HTMLInputElement)?.value.trim() || '';
      const model = (document.getElementById('acctModel') as HTMLInputElement)?.value.trim() || '';
      const systemPrompt = (document.getElementById('acctSysPrompt') as HTMLTextAreaElement)?.value || '';
      const proxyUrl = (document.getElementById('acctProxy') as HTMLInputElement)?.value.trim() || '';
      try {
        if (state.editingAccount) {
          await api(`/api/admin/accounts/${encodeURIComponent(state.editingAccount.uuid)}`, {
            method: 'PUT',
            body: JSON.stringify({ alias, cookieHeader, baseUrl, apiKey, model, systemPrompt, proxyUrl }),
          });
        } else {
          await api('/api/admin/accounts', {
            method: 'POST',
            body: JSON.stringify({ providerId, alias, cookieHeader, baseUrl, apiKey, model, systemPrompt, proxyUrl }),
          });
        }
        stopQrPoll();
        state.modal = null;
        await refreshAllData();
        showToast('账号已保存');
        render();
      } catch (e: any) { showToast(e.message); }
    });
  }

  if (state.modal === 'group') {
    document.getElementById('saveGroupBtn')?.addEventListener('click', async () => {
      const name = (document.getElementById('grpName') as HTMLInputElement).value.trim();
      const mode = (document.getElementById('grpMode') as HTMLSelectElement).value;
      const sharedContext = (document.getElementById('grpContext') as HTMLTextAreaElement).value;
      const members: WebGroupMember[] = Array.from(document.querySelectorAll<HTMLInputElement>('.grp-member-chk:checked'))
        .map(chk => ({ accountUuid: chk.value, rolePrompt: '' }));
      if (!name) return showToast('请填写群聊名称');
      if (members.length === 0) return showToast('请至少选择一个 AI 成员');
      try {
        if (state.editingGroup) {
          await api(`/api/groups/${encodeURIComponent(state.editingGroup.id)}`, {
            method: 'PUT',
            body: JSON.stringify({ name, mode, sharedContext, members }),
          });
        } else {
          const res = await api<{ group: WebGroup }>('/api/groups', {
            method: 'POST',
            body: JSON.stringify({ name, mode, sharedContext, members }),
          });
          state.activeGroupId = res.group.id;
        }
        state.modal = null;
        await refreshAllData();
        render();
      } catch (e: any) { showToast(e.message); }
    });
  }

  if (state.modal === 'user') {
    document.getElementById('saveUserBtn')?.addEventListener('click', async () => {
      const username = (document.getElementById('usrName') as HTMLInputElement).value.trim();
      const password = (document.getElementById('usrPass') as HTMLInputElement).value;
      const role = (document.getElementById('usrRole') as HTMLSelectElement).value;
      const note = (document.getElementById('usrNote') as HTMLInputElement).value.trim();
      const enabled = (document.getElementById('usrEnabled') as HTMLInputElement).checked;
      try {
        await api('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({ username, password: password || undefined, role, note, enabled }),
        });
        state.modal = null;
        await refreshAllData();
        showToast('用户已保存');
        render();
      } catch (e: any) { showToast(e.message); }
    });
  }
}

bootstrap();
