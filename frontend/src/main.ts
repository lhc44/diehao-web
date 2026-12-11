import './styles.css';

interface MeInfo {
  authenticated: boolean;
  username?: string;
  role?: 'admin' | 'user';
  authMode?: string;
  siteTitle?: string;
  allowUserGroups?: boolean;
  allowAiNotes?: boolean;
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
  hasDotOauth?: boolean;
  hasApiKey: boolean;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  proxyUrl?: string;
  timezone?: string;
  email?: string;
  quotaDetail?: {
    planLabel?: string;
    planValue?: string;
    planSubtext?: string;
    extraLabel?: string;
    extraValue?: string;
  };
  lastError?: string;
  lastCheckedMs: number;
}

interface UploadAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
  size: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  senderName?: string;
  providerId?: string;
  accountUuid?: string;
  media?: { kind: string; url: string; name?: string; mimeType?: string }[];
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
  maxRelayHops?: number;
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

interface GroupPromptTemplates {
  parallelHint: string;
  reviewHint: string;
  a2aHint: string;
  commanderPlanHint: string;
  commanderSynthHint: string;
}

interface WebSettings {
  siteTitle: string;
  defaultProxyUrl?: string;
  autoApproveSafeTools: boolean;
  allowUserGroups: boolean;
  quotaRefreshIntervalMins: number;
  allowAiNotes: boolean;
  botWebhookEnabled: boolean;
  botWebhookSecret: string;
  botDefaultProvider: string;
  botWhitelist: string[];
  groupPrompts?: GroupPromptTemplates;
}

interface StandaloneUser {
  username: string;
  role: 'admin' | 'user';
  note: string;
  enabled: boolean;
}

interface NotifyPrefs {
  soundEnabled: boolean;
  soundPack: 'glass' | 'bubble' | 'marimba' | 'piano';
  volume: number;
  browserNotify: boolean;
}

type NavTab = 'chat' | 'groups' | 'notes' | 'accounts' | 'settings';

/* Crisp SF-Symbols-inspired SVG icon kit (zero emojis) */
const IC = {
  menu: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="7" x2="21" y2="7"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="17" x2="21" y2="17"/></svg>`,
  chat: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  group: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  note: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  pool: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  settings: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  sun: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  moon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  bell: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
  logout: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  plus: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  refresh: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`,
  upload: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  download: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  clip: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
  file: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
  bolt: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  send: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
  search: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  sliders: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/></svg>`,
  trash: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  edit: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  bookmark: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`,
  close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  volume: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`,
  link: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  qr: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v7h-3M14 20h3"/></svg>`,
  layers: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>`,
  activity: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
  gauge: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"><path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>`,
  shield: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  sparkles: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>`,
  up: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>`,
  down: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  wifi: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>`,
  stop: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5"/></svg>`,
  compress: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`,
  webhook: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`,
};

function providerVisual(pid: string): { color: string; abbr: string } {
  switch (pid) {
    case 'dot': return { color: 'linear-gradient(135deg,#10b981,#059669)', abbr: 'DT' };
    case 'muse': return { color: 'linear-gradient(135deg,#3b82f6,#6366f1)', abbr: 'MS' };
    case 'xiaodou': return { color: 'linear-gradient(135deg,#06b6d4,#0284c7)', abbr: 'XD' };
    case 'hark': return { color: 'linear-gradient(135deg,#8b5cf6,#ec4899)', abbr: 'HK' };
    case 'cue': return { color: 'linear-gradient(135deg,#f59e0b,#ea580c)', abbr: 'CU' };
    default: return { color: 'linear-gradient(135deg,#475569,#1e293b)', abbr: 'API' };
  }
}

function loadNotifyPrefs(): NotifyPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem('diehao_notify') || '{}');
    return {
      soundEnabled: raw.soundEnabled !== false,
      soundPack: raw.soundPack || 'glass',
      volume: typeof raw.volume === 'number' ? raw.volume : 0.75,
      browserNotify: !!raw.browserNotify,
    };
  } catch {
    return { soundEnabled: true, soundPack: 'glass', volume: 0.75, browserNotify: false };
  }
}

const state = {
  me: null as MeInfo | null,
  tab: 'chat' as NavTab,
  theme: (localStorage.getItem('diehao_theme') === 'tahoe' || localStorage.getItem('diehao_theme') === 'light' ? 'tahoe' : 'aurora') as 'aurora' | 'tahoe',
  notify: loadNotifyPrefs(),
  listCollapsed: false,
  mobileShowList: false,
  search: '',
  providers: [] as ProviderInfo[],
  accounts: [] as PublicAccount[],
  adminAccounts: [] as AdminAccount[],
  groups: [] as WebGroup[],
  notes: [] as WebNote[],
  settings: null as WebSettings | null,
  defaultGroupPrompts: null as GroupPromptTemplates | null,
  compressingKey: '' as string,
  users: [] as StandaloneUser[],
  activeChatKey: '' as string,
  chatCache: {} as Record<string, ChatMessage[]>,
  chatPreviews: {} as Record<string, { text: string; atMs: number }>,
  unreadCounts: {} as Record<string, number>,
  streamingKeys: new Set<string>(),
  abortControllers: new Map<string, AbortController>(),
  nextClearContext: {} as Record<string, boolean>,
  pendingApprovals: {} as Record<string, { accountUuid: string; historyKey: string; approval: any }>,
  searchHits: [] as { targetType: string; targetId: string; targetName: string; role: string; snippet: string; createdAtMs: number }[],
  searchTimer: 0 as number,
  proxyResults: {} as Record<string, { ok: boolean; latencyMs: number; proxyUsed: string; error?: string }>,
  checkingProxies: false,
  pendingAttachments: [] as UploadAttachment[],
  activeGroupId: '' as string,
  activeNoteId: '' as string,
  modal: null as null | 'account' | 'group' | 'user' | 'maam' | 'pdf' | 'notify' | 'notePicker',
  editingAccount: null as AdminAccount | null,
  editingGroup: null as WebGroup | null,
  editingUser: null as StandaloneUser | null,
  pdfPreviewUrl: '',
  pdfPreviewTitle: '',
  qrToken: '',
  qrImg: '',
  qrStatus: '',
  qrTimer: 0 as number,
  harkNonce: '',
  harkAuthUrl: '',
  dotOauthState: '',
  dotOauthUrl: '',
  pendingDotOauth: null as any,
  // Preserve account modal drafts across re-renders (fixes QR/OAuth resetting provider to 'dot'!)
  draftProviderId: 'dot',
  draftAlias: '',
  draftProxy: '',
  draftCookie: '',
  draftMobile: '',
  smsError: '',
};

document.documentElement.setAttribute('data-theme', state.theme);

function playNotifySound(pack = state.notify.soundPack, vol = state.notify.volume) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const patterns: Record<string, { freqs: number[]; type: OscillatorType; dur: number; step: number }> = {
      glass: { freqs: [1046.5, 1318.5, 1568], type: 'sine', dur: 0.22, step: 0.08 },
      bubble: { freqs: [523.25, 783.99], type: 'triangle', dur: 0.16, step: 0.09 },
      marimba: { freqs: [440, 554.37, 659.25], type: 'sine', dur: 0.18, step: 0.07 },
      piano: { freqs: [587.33, 739.99, 880], type: 'triangle', dur: 0.3, step: 0.11 },
    };
    const p = patterns[pack] || patterns.glass;
    p.freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(f, now + idx * p.step);
      gain.gain.setValueAtTime(0.001, now + idx * p.step);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.02, vol * 0.28), now + idx * p.step + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * p.step + p.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * p.step);
      osc.stop(now + idx * p.step + p.dur + 0.02);
    });
  } catch {}
}

function triggerReplyNotification(title: string, body: string) {
  if (state.notify.soundEnabled) playNotifySound();
  if (state.notify.browserNotify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body: body.slice(0, 120) }); } catch {}
  }
}

function esc(s: string): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderMarkdown(raw: string): string {
  let text = esc(raw || '');
  text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_m, _lang, code) => `<pre><code>${code}</code></pre>`);
  text = text.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--accent)">$1</a>');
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
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

async function compressImageIfNeeded(f: File): Promise<{ b64: string; mimeType: string; size: number; name: string }> {
  const readRaw = () => new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result || ''); const idx = s.indexOf(','); resolve(idx >= 0 ? s.slice(idx + 1) : s); };
    r.onerror = () => reject(new Error('读取文件失败'));
    r.readAsDataURL(f);
  });
  if (!f.type.startsWith('image/') || f.type === 'image/gif' || f.type === 'image/svg+xml' || f.size <= 900 * 1024) {
    return { b64: await readRaw(), mimeType: f.type || 'application/octet-stream', size: f.size, name: f.name || 'attachment' };
  }
  try {
    const objUrl = URL.createObjectURL(f);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('图片解码失败'));
      i.src = objUrl;
    });
    URL.revokeObjectURL(objUrl);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { b64: await readRaw(), mimeType: f.type, size: f.size, name: f.name || 'image' };
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const idx = dataUrl.indexOf(',');
    const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
    const approxSize = Math.round(b64.length * 0.75);
    if (approxSize < f.size) {
      const newName = (f.name || 'image').replace(/\.[^.]+$/, '') + '.jpg';
      return { b64, mimeType: 'image/jpeg', size: approxSize, name: newName };
    }
  } catch {}
  return { b64: await readRaw(), mimeType: f.type || 'image/jpeg', size: f.size, name: f.name || 'image' };
}

async function readFilesAsAttachments(files: FileList | File[]) {
  const arr = Array.from(files);
  for (const f of arr) {
    if (state.pendingAttachments.length >= 3) { showToast('单次最多附加 3 个文件'); break; }
    if (f.size > 50 * 1024 * 1024) { showToast(`文件 ${f.name} 超过 50MB 上限`); continue; }
    const item = await compressImageIfNeeded(f);
    state.pendingAttachments.push({
      name: item.name,
      mimeType: item.mimeType,
      dataBase64: item.b64,
      size: item.size,
    });
  }
  render();
}

async function bootstrap() {
  try { state.me = await api<MeInfo>('/api/me'); } catch { state.me = { authenticated: false }; }
  if (state.me?.siteTitle) document.title = state.me.siteTitle;
  if (state.me?.authenticated) await refreshAllData();
  render();
}

function formatShortTime(ms?: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (d.toDateString() === now.toDateString()) return `${hh}:${mm}`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === yest.toDateString()) return `昨天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

function formatBubbleTime(ms?: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function shouldShowTimeDivider(prevMs: number, currMs?: number): boolean {
  if (!currMs) return false;
  if (!prevMs) return true;
  return currMs - prevMs >= 5 * 60 * 1000;
}

function getActiveChatMessages(): ChatMessage[] {
  if (!state.activeChatKey) return [];
  return state.chatCache[state.activeChatKey] || [];
}

async function refreshAllData() {
  const ch = await api<{ providers: ProviderInfo[]; accounts: PublicAccount[]; previews?: Record<string, { text: string; atMs: number }> }>('/api/chat/channels');
  state.providers = ch.providers || [];
  state.accounts = ch.accounts || [];
  if (ch.previews) state.chatPreviews = { ...state.chatPreviews, ...ch.previews };
  const g = await api<{ groups: WebGroup[] }>('/api/groups');
  state.groups = g.groups || [];
  const n = await api<{ notes: WebNote[] }>('/api/notes');
  state.notes = n.notes || [];

  if (state.me?.role === 'admin') {
    const [aa, st, us] = await Promise.all([
      api<{ accounts: AdminAccount[] }>('/api/admin/accounts'),
      api<{ settings: WebSettings; defaultGroupPrompts?: GroupPromptTemplates }>('/api/admin/settings'),
      api<{ users: StandaloneUser[] }>('/api/admin/users'),
    ]);
    state.adminAccounts = aa.accounts || [];
    state.settings = st.settings;
    if (st.defaultGroupPrompts) state.defaultGroupPrompts = st.defaultGroupPrompts;
    state.users = us.users || [];
  }

  if (!state.activeChatKey && state.accounts.length > 0) {
    state.activeChatKey = state.accounts[0].uuid;
    await loadChatHistory(state.activeChatKey);
  }
  if (!state.activeGroupId && state.groups.length > 0) state.activeGroupId = state.groups[0].id;
  if (!state.activeNoteId && state.notes.length > 0) state.activeNoteId = state.notes[0].id;
}

async function loadChatHistory(key: string) {
  if (!key) return;
  if (state.streamingKeys.has(key) && state.chatCache[key]) return;
  try {
    const res = await api<{ messages: ChatMessage[] }>(`/api/chat/history/${encodeURIComponent(key)}`);
    state.chatCache[key] = res.messages || [];
    const last = state.chatCache[key][state.chatCache[key].length - 1];
    if (last) state.chatPreviews[key] = { text: last.content.replace(/\n/g, ' ').slice(0, 48), atMs: last.createdAtMs };
  } catch { if (!state.chatCache[key]) state.chatCache[key] = []; }
}

function toggleGlassTheme() {
  state.theme = state.theme === 'aurora' ? 'tahoe' : 'aurora';
  localStorage.setItem('diehao_theme', state.theme);
  document.documentElement.setAttribute('data-theme', state.theme);
  render();
  showToast(state.theme === 'aurora' ? '已切换：极光液态玻璃' : '已切换：Tahoe 日间玻璃');
}

// ==================== SSE STREAMING ====================

async function sendDirectChat(prompt: string, explicitClear = false) {
  const key = state.activeChatKey;
  if (!key) return showToast('请先在左侧选择一个 AI 渠道或账号');
  if (state.streamingKeys.has(key) || (!prompt.trim() && state.pendingAttachments.length === 0)) return;

  const clearContext = explicitClear || !!state.nextClearContext[key];
  delete state.nextClearContext[key];
  delete state.pendingApprovals[key];

  const atts = [...state.pendingAttachments];
  state.pendingAttachments = [];
  state.streamingKeys.add(key);
  const isAuto = key.startsWith('auto:');
  const body: any = {
    prompt: prompt.trim() || '请分析我上传的附件',
    clearContext,
    historyKey: key,
    attachments: atts,
  };
  if (isAuto) body.providerId = key.slice(5);
  else body.accountUuid = key;

  if (!state.chatCache[key]) state.chatCache[key] = [];
  const msgs = state.chatCache[key];
  const now = Date.now();
  msgs.push({
    id: 'tmp-u-' + now,
    role: 'user',
    content: body.prompt,
    senderName: state.me?.username,
    media: atts.map(a => ({
      kind: a.mimeType.startsWith('image/') ? 'image' : (a.mimeType === 'application/pdf' || a.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'file'),
      url: `data:${a.mimeType};base64,${a.dataBase64}`,
      name: a.name,
      mimeType: a.mimeType,
    })),
    createdAtMs: now,
  });
  state.chatPreviews[key] = { text: body.prompt.replace(/\n/g, ' ').slice(0, 48), atMs: now };

  const aiPlaceholder: ChatMessage = {
    id: 'tmp-a-' + (now + 1),
    role: 'assistant',
    content: '正在连接原生协议通道…',
    senderName: isAuto ? `智能切号 (${key.slice(5)})` : (state.accounts.find(a => a.uuid === key)?.alias || 'AI'),
    createdAtMs: now + 1,
  };
  msgs.push(aiPlaceholder);
  render();
  scrollChatBottom();

  await consumeDirectSse('/api/chat/send', body, key, aiPlaceholder);
}

async function submitChatApproval(key: string, decision: string) {
  const pending = state.pendingApprovals[key];
  if (!pending || state.streamingKeys.has(key)) return;
  delete state.pendingApprovals[key];
  state.streamingKeys.add(key);
  if (!state.chatCache[key]) state.chatCache[key] = [];
  const aiPlaceholder: ChatMessage = {
    id: 'tmp-ap-' + Date.now(),
    role: 'assistant',
    content: '已提交审批决定，等待 AI 继续执行…',
    senderName: state.accounts.find(a => a.uuid === pending.accountUuid)?.alias || 'AI',
    createdAtMs: Date.now(),
  };
  state.chatCache[key].push(aiPlaceholder);
  render();
  scrollChatBottom();
  await consumeDirectSse('/api/chat/approval', {
    accountUuid: pending.accountUuid,
    historyKey: pending.historyKey,
    approval: pending.approval,
    decision,
  }, key, aiPlaceholder);
}

async function consumeDirectSse(url: string, body: any, key: string, aiPlaceholder: ChatMessage) {
  const ac = new AbortController();
  state.abortControllers.set(key, ac);
  try {
    const res = await fetch(url, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      aiPlaceholder.content = `请求失败：${err.error || '发送失败'}`;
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
        if (line.startsWith('event:')) curEvent = line.slice(6).trim();
        else if (line.startsWith('data:')) {
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;
          try {
            const payload = JSON.parse(dataStr);
            if (curEvent === 'meta') aiPlaceholder.senderName = `${payload.alias} · ${payload.providerName}`;
            else if (curEvent === 'delta') {
              aiPlaceholder.content = payload.text || '';
              if (state.tab === 'chat' && state.activeChatKey === key) updateBubbleById(aiPlaceholder.id, aiPlaceholder.content);
            } else if (curEvent === 'note_saved') {
              showToast(`AI 已自动追加笔记：${(payload.titles || []).join('、')}`);
              api<{ notes: WebNote[] }>('/api/notes').then(r => { state.notes = r.notes || []; }).catch(() => {});
            } else if (curEvent === 'approval') {
              aiPlaceholder.content = payload.partialText || 'AI 请求执行高危操作，请在下方确认：';
              state.pendingApprovals[key] = {
                accountUuid: payload.accountUuid,
                historyKey: payload.historyKey || key,
                approval: payload.approval,
              };
              if (state.tab !== 'chat' || state.activeChatKey !== key) {
                state.unreadCounts[key] = (state.unreadCounts[key] || 0) + 1;
              }
              triggerReplyNotification(aiPlaceholder.senderName || '审批确认', payload.approval?.summary || '需要确认高危操作');
              render();
              if (state.tab === 'chat' && state.activeChatKey === key) scrollChatBottom();
            } else if (curEvent === 'done') {
              aiPlaceholder.content = payload.content || aiPlaceholder.content;
              aiPlaceholder.media = payload.media || [];
              aiPlaceholder.createdAtMs = payload.createdAtMs || Date.now();
              state.chatPreviews[key] = { text: aiPlaceholder.content.replace(/\n/g, ' ').slice(0, 48), atMs: aiPlaceholder.createdAtMs };
              if (state.tab !== 'chat' || state.activeChatKey !== key) {
                state.unreadCounts[key] = (state.unreadCounts[key] || 0) + 1;
              }
              triggerReplyNotification(aiPlaceholder.senderName || 'AI 回复', aiPlaceholder.content);
              render();
              if (state.tab === 'chat' && state.activeChatKey === key) scrollChatBottom();
            } else if (curEvent === 'error') {
              aiPlaceholder.content = `请求异常：${payload.error || '未知错误'}`;
              render();
            }
          } catch {}
        }
      }
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      if (aiPlaceholder.content === '正在连接原生协议通道…' || aiPlaceholder.content === '已提交审批决定，等待 AI 继续执行…') {
        aiPlaceholder.content = '已手动停止生成';
      }
      showToast('已停止当前回复');
    } else {
      aiPlaceholder.content = `网络错误：${e?.message || e}`;
    }
  } finally {
    state.abortControllers.delete(key);
    state.streamingKeys.delete(key);
    render();
    if (state.tab === 'chat' && state.activeChatKey === key) scrollChatBottom();
  }
}

async function sendGroupChat(prompt: string) {
  const g = state.groups.find(x => x.id === state.activeGroupId);
  if (!g) return;
  const gKey = `group:${g.id}`;
  if (state.streamingKeys.has(gKey) || (!prompt.trim() && state.pendingAttachments.length === 0)) return;
  const atts = [...state.pendingAttachments];
  state.pendingAttachments = [];
  state.streamingKeys.add(gKey);
  const finalPrompt = prompt.trim() || '请协作分析附件';

  g.messages.push({
    id: 'tmp-gu-' + Date.now(),
    role: 'user',
    content: finalPrompt,
    senderName: state.me?.username,
    media: atts.map(a => ({
      kind: a.mimeType.startsWith('image/') ? 'image' : (a.mimeType === 'application/pdf' || a.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'file'),
      url: `data:${a.mimeType};base64,${a.dataBase64}`,
      name: a.name,
      mimeType: a.mimeType,
    })),
    createdAtMs: Date.now(),
  });
  const liveMap = new Map<string, ChatMessage>();
  render();
  scrollChatBottom();

  const ac = new AbortController();
  state.abortControllers.set(gKey, ac);
  try {
    const res = await fetch(`/api/groups/${encodeURIComponent(g.id)}/send`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: finalPrompt, mode: g.mode, attachments: atts }),
      signal: ac.signal,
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
        if (line.startsWith('event:')) curEvent = line.slice(6).trim();
        else if (line.startsWith('data:')) {
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;
          try {
            const p = JSON.parse(dataStr);
            if (curEvent === 'member_start') {
              const m: ChatMessage = {
                id: 'tmp-gm-' + p.accountUuid + '-' + Date.now(),
                role: 'assistant', content: '思考中…',
                senderName: p.alias, providerId: p.providerId, accountUuid: p.accountUuid,
                createdAtMs: Date.now(),
              };
              liveMap.set(p.accountUuid, m);
              g.messages.push(m);
              if (state.tab === 'groups' && state.activeGroupId === g.id) { render(); scrollChatBottom(); }
            } else if (curEvent === 'member_delta') {
              const m = liveMap.get(p.accountUuid);
              if (m) {
                m.content = p.text || '';
                if (state.tab === 'groups' && state.activeGroupId === g.id) updateBubbleById(m.id, m.content);
              }
            } else if (curEvent === 'member_done') {
              const m = liveMap.get(p.accountUuid);
              if (m) { m.content = p.content || m.content; m.media = p.media || []; }
              if (state.tab === 'groups' && state.activeGroupId === g.id) { render(); scrollChatBottom(); }
            } else if (curEvent === 'member_error') {
              const m = liveMap.get(p.accountUuid);
              if (m) m.content = `异常：${p.error}`;
              render();
            } else if (curEvent === 'group_done') {
              if (state.tab !== 'groups' || state.activeGroupId !== g.id) {
                state.unreadCounts[gKey] = (state.unreadCounts[gKey] || 0) + 1;
              }
              triggerReplyNotification(g.name, '多 AI 群聊本轮协作已完成');
            }
          } catch {}
        }
      }
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      liveMap.forEach(m => { if (m.content === '思考中…') m.content = '已手动停止'; });
      showToast('已停止群聊本轮协作');
    } else {
      showToast(`群聊异常：${e?.message || e}`);
    }
  } finally {
    state.abortControllers.delete(gKey);
    state.streamingKeys.delete(gKey);
    render();
    if (state.tab === 'groups' && state.activeGroupId === g.id) scrollChatBottom();
  }
}

function updateBubbleById(id: string, content: string) {
  const el = document.getElementById('bubble_' + id);
  if (el) { el.innerHTML = renderMarkdown(content); scrollChatBottom(); }
}

function scrollChatBottom() {
  const box = document.getElementById('chatScrollBox');
  if (box) box.scrollTop = box.scrollHeight;
}

// ==================== RENDERING ====================

function render() {
  const app = document.getElementById('app')!;
  if (!state.me?.authenticated) {
    app.innerHTML = `<div class="ambient-bg"></div>${renderLogin()}`;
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
  const themeIcon = state.theme === 'aurora' ? IC.sun : IC.moon;

  app.innerHTML = `
    <div class="ambient-bg"></div>
    <div class="app-frame">
      <div class="${wbCls}">
        ${renderNavRail(isAdmin, themeIcon)}
        ${wideView ? '' : renderListPanel(isAdmin)}
        <main class="main-panel">
          ${state.tab === 'chat' ? renderChatMain(themeIcon) : ''}
          ${state.tab === 'groups' ? renderGroupMain(themeIcon) : ''}
          ${state.tab === 'notes' ? renderNotesMain(themeIcon) : ''}
          ${state.tab === 'accounts' && isAdmin ? renderAdminAccountsMain(themeIcon) : ''}
          ${state.tab === 'settings' && isAdmin ? renderAdminSettingsMain(themeIcon) : ''}
        </main>
      </div>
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
          <div class="field"><label>用户名</label><input id="loginUser" placeholder="请输入用户名" autocomplete="username" required /></div>
          <div class="field"><label>密码</label><input id="loginPass" type="password" placeholder="请输入密码" autocomplete="current-password" required /></div>
          <button class="btn primary" type="submit" style="width:100%;margin-top:6px;padding:10px">登录工作台</button>
        </form>
      </div>
    </div>
  `;
}

function renderNavRail(isAdmin: boolean, themeIcon: string): string {
  return `
    <aside class="nav-rail">
      <div class="rail-brand" title="叠号 Web v0.3">叠</div>
      <button class="rail-btn ${state.tab === 'chat' ? 'active' : ''}" data-tab="chat">${IC.chat}<span>单聊</span></button>
      <button class="rail-btn ${state.tab === 'groups' ? 'active' : ''}" data-tab="groups">${IC.group}<span>群聊</span></button>
      <button class="rail-btn ${state.tab === 'notes' ? 'active' : ''}" data-tab="notes">${IC.note}<span>笔记</span></button>
      ${isAdmin ? `
        <button class="rail-btn ${state.tab === 'accounts' ? 'active' : ''}" data-tab="accounts">${IC.pool}<span>账号池</span></button>
        <button class="rail-btn ${state.tab === 'settings' ? 'active' : ''}" data-tab="settings">${IC.settings}<span>设置</span></button>
      ` : ''}
      <div class="rail-spacer"></div>
      <span class="role-pill ${isAdmin ? 'admin' : 'user'}" title="${esc(state.me?.username || '')}">${isAdmin ? '管理员' : '授权人'}</span>
      <button class="rail-btn desktop-only" id="openNotifyBtn" title="消息提醒与提示音">${IC.bell}<span>提醒</span></button>
      <button class="rail-btn desktop-only" id="toggleThemeBtn" title="切换极光 / Tahoe 液态玻璃">${themeIcon}<span>主题</span></button>
      ${state.me?.authMode === 'standalone' ? `<button class="rail-btn desktop-only" id="logoutBtn" title="退出登录">${IC.logout}<span>退出</span></button>` : ''}
    </aside>
  `;
}

function renderListPanel(isAdmin: boolean): string {
  if (state.tab === 'chat') {
    const q = state.search.trim().toLowerCase();
    const groupsHtml = state.providers.map(p => {
      const list = state.accounts.filter(a => a.providerId === p.id && (!q || a.alias.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)));
      if (list.length === 0) return '';
      const autoKey = `auto:${p.id}`;
      const pVis = providerVisual(p.id);
      return `
        <div class="provider-section">
          <div class="group-label">
            <span class="group-label-left"><span class="prov-mini-dot" style="background:${pVis.color}"></span>${esc(p.name)}</span>
            <span class="group-count-pill">${list.length} 号</span>
          </div>
          ${list.length > 1 ? `
            <div class="list-item ${state.activeChatKey === autoKey ? 'active' : ''}" data-chat-key="${esc(autoKey)}">
              <div class="item-top">
                <div class="item-name-wrap"><span class="status-dot online"></span><span class="item-name">智能选号（最高额度）</span></div>
                <span class="item-badge">${IC.bolt}自动</span>
              </div>
            </div>
          ` : ''}
          ${list.map(a => {
            const pct = typeof a.quotaPercent === 'number' ? Math.max(0, Math.min(100, a.quotaPercent)) : null;
            const fillCls = pct === null ? '' : pct < 20 ? 'low' : pct < 50 ? 'warn' : '';
            const prev = state.chatPreviews[a.uuid];
            const unread = state.unreadCounts[a.uuid] || 0;
            const isStr = state.streamingKeys.has(a.uuid);
            return `
              <div class="list-item ${state.activeChatKey === a.uuid ? 'active' : ''}" data-chat-key="${esc(a.uuid)}">
                <div class="item-top">
                  <div class="item-name-wrap">
                    <span class="status-dot ${isStr ? 'streaming' : esc(a.onlineStatus)}"></span>
                    <span class="item-name">${esc(a.alias)}</span>
                    <span class="item-badge item-badge-inline">${esc(a.model || p.badge)}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                    ${prev?.atMs ? `<span class="item-time">${esc(formatShortTime(prev.atMs))}</span>` : ''}
                    ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
                  </div>
                </div>
                ${prev?.text ? `<div class="item-preview">${isStr ? '<span style="color:var(--accent)">回复中…</span> ' : ''}${esc(prev.text)}</div>` : (isStr ? `<div class="item-preview" style="color:var(--accent)">正在回复…</div>` : '')}
                ${pct !== null || a.quotaText ? `
                  <div class="quota-row">
                    ${pct !== null ? `<div class="quota-track"><div class="quota-fill ${fillCls}" style="width:${pct}%"></div></div>` : ''}
                    <span class="quota-text">${esc(a.quotaText || (pct !== null ? `剩余 ${Math.round(pct)}%` : ''))}</span>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      `;
    }).join('');

    const searchHitsHtml = state.search.trim() && state.searchHits.length > 0 ? `
      <div class="provider-group-title" style="margin-top:10px">历史消息匹配 (${state.searchHits.length})</div>
      ${state.searchHits.map(h => `
        <div class="list-item search-hit-item" data-hit-type="${esc(h.targetType)}" data-hit-id="${esc(h.targetId)}">
          <div class="item-top">
            <span class="item-name" style="font-size:12.5px">${esc(h.targetName)}</span>
            <span class="item-time">${esc(formatShortTime(h.createdAtMs))}</span>
          </div>
          <div class="item-preview">${esc(h.snippet)}</div>
        </div>
      `).join('')}
    ` : '';

    return `
      <aside class="list-panel">
        <div class="list-header">
          <div class="list-header-row">
            <span class="list-title">AI 渠道与账号</span>
            <div style="display:flex;gap:6px;align-items:center">
              ${isAdmin ? `<button class="btn sm primary" id="quickAddAccountBtn">${IC.plus}加号</button>` : ''}
              <button class="btn sm icon-only mobile-only" id="closeMListBtn" title="返回">${IC.close}</button>
            </div>
          </div>
          <div class="search-wrap">${IC.search}<input class="search-input" id="listSearchInput" value="${esc(state.search)}" placeholder="搜索账号或历史消息…" /></div>
        </div>
        <div class="list-body">
          ${groupsHtml || (!searchHitsHtml ? `<div class="empty-state" style="padding:20px 14px"><p>${isAdmin ? '暂无启用账号，点击上方「加号」添加。' : '暂无可用通道，请联系管理员启用账号。'}</p></div>` : '')}
          ${searchHitsHtml}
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
            <div style="display:flex;gap:6px;align-items:center">
              ${isAdmin || state.me?.allowUserGroups ? `<button class="btn sm primary" id="newGroupBtn">${IC.plus}建群</button>` : ''}
              <button class="btn sm icon-only mobile-only" id="closeMListBtn" title="返回">${IC.close}</button>
            </div>
          </div>
        </div>
        <div class="list-body">
          ${state.groups.map(g => {
            const gKey = `group:${g.id}`;
            const unread = state.unreadCounts[gKey] || 0;
            const isStr = state.streamingKeys.has(gKey);
            const last = g.messages[g.messages.length - 1];
            return `
            <div class="list-item ${state.activeGroupId === g.id ? 'active' : ''}" data-group-id="${esc(g.id)}">
              <div class="item-top">
                <div class="item-name-wrap">
                  ${isStr ? '<span class="status-dot streaming"></span>' : ''}
                  <span class="item-name">${esc(g.name)}</span>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                  ${last?.createdAtMs ? `<span class="item-time">${esc(formatShortTime(last.createdAtMs))}</span>` : `<span class="item-badge">${esc(modeLabel(g.mode))}</span>`}
                  ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
                </div>
              </div>
              <div class="item-preview">${last ? esc((last.senderName ? last.senderName + ': ' : '') + last.content.replace(/\n/g, ' ').slice(0, 44)) : `${g.members.length} 个 AI 成员 · ${esc(modeLabel(g.mode))}`}</div>
            </div>
          `;
          }).join('') || '<div class="empty-state" style="padding:20px 14px"><p>点击上方「建群」发起多 AI 协作。</p></div>'}
        </div>
      </aside>
    `;
  }

  return `
    <aside class="list-panel">
      <div class="list-header">
        <div class="list-header-row">
          <span class="list-title">Markdown 笔记本</span>
          <div style="display:flex;gap:6px;align-items:center">
            <button class="btn sm primary" id="newNoteBtn">${IC.plus}新建</button>
            <button class="btn sm icon-only mobile-only" id="closeMListBtn" title="返回">${IC.close}</button>
          </div>
        </div>
      </div>
      <div class="list-body">
        ${state.notes.map(n => `
          <div class="list-item ${state.activeNoteId === n.id ? 'active' : ''}" data-note-id="${esc(n.id)}">
            <div class="item-top"><span class="item-name">${esc(n.title)}</span></div>
            <div class="quota-text">${esc((n.content || '').slice(0, 36) || '空笔记')}</div>
          </div>
        `).join('') || '<div class="empty-state" style="padding:20px 14px"><p>点击上方「新建」创建 Markdown 笔记。</p></div>'}
      </div>
    </aside>
  `;
}

function modeLabel(m: string): string {
  if (m === 'review') return '评审流';
  if (m === 'a2a') return 'A2A 接力';
  if (m === 'commander') return '指挥官派活';
  return '并行讨论';
}

function renderMediaList(media?: ChatMessage['media']): string {
  if (!media || media.length === 0) return '';
  return `
    <div class="msg-media">
      ${media.map((md, idx) => {
        const isPdf = md.kind === 'pdf' || (md.mimeType || '').includes('pdf') || (md.name || '').toLowerCase().endsWith('.pdf') || md.url.toLowerCase().endsWith('.pdf');
        const dlName = md.name || (md.kind === 'image' ? `image-${idx + 1}.png` : (isPdf ? `document-${idx + 1}.pdf` : `file-${idx + 1}`));
        if (md.kind === 'image') {
          return `
            <div class="media-img-wrap">
              <img src="${esc(md.url)}" alt="${esc(dlName)}" />
              <div class="media-img-bar">
                <a class="btn sm media-dl-btn" href="${esc(md.url)}" download="${esc(dlName)}" target="_blank" rel="noopener">${IC.download}下载图片</a>
              </div>
            </div>
          `;
        }
        if (isPdf) {
          return `
            <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
              <button class="pdf-card" data-preview-pdf="${esc(md.url)}" data-preview-title="${esc(dlName)}">${IC.file}<span>${esc(dlName)}</span><span class="item-badge">在线预览</span></button>
              <a class="btn sm" href="${esc(md.url)}" download="${esc(dlName)}" target="_blank" rel="noopener">${IC.download}下载</a>
            </div>
          `;
        }
        return `<a class="chip" href="${esc(md.url)}" download="${esc(dlName)}" target="_blank" rel="noopener">${IC.download}${esc(dlName)}</a>`;
      }).join('')}
    </div>
  `;
}

function renderPendingAttachmentsBar(): string {
  if (state.pendingAttachments.length === 0) return '';
  return `
    <div class="att-bar">
      ${state.pendingAttachments.map((a, i) => `
        <span class="att-pill">
          ${IC.file} ${esc(a.name)} (${Math.max(1, Math.round(a.size / 1024))}KB)
          <button type="button" data-rm-att="${i}">×</button>
        </span>
      `).join('')}
    </div>
  `;
}

function getUncompressedStats(msgs: ChatMessage[]): { count: number; chars: number } {
  let start = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'system') { start = i + 1; break; }
  }
  let count = 0;
  let chars = 0;
  for (let i = start; i < msgs.length; i++) {
    if (msgs[i].role === 'user' || msgs[i].role === 'assistant') {
      count++;
      chars += (msgs[i].content || '').length;
    }
  }
  return { count, chars };
}

function renderSystemMessage(m: ChatMessage): string {
  const txt = (m.content || '').trim();
  if (txt.startsWith('[上下文压缩摘要]')) {
    const body = txt.replace(/^\[上下文压缩摘要\]\s*/, '');
    return `
      <details class="compress-anchor-card">
        <summary>${IC.compress}<span>上下文压缩摘要${m.senderName ? ' · ' + esc(m.senderName) : ''}</span></summary>
        <div class="compress-anchor-body">${renderMarkdown(body)}</div>
      </details>
    `;
  }
  return `<div class="chat-time-divider"><span>${esc(txt)}</span></div>`;
}

function renderChatMain(themeIcon: string): string {
  const key = state.activeChatKey;
  const isAuto = key.startsWith('auto:');
  const acct = isAuto ? null : state.accounts.find(a => a.uuid === key);
  const prov = isAuto ? state.providers.find(p => p.id === key.slice(5)) : null;
  const title = isAuto ? `${prov?.name || key.slice(5)} · 智能切号` : (acct ? acct.alias : '请选择对话渠道');
  const sub = isAuto ? '自动选择同平台剩余额度最高账号' : (acct ? `${acct.providerName}${acct.quotaText ? ' · ' + acct.quotaText : ''}` : '');
  const dotCls = isAuto ? 'online' : (acct ? acct.onlineStatus : '');
  const msgs = getActiveChatMessages();
  const isStreamingHere = key ? state.streamingKeys.has(key) : false;
  const isCompressingHere = key && state.compressingKey === key;
  const uncomp = getUncompressedStats(msgs);
  const suggestCompress = uncomp.count >= 14 || uncomp.chars >= 10000;
  const pendingApproval = key ? state.pendingApprovals[key] : null;
  const clearArmed = key ? !!state.nextClearContext[key] : false;

  let prevMs = 0;
  const msgsHtml = msgs.map((m, idx) => {
    const showDiv = shouldShowTimeDivider(prevMs, m.createdAtMs);
    if (m.createdAtMs) prevMs = m.createdAtMs;
    const divHtml = showDiv ? `<div class="chat-time-divider"><span>${esc(formatShortTime(m.createdAtMs))}</span></div>` : '';
    if (m.role === 'system') {
      return `${divHtml}${renderSystemMessage(m)}`;
    }
    return `
      ${divHtml}
      <div class="msg-row ${m.role}">
        <div class="msg-meta">
          <span>${esc(m.senderName || (m.role === 'user' ? '我' : 'AI'))}</span>
          ${m.createdAtMs ? `<span class="msg-time">${esc(formatBubbleTime(m.createdAtMs))}</span>` : ''}
        </div>
        <div class="msg-bubble" id="bubble_${esc(m.id)}">${renderMarkdown(m.content)}</div>
        ${renderMediaList(m.media)}
        ${m.role === 'assistant' ? `<div class="msg-actions"><button class="btn sm" data-save-msg-note="${idx}">${IC.bookmark}收藏到笔记</button></div>` : ''}
      </div>
    `;
  }).join('');

  const approvalHtml = pendingApproval ? `
    <div class="approval-card">
      <div class="approval-head">${IC.shield}<span>需要审批确认：${esc(pendingApproval.approval?.displayHint || pendingApproval.approval?.summary || '高危工具操作')}</span></div>
      ${pendingApproval.approval?.summary ? `<div class="approval-body">${esc(pendingApproval.approval.summary)}</div>` : ''}
      <div class="approval-actions">
        ${(pendingApproval.approval?.options?.length ? pendingApproval.approval.options : [
          { label: '允许执行', decision: 'allow', destructive: false },
          { label: '拒绝', decision: 'deny', destructive: true },
        ]).map((opt: any) => `
          <button class="btn sm ${opt.destructive ? 'danger' : 'primary'}" data-approval-decision="${esc(opt.decision)}">${esc(opt.label)}</button>
        `).join('')}
      </div>
    </div>
  ` : '';

  return `
    <header class="main-header">
      <div class="main-header-left">
        <button class="btn sm icon-only" id="toggleListBtn" title="折叠/展开列表">${IC.menu}</button>
        <div class="main-title-wrap">
          <div class="main-header-title">
            ${dotCls ? `<span class="status-dot ${isStreamingHere ? 'streaming' : esc(dotCls)}"></span>` : ''}
            <span class="main-header-title-text">${esc(title)}</span>
          </div>
          ${sub ? `<div class="main-header-sub">${esc(sub)}</div>` : ''}
        </div>
      </div>
      <div class="main-header-actions">
        <button class="btn sm mobile-only" id="openNotifyHeadBtn" title="提醒与提示音">${IC.bell}</button>
        <button class="btn sm mobile-only" id="toggleThemeHeadBtn" title="切换玻璃主题">${themeIcon}</button>
        ${key && uncomp.count >= 2 ? `<button class="btn sm" id="compressChatBtn" title="将此前对话提炼为结构化压缩摘要（不删原记录）" ${isCompressingHere ? 'disabled' : ''}>${IC.compress}<span class="btn-text-m">${isCompressingHere ? '压缩中' : '压缩'}</span></button>` : ''}
        ${key ? `<button class="btn sm ${clearArmed ? 'primary' : ''}" id="newContextBtn" title="下一条消息开启全新对话上下文">${IC.sparkles}<span class="btn-text-m">${clearArmed ? '已就绪' : '新对话'}</span></button>` : ''}
        ${key ? `<button class="btn sm" id="clearChatBtn" title="清空本地记录">${IC.trash}<span class="btn-text-m">清空</span></button>` : ''}
      </div>
    </header>
    <div class="chat-messages" id="chatScrollBox">
      ${msgs.length === 0 ? `
        <div class="empty-state">
          <div class="empty-state-icon">${IC.chat}</div>
          <h3>${esc(title)}</h3>
          <p>${key ? '已就绪，支持多会话并发聊天、上传图片/PDF 附件与一键收藏笔记。' : (state.me?.role === 'admin' ? '还没有可用的 AI 账号，点击下方按钮立即添加。' : '暂无可用通道，请联系管理员先添加账号。')}</p>
          ${!key && state.me?.role === 'admin' ? `<button class="btn primary" id="emptyAddAccountBtn">${IC.plus}新增 AI 账号</button>` : ''}
        </div>
      ` : msgsHtml}
      ${approvalHtml}
    </div>
    <div class="composer-wrap" id="composerDropZone">
      ${renderPendingAttachmentsBar()}
      <div class="composer-chips">
        <label class="chip" style="cursor:pointer">${IC.clip}上传附件<input type="file" id="chatFileInput" multiple accept="image/*,.pdf,.txt,.md,.json,.csv,.py,.js,.ts" style="display:none" /></label>
        <button class="chip" id="openNotePickerBtn">${IC.note}引用笔记</button>
        ${suggestCompress ? `<button class="chip" id="suggestCompressChatBtn" style="color:var(--amber);border-color:rgba(251,191,36,0.5)">${IC.compress}上下文较长 (${uncomp.count}条) · 一键压缩</button>` : ''}
        ${clearArmed ? `<span class="chip" style="color:var(--accent);border-color:var(--accent)">下条将开启新上下文</span>` : ''}
      </div>
      <div class="composer-box">
        <textarea class="composer-input" id="chatInput" rows="1" placeholder="输入消息…" ${!key || isStreamingHere ? 'disabled' : ''}></textarea>
        ${isStreamingHere
          ? `<button class="btn danger" id="stopChatBtn" type="button" title="停止当前回复">${IC.stop}<span class="btn-text-m">停止</span></button>`
          : `<button class="btn primary" id="sendChatBtn" ${!key ? 'disabled' : ''}>${IC.send}<span class="btn-text-m">发送</span></button>`}
      </div>
    </div>
  `;
}

function renderGroupMain(themeIcon: string): string {
  const g = state.groups.find(x => x.id === state.activeGroupId);
  if (!g) {
    return `
      <header class="main-header">
        <div class="main-header-left">
          <button class="btn sm icon-only" id="toggleListBtn">${IC.menu}</button>
          <div class="main-title-wrap"><div class="main-header-title"><span class="main-header-title-text">多 AI 协同群聊</span></div></div>
        </div>
        <div class="main-header-actions"><button class="btn sm mobile-only" id="toggleThemeHeadBtn">${themeIcon}</button></div>
      </header>
      <div class="empty-state">
        <div class="empty-state-icon">${IC.group}</div>
        <h3>多 AI 协同群聊</h3>
        <p>支持并行讨论、评审流、A2A 接力与指挥官派活。</p>
        ${state.me?.role === 'admin' || state.me?.allowUserGroups ? `<button class="btn primary" id="emptyNewGroupBtn">${IC.plus}新建群聊</button>` : ''}
      </div>
    `;
  }
  const memberChips = g.members.map(m => {
    const a = state.accounts.find(x => x.uuid === m.accountUuid);
    const isCmd = g.commanderUuid === m.accountUuid;
    return a ? `<button class="chip" data-insert-mention="@${esc(a.alias)} ">${isCmd ? IC.shield : ''}@${esc(a.alias)}</button>` : '';
  }).join('');

  const gKey = `group:${g.id}`;
  const isGroupStreaming = state.streamingKeys.has(gKey);
  const isGroupCompressing = state.compressingKey === gKey;
  const gUncomp = getUncompressedStats(g.messages);
  const gSuggestCompress = gUncomp.count >= 14 || gUncomp.chars >= 10000;
  let prevGMs = 0;
  const gMsgsHtml = g.messages.map((m, idx) => {
    const showDiv = shouldShowTimeDivider(prevGMs, m.createdAtMs);
    if (m.createdAtMs) prevGMs = m.createdAtMs;
    const divHtml = showDiv ? `<div class="chat-time-divider"><span>${esc(formatShortTime(m.createdAtMs))}</span></div>` : '';
    if (m.role === 'system') {
      return `${divHtml}${renderSystemMessage(m)}`;
    }
    return `
      ${divHtml}
      <div class="msg-row ${m.role}">
        <div class="msg-meta">
          <span>${esc(m.senderName || (m.role === 'user' ? '我' : 'AI'))}</span>
          ${m.providerId ? `<span class="item-badge">${esc(m.providerId)}</span>` : ''}
          ${m.createdAtMs ? `<span class="msg-time">${esc(formatBubbleTime(m.createdAtMs))}</span>` : ''}
        </div>
        <div class="msg-bubble" id="bubble_${esc(m.id)}">${renderMarkdown(m.content)}</div>
        ${renderMediaList(m.media)}
        ${m.role === 'assistant' ? `<div class="msg-actions"><button class="btn sm" data-save-gmsg-note="${idx}">${IC.bookmark}收藏到笔记</button></div>` : ''}
      </div>
    `;
  }).join('');

  return `
    <header class="main-header">
      <div class="main-header-left">
        <button class="btn sm icon-only" id="toggleListBtn">${IC.menu}</button>
        <div class="main-title-wrap">
          <div class="main-header-title"><span class="main-header-title-text">${esc(g.name)}</span></div>
          <div class="main-header-sub">${g.members.length} 个成员 · ${esc(modeLabel(g.mode))}</div>
        </div>
      </div>
      <div class="main-header-actions">
        <select id="groupModeSelect" class="btn sm keep-text" style="background:var(--glass-input)">
          <option value="parallel" ${g.mode === 'parallel' ? 'selected' : ''}>并行</option>
          <option value="review" ${g.mode === 'review' ? 'selected' : ''}>评审</option>
          <option value="a2a" ${g.mode === 'a2a' ? 'selected' : ''}>接力</option>
          <option value="commander" ${g.mode === 'commander' ? 'selected' : ''}>指挥官</option>
        </select>
        ${gUncomp.count >= 2 ? `<button class="btn sm" id="groupCompressBtn" title="将本群对话提炼为结构化压缩摘要" ${isGroupCompressing ? 'disabled' : ''}>${IC.compress}<span class="btn-text-m">${isGroupCompressing ? '压缩中' : '压缩'}</span></button>` : ''}
        <button class="btn sm" id="groupNewCtxBtn" title="开启新群聊上下文">${IC.sparkles}<span class="btn-text-m">新对话</span></button>
        <button class="btn sm" id="editGroupBtn" title="成员与人设">${IC.sliders}<span class="btn-text-m">人设</span></button>
        <button class="btn sm danger icon-only" id="deleteGroupBtn" title="删除群聊">${IC.trash}</button>
      </div>
    </header>
    <div class="chat-messages" id="chatScrollBox">
      ${g.messages.length === 0 ? `
        <div class="empty-state"><h3>${esc(g.name)}</h3><p>选择「指挥官」模式可由指定指挥官自动拆解任务、并行派发成员执行并汇总结论。</p></div>
      ` : gMsgsHtml}
    </div>
    <div class="composer-wrap" id="composerDropZone">
      ${renderPendingAttachmentsBar()}
      <div class="composer-chips">
        <label class="chip" style="cursor:pointer">${IC.clip}附件<input type="file" id="chatFileInput" multiple accept="image/*,.pdf,.txt,.md,.json,.csv" style="display:none" /></label>
        <button class="chip" id="openNotePickerBtn">${IC.note}引用笔记</button>
        ${gSuggestCompress ? `<button class="chip" id="suggestCompressGroupBtn" style="color:var(--amber);border-color:rgba(251,191,36,0.5)">${IC.compress}群上下文较长 (${gUncomp.count}条) · 一键压缩</button>` : ''}
        <button class="chip" data-insert-mention="@全体 ">@全体</button>
        ${memberChips}
      </div>
      <div class="composer-box">
        <textarea class="composer-input" id="groupInput" rows="1" placeholder="向群聊发消息…" ${isGroupStreaming ? 'disabled' : ''}></textarea>
        ${isGroupStreaming
          ? `<button class="btn danger" id="stopGroupBtn" type="button" title="停止群聊本轮协作">${IC.stop}<span class="btn-text-m">停止</span></button>`
          : `<button class="btn primary" id="sendGroupBtn">${IC.send}<span class="btn-text-m">发送</span></button>`}
      </div>
    </div>
  `;
}

function renderNotesMain(themeIcon: string): string {
  const n = state.notes.find(x => x.id === state.activeNoteId);
  if (!n) {
    return `
      <header class="main-header">
        <div class="main-header-left">
          <button class="btn sm icon-only" id="toggleListBtn">${IC.menu}</button>
          <div class="main-title-wrap"><div class="main-header-title"><span class="main-header-title-text">全局笔记本</span></div></div>
        </div>
        <div class="main-header-actions"><button class="btn sm mobile-only" id="toggleThemeHeadBtn">${themeIcon}</button></div>
      </header>
      <div class="empty-state">
        <div class="empty-state-icon">${IC.note}</div>
        <h3>全局 Markdown 笔记本</h3>
        <p>记录灵感、沉淀结论，或在聊天中一键引用与收藏 AI 回复。</p>
        <button class="btn primary" id="emptyNewNoteBtn">${IC.plus}新建笔记</button>
      </div>
    `;
  }
  return `
    <header class="main-header">
      <div class="main-header-left">
        <button class="btn sm icon-only" id="toggleListBtn">${IC.menu}</button>
        <div class="main-title-wrap"><div class="main-header-title"><span class="main-header-title-text">编辑笔记</span></div></div>
      </div>
      <div class="main-header-actions">
        <button class="btn sm mobile-only" id="toggleThemeHeadBtn">${themeIcon}</button>
        <button class="btn sm" id="exportNoteBtn" title="导出 .md">${IC.file}<span class="btn-text-m">导出</span></button>
        <button class="btn sm primary keep-text" id="saveNoteBtn">保存</button>
        <button class="btn sm danger icon-only" id="deleteNoteBtn" title="删除笔记">${IC.trash}</button>
      </div>
    </header>
    <div class="note-editor-wrap">
      <input class="note-title-input" id="noteTitleInput" value="${esc(n.title)}" placeholder="笔记标题" />
      <textarea class="note-body-input" id="noteBodyInput" placeholder="支持 Markdown 格式…">${esc(n.content)}</textarea>
    </div>
  `;
}

function renderAdminAccountsMain(themeIcon: string): string {
  const total = state.adminAccounts.length;
  const online = state.adminAccounts.filter(a => a.onlineStatus === 'online').length;
  const enabledCnt = state.adminAccounts.filter(a => a.enabled).length;
  const pcts = state.adminAccounts.map(a => a.quotaPercent).filter((v): v is number => typeof v === 'number');
  const avgPct = pcts.length ? `${Math.round(pcts.reduce((s, x) => s + x, 0) / pcts.length)}%` : '-';

  return `
    <header class="main-header">
      <div class="main-header-left">
        <div class="main-title-wrap">
          <div class="main-header-title"><span class="main-header-title-text">账号池管理</span></div>
          <div class="main-header-sub">仅管理员可见 · 支持 5 大原生协议、OpenAI API 与 .maam 备份导入</div>
        </div>
      </div>
      <div class="main-header-actions">
        <button class="btn sm mobile-only" id="toggleThemeHeadBtn" title="切换玻璃主题">${themeIcon}</button>
        <a class="btn sm" href="/downloads/diehao-cookie-helper.zip" download="diehao-cookie-helper.zip" title="下载 Chrome / Edge 五渠道 Cookie 聚合提取插件">${IC.download}<span class="btn-text-m">提取插件</span></a>
        <button class="btn sm" id="checkProxiesBtn" title="批量测试所有账号代理连通性" ${state.checkingProxies ? 'disabled' : ''}>${IC.wifi}<span class="btn-text-m">${state.checkingProxies ? '检测中' : '测代理'}</span></button>
        <button class="btn sm" id="openMaamImportBtn" title="导入 .maam 备份">${IC.upload}<span class="btn-text-m">导入 .maam</span></button>
        <button class="btn sm" id="refreshAllBtn" title="全部刷额度">${IC.refresh}<span class="btn-text-m">刷额度</span></button>
        <button class="btn sm primary" id="openAddAccountBtn" title="新增账号">${IC.plus}<span class="btn-text-m">新增账号</span></button>
      </div>
    </header>
    <div class="admin-scroll">
      <div class="kpi-strip">
        <div class="kpi-card"><div><div class="kpi-label">已接入账号</div><div class="kpi-val">${total}</div></div><div class="kpi-icon">${IC.layers}</div></div>
        <div class="kpi-card"><div><div class="kpi-label">在线健康</div><div class="kpi-val" style="color:var(--green)">${online}/${total}</div></div><div class="kpi-icon">${IC.activity}</div></div>
        <div class="kpi-card"><div><div class="kpi-label">平均剩余额度</div><div class="kpi-val" style="color:var(--accent)">${avgPct}</div></div><div class="kpi-icon">${IC.gauge}</div></div>
        <div class="kpi-card"><div><div class="kpi-label">已启用通道</div><div class="kpi-val">${enabledCnt}</div></div><div class="kpi-icon">${IC.shield}</div></div>
      </div>

      <div class="card-grid">
        ${state.adminAccounts.map((a, idx) => {
          const vis = providerVisual(a.providerId);
          const pct = typeof a.quotaPercent === 'number' ? Math.max(0, Math.min(100, a.quotaPercent)) : null;
          const credBadge = a.providerId === 'openai_api'
            ? (a.hasApiKey ? '已配 Key' : '无 Key')
            : (a.hasDotOauth ? 'OAuth 已授权' : (a.hasCookie ? '已录 Cookie' : '未登录'));
          const pr = state.proxyResults[a.uuid];
          return `
            <div class="admin-card">
              <div class="admin-card-head">
                <div class="pool-id-group">
                  <div class="prov-avatar" style="background:${vis.color}">${vis.abbr}</div>
                  <div style="min-width:0">
                    <div style="display:flex;align-items:center;gap:7px">
                      <span class="status-dot ${esc(a.onlineStatus)}"></span>
                      <strong style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.alias)}</strong>
                      ${!a.enabled ? '<span class="item-badge" style="color:var(--red)">已禁用</span>' : ''}
                    </div>
                    <div class="main-header-sub" style="margin-top:2px">${esc(a.providerName)}${a.email ? ' · ' + esc(a.email) : ''}</div>
                  </div>
                </div>
                <span class="item-badge">${credBadge}</span>
              </div>

              <div class="pool-mid">
                <div class="pool-meta-line">
                  <span>额度状态</span>
                  <strong style="color:var(--text)">${esc(a.quotaText || (pct !== null ? `剩余 ${Math.round(pct)}%` : '待刷新'))}</strong>
                </div>
                ${pct !== null ? `<div class="quota-track" style="height:6px"><div class="quota-fill ${pct < 20 ? 'low' : pct < 50 ? 'warn' : ''}" style="width:${pct}%"></div></div>` : ''}
                ${a.quotaDetail?.planValue ? `<div class="pool-meta-line"><span>${esc(a.quotaDetail.planLabel || '套餐')}</span><span>${esc(a.quotaDetail.planValue)}${a.quotaDetail.extraValue ? ' · ' + esc(a.quotaDetail.extraLabel || '赠送') + ' ' + esc(a.quotaDetail.extraValue) : ''}</span></div>` : ''}
                ${a.providerId === 'openai_api' ? `<div class="pool-meta-line"><span>模型</span><span>${esc(a.model || '-')}</span></div>` : ''}
                <div class="pool-meta-line">
                  <span>代理</span>
                  <span style="display:inline-flex;align-items:center;gap:6px">
                    <span>${esc(a.proxyUrl || '全局默认代理')}</span>
                    ${pr ? `<span class="item-badge" style="color:${pr.ok ? 'var(--green)' : 'var(--red)'}">${pr.ok ? `${pr.latencyMs}ms` : esc(pr.error || '失败')}</span>` : ''}
                  </span>
                </div>
                ${a.lastError ? `<div style="font-size:11.5px;color:var(--red)">异常：${esc(a.lastError)}</div>` : ''}
              </div>

              <div class="admin-card-actions">
                <div class="pool-btns">
                  <button class="btn sm" data-refresh-acct="${esc(a.uuid)}">${IC.refresh}刷额度</button>
                  ${a.providerId === 'cue' ? `<button class="btn sm" data-sync-cue="${esc(a.uuid)}">同步 Agent</button>` : ''}
                  <button class="btn sm" data-edit-acct="${esc(a.uuid)}">${IC.edit}编辑</button>
                  <button class="btn sm" data-toggle-acct="${esc(a.uuid)}">${a.enabled ? '禁用' : '启用'}</button>
                  <button class="btn sm icon-only" data-move-acct="${esc(a.uuid)}" data-move-dir="-1" title="上移排序" ${idx === 0 ? 'disabled' : ''}>${IC.up}</button>
                  <button class="btn sm icon-only" data-move-acct="${esc(a.uuid)}" data-move-dir="1" title="下移排序" ${idx === state.adminAccounts.length - 1 ? 'disabled' : ''}>${IC.down}</button>
                </div>
                <button class="btn sm danger icon-only" data-del-acct="${esc(a.uuid)}" title="删除账号">${IC.trash}</button>
              </div>
            </div>
          `;
        }).join('') || '<div class="empty-state"><h3>还没有任何账号</h3><p>点击「新增账号」录入，或点「导入 .maam」从桌面版叠号一键迁移全部账号。</p></div>'}
      </div>
    </div>
  `;
}

function renderAdminSettingsMain(themeIcon: string): string {
  const s: WebSettings = state.settings || {
    siteTitle: '叠号 Web',
    defaultProxyUrl: '',
    autoApproveSafeTools: true,
    allowUserGroups: true,
    quotaRefreshIntervalMins: 30,
    allowAiNotes: true,
    botWebhookEnabled: false,
    botWebhookSecret: '',
    botDefaultProvider: 'dot',
    botWhitelist: [],
  };
  return `
    <header class="main-header">
      <div class="main-header-left"><div class="main-title-wrap"><div class="main-header-title"><span class="main-header-title-text">系统与通道设置</span></div></div></div>
      <div class="main-header-actions">
        <button class="btn sm mobile-only" id="openNotifyHeadBtn" title="提示音">${IC.bell}</button>
        <button class="btn sm mobile-only" id="toggleThemeHeadBtn" title="切换玻璃主题">${themeIcon}</button>
      </div>
    </header>
    <div class="admin-scroll">
      <div class="settings-box">
        <div class="section-card">
          <h2>${IC.sliders}全局运行、代理与定时刷额度</h2>
          <div class="form-grid">
            <div class="field"><label>站点标题</label><input id="setSiteTitle" value="${esc(s.siteTitle)}" /></div>
            <div class="field"><label>全局默认出站代理（如 http://127.0.0.1:10808）</label><input id="setDefaultProxy" value="${esc(s.defaultProxyUrl || '')}" placeholder="留空直连" /></div>
            <div class="field">
              <label>后台定时静默刷额度间隔</label>
              <select id="setQuotaInterval">
                <option value="0" ${s.quotaRefreshIntervalMins === 0 ? 'selected' : ''}>关闭（仅手动刷新）</option>
                <option value="15" ${s.quotaRefreshIntervalMins === 15 ? 'selected' : ''}>每 15 分钟</option>
                <option value="30" ${s.quotaRefreshIntervalMins === 30 ? 'selected' : ''}>每 30 分钟（推荐）</option>
                <option value="60" ${s.quotaRefreshIntervalMins === 60 ? 'selected' : ''}>每 60 分钟</option>
                <option value="120" ${s.quotaRefreshIntervalMins === 120 ? 'selected' : ''}>每 120 分钟</option>
              </select>
            </div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="setAutoApprove" ${s.autoApproveSafeTools ? 'checked' : ''} /><span>协议通道自动审批安全读写工具请求（仍拦截删除/付款/改密等高危操作）</span></label>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="setAllowUserGroups" ${s.allowUserGroups ? 'checked' : ''} /><span>允许普通授权用户创建和管理自己的多 AI 群聊</span></label>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="setAllowAiNotes" ${s.allowAiNotes ? 'checked' : ''} /><span>允许 AI 读写全局笔记本（自动识别 [NOTE_APPEND:标题]...[/NOTE_APPEND] 追加到笔记本）</span></label>
          </div>
        </div>

        <div class="section-card">
          <h2>${IC.webhook}外部消息通道（QQ / 微信机器人 Webhook）</h2>
          <div class="form-grid">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="setBotEnabled" ${s.botWebhookEnabled ? 'checked' : ''} /><span>启用外部机器人 HTTP Webhook 转发（POST /api/bot/webhook）</span></label>
            <div class="field"><label>Bot Secret（请求头 X-Bot-Secret 或 JSON 字段 secret）</label><input id="setBotSecret" value="${esc(s.botWebhookSecret || '')}" placeholder="建议设置随机长密钥" /></div>
            <div class="field">
              <label>默认转发渠道（自动按最高剩余额度选号）</label>
              <select id="setBotProvider">
                <option value="dot" ${s.botDefaultProvider === 'dot' ? 'selected' : ''}>ChatGPT · Dot</option>
                <option value="muse" ${s.botDefaultProvider === 'muse' ? 'selected' : ''}>Muse · Meta</option>
                <option value="hark" ${s.botDefaultProvider === 'hark' ? 'selected' : ''}>Hark</option>
                <option value="cue" ${s.botDefaultProvider === 'cue' ? 'selected' : ''}>Cue</option>
                <option value="xiaodou" ${s.botDefaultProvider === 'xiaodou' ? 'selected' : ''}>小豆 · 豆包</option>
                <option value="openai_api" ${s.botDefaultProvider === 'openai_api' ? 'selected' : ''}>OpenAI 兼容 API</option>
              </select>
            </div>
            <div class="field"><label>发送者白名单（逗号分隔，留空不限制）</label><input id="setBotWhitelist" value="${esc((s.botWhitelist || []).join(', '))}" placeholder="如：12345678, wxid_xxx" /></div>
          </div>
        </div>

        <details class="section-card">
          <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;list-style:none">
            <h2 style="margin:0">${IC.group}群聊模式提示词模板（点击展开查看 / 微调）</h2>
            <button class="btn sm" type="button" id="resetGroupPromptsBtn">恢复默认</button>
          </summary>
          <div class="form-grid" style="margin-top:12px">
            <div class="field"><label>并行讨论指引词</label><textarea id="gpParallel" rows="2">${esc(s.groupPrompts?.parallelHint || state.defaultGroupPrompts?.parallelHint || '')}</textarea></div>
            <div class="field"><label>评审流指引词（含末位收口）</label><textarea id="gpReview" rows="2">${esc(s.groupPrompts?.reviewHint || state.defaultGroupPrompts?.reviewHint || '')}</textarea></div>
            <div class="field"><label>A2A 接力指引词（含末位收口）</label><textarea id="gpA2a" rows="2">${esc(s.groupPrompts?.a2aHint || state.defaultGroupPrompts?.a2aHint || '')}</textarea></div>
            <div class="field"><label>指挥官拆解派活指引词</label><textarea id="gpCmdPlan" rows="2">${esc(s.groupPrompts?.commanderPlanHint || state.defaultGroupPrompts?.commanderPlanHint || '')}</textarea></div>
            <div class="field"><label>指挥官最终汇总指引词</label><textarea id="gpCmdSynth" rows="2">${esc(s.groupPrompts?.commanderSynthHint || state.defaultGroupPrompts?.commanderSynthHint || '')}</textarea></div>
          </div>
        </details>

        <div><button class="btn primary" id="saveSettingsBtn">保存全部系统与通道设置</button></div>

        <div class="section-card">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <h2>${IC.shield}独立用户与 RBAC 授权管理</h2>
            <button class="btn sm primary" id="openAddUserBtn">${IC.plus}新增用户</button>
          </div>
          ${state.me?.trustProxySso ? '<p style="font-size:12px;color:var(--green)">当前已启用门户 SSO 模式：通过 Homelab 门户进入的用户会自动按门户角色映射权限；下方用户表供独立访问时使用。</p>' : ''}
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
                    <button class="btn sm" data-edit-user="${esc(u.username)}">${IC.edit}编辑</button>
                    ${u.username !== state.me?.username ? `<button class="btn sm danger icon-only" data-del-user="${esc(u.username)}" title="删除">${IC.trash}</button>` : ''}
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
  if (state.modal === 'pdf') {
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="pdf-modal-box">
          <div class="modal-head">
            <h3>${esc(state.pdfPreviewTitle || 'PDF 在线预览')}</h3>
            <div style="display:flex;gap:8px">
              <a class="btn sm" href="${esc(state.pdfPreviewUrl)}" download="${esc(state.pdfPreviewTitle || 'document.pdf')}">下载 PDF</a>
              <button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button>
            </div>
          </div>
          <iframe src="${esc(state.pdfPreviewUrl)}"></iframe>
        </div>
      </div>
    `;
  }

  if (state.modal === 'notify') {
    const n = state.notify;
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head"><h3>消息提醒与提示音</h3><button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button></div>
          <div class="form-grid">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="nfSound" ${n.soundEnabled ? 'checked' : ''} /><span>AI 回复完成时播放提示音</span></label>
            <div class="field">
              <label>内置原创提示音（WebAudio 合成）</label>
              <div style="display:flex;gap:8px">
                <select id="nfPack">
                  <option value="glass" ${n.soundPack === 'glass' ? 'selected' : ''}>清脆琉璃</option>
                  <option value="bubble" ${n.soundPack === 'bubble' ? 'selected' : ''}>轻快气泡</option>
                  <option value="marimba" ${n.soundPack === 'marimba' ? 'selected' : ''}>温暖木琴</option>
                  <option value="piano" ${n.soundPack === 'piano' ? 'selected' : ''}>柔和钢琴</option>
                </select>
                <button class="btn sm" type="button" id="testSoundBtn">${IC.volume}试听</button>
              </div>
            </div>
            <div class="field">
              <label>提示音音量：${Math.round(n.volume * 100)}%</label>
              <input type="range" id="nfVol" min="10" max="100" value="${Math.round(n.volume * 100)}" />
            </div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="nfBrowser" ${n.browserNotify ? 'checked' : ''} /><span>标签页在后台时弹出浏览器系统通知</span></label>
          </div>
          <div class="modal-foot"><button class="btn primary" id="saveNotifyBtn">保存</button></div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'notePicker') {
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head"><h3>选择要引用的笔记</h3><button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button></div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:55vh;overflow-y:auto">
            ${state.notes.map(n => `
              <button class="list-item" style="text-align:left;background:var(--glass-input)" data-pick-note="${esc(n.id)}">
                <div class="item-name">${esc(n.title)}</div>
                <div class="quota-text">${esc((n.content || '').slice(0, 80))}</div>
              </button>
            `).join('') || '<p style="color:var(--text-muted)">暂无笔记，先去笔记本新建一篇吧。</p>'}
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'maam') {
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head"><h3>导入叠号 .maam 加密备份</h3><button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button></div>
          <div class="form-grid">
            <p style="font-size:12px;color:var(--text-muted)">兼容桌面端/移动端叠号导出的 <code>.maam</code> 文件，增量合并 Muse / Hark / Cue / 小豆 / ChatGPT Dot 账号、Cookie、Dot OAuth、外部 API 与笔记。</p>
            <div class="field"><label>选择 .maam 备份文件</label><input type="file" id="maamFileInput" accept=".maam,.json" /></div>
            <div class="field"><label>同步加密口令</label><input id="maamPassphrase" type="password" placeholder="导出 .maam 时设置的同步口令" /></div>
          </div>
          <div class="modal-foot"><button class="btn" id="cancelModalBtn">取消</button><button class="btn primary" id="runMaamImportBtn">解密并导入</button></div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'account') {
    const a = state.editingAccount;
    const pid = a ? a.providerId : state.draftProviderId;
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head"><h3>${a ? '编辑账号' : '新增 AI 账号'}</h3><button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button></div>
          <div class="form-grid">
            <div class="field">
              <label>渠道类型</label>
              <select id="acctProvider" ${a ? 'disabled' : ''}>
                <option value="dot" ${pid === 'dot' ? 'selected' : ''}>ChatGPT · Dot（Aeon 原生直连）</option>
                <option value="muse" ${pid === 'muse' ? 'selected' : ''}>Muse · Meta（Noise+Protobuf 原生）</option>
                <option value="hark" ${pid === 'hark' ? 'selected' : ''}>Hark（原生协议 + PKCE）</option>
                <option value="cue" ${pid === 'cue' ? 'selected' : ''}>Cue（RPC + Socket.IO 原生）</option>
                <option value="xiaodou" ${pid === 'xiaodou' ? 'selected' : ''}>小豆 · 豆包（推荐扫码 / Cookie）</option>
                <option value="openai_api" ${pid === 'openai_api' ? 'selected' : ''}>OpenAI 兼容 API</option>
              </select>
            </div>
            <div class="field"><label>账号备注名称（授权人可见）</label><input id="acctAlias" value="${esc(state.draftAlias)}" placeholder="如：ChatGPT 主号 / 豆包 1 号" /></div>

            <div id="cookieSection" class="form-grid">
              <div class="field">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <label style="margin:0">Cookie / Token 凭据${a?.hasCookie ? '（留空保持不变）' : ''}</label>
                  <a class="btn sm" href="/downloads/diehao-cookie-helper.zip" download="diehao-cookie-helper.zip" style="padding:4px 10px;font-size:11.5px;text-decoration:none">${IC.download}下载 Chrome 聚合提取插件</a>
                </div>
                <textarea id="acctCookie" placeholder="用「叠号 Cookie 提取器」插件一键复制后粘贴至此（支持 5 大渠道含 HttpOnly，也兼容直接粘贴 Copy as cURL）">${esc(state.draftCookie)}</textarea>
                <div style="font-size:11.5px;color:var(--text-muted);line-height:1.45">解压插件后在 <code>chrome://extensions</code> 打开开发者模式 → 加载已解压扩展，即可一键提取小豆 / Muse / Hark / Cue / ChatGPT Dot 完整 Cookie。</div>
              </div>

              <div id="dotOauthSection" style="display:none">
                <button class="btn sm primary" type="button" id="startDotOauthBtn">${IC.link}生成 ChatGPT Dot 官方 OAuth 链接</button>
                ${state.pendingDotOauth ? '<div style="font-size:12px;color:var(--green);margin-top:6px">已成功换取 Dot OAuth 凭据，点击保存即可。</div>' : ''}
                ${state.dotOauthUrl ? `
                  <div class="field" style="margin-top:8px">
                    <label>1. 打开链接登录 OpenAI：</label>
                    <a href="${esc(state.dotOauthUrl)}" target="_blank" style="color:var(--accent);word-break:break-all;font-size:12px">${esc(state.dotOauthUrl)}</a>
                    <label style="margin-top:6px">2. 跳转 localhost:1455 后复制地址栏完整 URL 粘贴到此处：</label>
                    <div style="display:flex;gap:6px">
                      <input id="dotCallbackInput" placeholder="http://localhost:1455/auth/callback?code=..." />
                      <button class="btn sm primary" type="button" id="exchangeDotBtn">换取凭据</button>
                    </div>
                  </div>
                ` : ''}
              </div>

              <div id="xiaodouQrSection" style="display:none">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  <button class="btn sm primary" type="button" id="startXiaodouQrBtn">${IC.qr}生成扫码登录二维码（推荐）</button>
                  <span style="font-size:11.5px;color:var(--text-muted)">豆包 / 抖音 App 扫码即登，无风控拦截</span>
                </div>
                ${state.qrImg ? `
                  <div class="qr-box" style="margin-top:8px">
                    <img src="${esc(state.qrImg)}" alt="小豆扫码登录" />
                    <div style="font-size:12px;color:var(--text-muted)">${esc(state.qrStatus || '请使用豆包 / 抖音 App 扫码')}</div>
                  </div>
                ` : ''}
              </div>

              <div id="harkOauthSection" style="display:none">
                <button class="btn sm primary" type="button" id="startHarkOauthBtn">${IC.link}生成 Hark OAuth 授权链接</button>
                ${state.harkAuthUrl ? `
                  <div class="field" style="margin-top:8px">
                    <label>1. 打开链接登录授权：</label>
                    <a href="${esc(state.harkAuthUrl)}" target="_blank" style="color:var(--accent);word-break:break-all;font-size:12px">${esc(state.harkAuthUrl)}</a>
                    <label style="margin-top:6px">2. 粘贴浏览器回调 URL：</label>
                    <div style="display:flex;gap:6px">
                      <input id="harkCallbackInput" placeholder="粘贴回调 URL (含 code=...)" />
                      <button class="btn sm primary" type="button" id="redeemHarkBtn">换取 Cookie</button>
                    </div>
                  </div>
                ` : ''}
              </div>
            </div>

            <div id="openaiSection" class="form-grid" style="display:none">
              <div class="field"><label>API Base URL</label><input id="acctBaseUrl" value="${esc(a?.baseUrl || '')}" placeholder="https://api.openai.com/v1" /></div>
              <div class="field"><label>API Key${a?.hasApiKey ? '（留空保持不变）' : ''}</label><input id="acctApiKey" type="password" placeholder="sk-..." /></div>
              <div class="field"><label>模型名称</label><input id="acctModel" value="${esc(a?.model || '')}" placeholder="gpt-4o / qwen-2.5-72b" /></div>
              <div class="field"><label>系统提示词（可选）</label><textarea id="acctSysPrompt">${esc(a?.systemPrompt || '')}</textarea></div>
            </div>

            <div class="field"><label>独立代理地址（可选，留空继承全局代理）</label><input id="acctProxy" value="${esc(state.draftProxy)}" placeholder="http://127.0.0.1:10808 或 socks5://..." /></div>
          </div>
          <div class="modal-foot"><button class="btn" id="cancelModalBtn">取消</button><button class="btn primary" id="saveAccountBtn">保存账号</button></div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'group') {
    const g = state.editingGroup;
    const memberMap = new Map<string, string>((g?.members || []).map(m => [m.accountUuid, m.rolePrompt || '']));
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head"><h3>${g ? '编辑群聊、指挥官与成员人设' : '新建多 AI 群聊'}</h3><button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button></div>
          <div class="form-grid">
            <div class="field"><label>群聊名称</label><input id="grpName" value="${esc(g?.name || '')}" placeholder="如：架构评审小组 / 指挥官实战群" /></div>
            <div class="field">
              <label>协作模式</label>
              <select id="grpMode">
                <option value="parallel" ${(g?.mode || 'parallel') === 'parallel' ? 'selected' : ''}>并行讨论（同时回复）</option>
                <option value="review" ${g?.mode === 'review' ? 'selected' : ''}>评审流（依次评审补充）</option>
                <option value="a2a" ${g?.mode === 'a2a' ? 'selected' : ''}>A2A 接力（AI 互 @ 自动移交）</option>
                <option value="commander" ${g?.mode === 'commander' ? 'selected' : ''}>指挥官派活（拆解 → 并行执行 → 汇总）</option>
              </select>
            </div>
            <div class="field">
              <label>A2A 最大接力跳数（防死循环，默认 4 跳）</label>
              <select id="grpMaxHops">
                ${[1, 2, 3, 4, 5, 6, 8].map(n => `<option value="${n}" ${(g?.maxRelayHops ?? 4) === n ? 'selected' : ''}>最多 ${n} 跳</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>共享上下文 / 技能指令（可选）</label><textarea id="grpContext" placeholder="所有群成员共享的背景信息…">${esc(g?.sharedContext || '')}</textarea></div>
            <div class="field">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <label style="margin:0">选择群成员、人设与指挥官</label>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button class="btn sm" type="button" id="grpSelOnlineBtn" style="padding:3px 9px;font-size:11.5px">全选在线</button>
                  <button class="btn sm" type="button" id="grpSelAllBtn" style="padding:3px 9px;font-size:11.5px">全选全部</button>
                  <button class="btn sm" type="button" id="grpSelNoneBtn" style="padding:3px 9px;font-size:11.5px">清空</button>
                </div>
              </div>
              <div class="grp-pick-grid">
                ${state.accounts.map(a => {
                  const vis = providerVisual(a.providerId);
                  const checked = memberMap.has(a.uuid);
                  const isCmd = g?.commanderUuid === a.uuid;
                  return `
                  <div class="grp-pick-card ${checked ? 'selected' : ''}" data-pick-card="${esc(a.uuid)}" data-online="${a.onlineStatus === 'online' ? '1' : '0'}">
                    <input type="checkbox" class="grp-member-chk" value="${esc(a.uuid)}" ${checked ? 'checked' : ''} style="display:none" />
                    <div class="grp-pick-head">
                      <div class="grp-pick-id">
                        <div class="prov-avatar" style="width:28px;height:28px;font-size:11px;border-radius:8px;background:${vis.color}">${vis.abbr}</div>
                        <div style="min-width:0">
                          <div style="display:flex;align-items:center;gap:5px">
                            <span class="status-dot ${esc(a.onlineStatus)}"></span>
                            <strong class="grp-pick-name">${esc(a.alias)}</strong>
                          </div>
                          <div class="grp-pick-sub">${esc(a.providerName)}</div>
                        </div>
                      </div>
                      <span class="grp-pick-check" aria-hidden="true">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                      </span>
                    </div>
                    <div class="grp-pick-extra" onclick="event.stopPropagation()">
                      <input class="grp-member-role" data-role-for="${esc(a.uuid)}" value="${esc(memberMap.get(a.uuid) || '')}" placeholder="独立人设 / 分工（可选）" />
                      <label class="grp-cmd-pill">
                        <input type="radio" name="grpCommander" value="${esc(a.uuid)}" ${isCmd ? 'checked' : ''} />
                        <span>指挥官</span>
                      </label>
                    </div>
                  </div>
                `;
                }).join('') || '<span style="color:var(--text-dim);padding:8px">暂无可用账号</span>'}
              </div>
            </div>
          </div>
          <div class="modal-foot"><button class="btn" id="cancelModalBtn">取消</button><button class="btn primary" id="saveGroupBtn">保存群聊</button></div>
        </div>
      </div>
    `;
  }

  if (state.modal === 'user') {
    const u = state.editingUser;
    return `
      <div class="modal-backdrop" id="modalBackdrop">
        <div class="modal-box">
          <div class="modal-head"><h3>${u ? '编辑用户' : '新增授权用户'}</h3><button class="btn sm icon-only" id="closeModalBtn">${IC.close}</button></div>
          <div class="form-grid">
            <div class="field"><label>用户名</label><input id="usrName" value="${esc(u?.username || '')}" ${u ? 'disabled' : ''} placeholder="字母或数字" /></div>
            <div class="field"><label>密码${u ? '（留空不修改）' : '（至少 6 位）'}</label><input id="usrPass" type="password" placeholder="请输入密码" /></div>
            <div class="field">
              <label>角色权限</label>
              <select id="usrRole">
                <option value="user" ${(u?.role || 'user') === 'user' ? 'selected' : ''}>授权人（仅使用权，不可管理账号）</option>
                <option value="admin" ${u?.role === 'admin' ? 'selected' : ''}>管理员（完整账号与系统管理权）</option>
              </select>
            </div>
            <div class="field"><label>备注</label><input id="usrNote" value="${esc(u?.note || '')}" placeholder="如：团队成员" /></div>
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer"><input type="checkbox" id="usrEnabled" ${u ? (u.enabled ? 'checked' : '') : 'checked'} /><span>启用该账号</span></label>
          </div>
          <div class="modal-foot"><button class="btn" id="cancelModalBtn">取消</button><button class="btn primary" id="saveUserBtn">保存用户</button></div>
        </div>
      </div>
    `;
  }
  return '';
}

// ==================== EVENT BINDING ====================

function bindLoginEvents() {
  document.getElementById('loginForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const username = (document.getElementById('loginUser') as HTMLInputElement).value.trim();
    const password = (document.getElementById('loginPass') as HTMLInputElement).value;
    try {
      await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
      await bootstrap();
    } catch (err: any) { showToast(err.message || '登录失败'); }
  });
}

function stopQrPoll() {
  if (state.qrTimer) { clearInterval(state.qrTimer); state.qrTimer = 0; }
}

function updateAccountModalVisibility() {
  const sel = document.getElementById('acctProvider') as HTMLSelectElement | null;
  if (!sel) return;
  const pid = sel.value;
  const setDisp = (id: string, show: boolean, mode = 'block') => {
    const el = document.getElementById(id);
    if (el) el.style.display = show ? mode : 'none';
  };
  setDisp('cookieSection', pid !== 'openai_api', 'flex');
  setDisp('openaiSection', pid === 'openai_api', 'flex');
  setDisp('xiaodouQrSection', pid === 'xiaodou');
  setDisp('harkOauthSection', pid === 'hark');
  setDisp('dotOauthSection', pid === 'dot');
}

function bindWorkbenchEvents() {
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(btn => {
    btn.onclick = () => { state.tab = btn.dataset.tab as NavTab; state.mobileShowList = false; render(); };
  });

  document.getElementById('openNotifyBtn')?.addEventListener('click', () => { state.modal = 'notify'; render(); });
  document.getElementById('openNotifyHeadBtn')?.addEventListener('click', () => { state.modal = 'notify'; render(); });
  document.getElementById('toggleThemeBtn')?.addEventListener('click', toggleGlassTheme);
  document.getElementById('toggleThemeHeadBtn')?.addEventListener('click', toggleGlassTheme);
  document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.me = { authenticated: false };
    render();
  });
  document.getElementById('toggleListBtn')?.addEventListener('click', () => {
    if (window.innerWidth <= 820) state.mobileShowList = !state.mobileShowList;
    else state.listCollapsed = !state.listCollapsed;
    render();
  });
  document.getElementById('closeMListBtn')?.addEventListener('click', () => {
    state.mobileShowList = false;
    render();
  });

  // Pointer-tracking glass sheen on admin cards
  document.querySelectorAll<HTMLElement>('.admin-card').forEach(card => {
    card.addEventListener('mousemove', e => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });

  document.querySelectorAll<HTMLElement>('[data-preview-pdf]').forEach(btn => {
    btn.onclick = () => {
      state.pdfPreviewUrl = btn.dataset.previewPdf || '';
      state.pdfPreviewTitle = btn.dataset.previewTitle || 'PDF 预览';
      state.modal = 'pdf';
      render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-save-msg-note]').forEach(btn => {
    btn.onclick = async () => {
      const m = getActiveChatMessages()[Number(btn.dataset.saveMsgNote)];
      if (!m) return;
      const res = await api<{ note: WebNote }>('/api/notes', { method: 'POST', body: JSON.stringify({ title: `收藏：${m.senderName || 'AI'}`, content: m.content }) });
      state.notes.unshift(res.note);
      showToast('已收藏到全局笔记本');
    };
  });
  document.querySelectorAll<HTMLElement>('[data-save-gmsg-note]').forEach(btn => {
    btn.onclick = async () => {
      const g = state.groups.find(x => x.id === state.activeGroupId);
      const m = g?.messages[Number(btn.dataset.saveGmsgNote)];
      if (!m) return;
      const res = await api<{ note: WebNote }>('/api/notes', { method: 'POST', body: JSON.stringify({ title: `群聊收藏：${m.senderName || 'AI'}`, content: m.content }) });
      state.notes.unshift(res.note);
      showToast('已收藏到全局笔记本');
    };
  });

  document.getElementById('chatFileInput')?.addEventListener('change', e => {
    const files = (e.target as HTMLInputElement).files;
    if (files && files.length > 0) readFilesAsAttachments(files);
  });
  document.querySelectorAll<HTMLElement>('[data-rm-att]').forEach(btn => {
    btn.onclick = () => { state.pendingAttachments.splice(Number(btn.dataset.rmAtt), 1); render(); };
  });
  const dropZone = document.getElementById('composerDropZone');
  dropZone?.addEventListener('dragover', e => { e.preventDefault(); });
  dropZone?.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files?.length) readFilesAsAttachments(e.dataTransfer.files); });
  const pasteHandler = (e: ClipboardEvent) => { if (e.clipboardData?.files?.length) { e.preventDefault(); readFilesAsAttachments(e.clipboardData.files); } };
  document.getElementById('chatInput')?.addEventListener('paste', pasteHandler as any);
  document.getElementById('groupInput')?.addEventListener('paste', pasteHandler as any);
  document.getElementById('openNotePickerBtn')?.addEventListener('click', () => { state.modal = 'notePicker'; render(); });

  const searchEl = document.getElementById('listSearchInput') as HTMLInputElement | null;
  searchEl?.addEventListener('input', () => {
    state.search = searchEl.value;
    if (state.searchTimer) window.clearTimeout(state.searchTimer);
    const q = state.search.trim();
    if (!q) {
      state.searchHits = [];
      render();
    } else {
      render();
      state.searchTimer = window.setTimeout(async () => {
        try {
          const res = await api<{ hits: typeof state.searchHits }>(`/api/chat/search?q=${encodeURIComponent(q)}`);
          if (state.search.trim() === q) {
            state.searchHits = res.hits || [];
            render();
            const el2 = document.getElementById('listSearchInput') as HTMLInputElement | null;
            if (el2) { el2.focus(); el2.setSelectionRange(el2.value.length, el2.value.length); }
          }
        } catch {}
      }, 240);
    }
    const el = document.getElementById('listSearchInput') as HTMLInputElement | null;
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  });

  document.querySelectorAll<HTMLElement>('[data-hit-id]').forEach(el => {
    el.onclick = async () => {
      const t = el.dataset.hitType;
      const id = el.dataset.hitId || '';
      state.mobileShowList = false;
      if (t === 'group') {
        state.tab = 'groups';
        state.activeGroupId = id;
        delete state.unreadCounts[`group:${id}`];
        render(); scrollChatBottom();
      } else {
        state.tab = 'chat';
        state.activeChatKey = id;
        delete state.unreadCounts[id];
        await loadChatHistory(id);
        render(); scrollChatBottom();
      }
    };
  });

  document.querySelectorAll<HTMLElement>('[data-chat-key]').forEach(el => {
    el.onclick = async () => {
      const k = el.dataset.chatKey || '';
      state.activeChatKey = k;
      delete state.unreadCounts[k];
      state.mobileShowList = false;
      await loadChatHistory(k);
      render(); scrollChatBottom();
    };
  });

  document.querySelectorAll<HTMLElement>('[data-approval-decision]').forEach(btn => {
    btn.onclick = () => {
      const dec = btn.dataset.approvalDecision || '';
      if (dec && state.activeChatKey) submitChatApproval(state.activeChatKey, dec);
    };
  });

  const runChatCompress = async () => {
    const key = state.activeChatKey;
    if (!key || state.compressingKey) return;
    state.compressingKey = key; render();
    showToast('正在生成结构化上下文压缩摘要…');
    try {
      const accountUuid = key.startsWith('auto:') ? undefined : key;
      const res = await api<{ message: ChatMessage }>('/api/chat/compress', {
        method: 'POST', body: JSON.stringify({ historyKey: key, accountUuid }),
      });
      if (res.message) {
        if (!state.chatCache[key]) state.chatCache[key] = [];
        state.chatCache[key].push(res.message);
      }
      showToast('上下文已压缩（原记录已保留）');
    } catch (e: any) { showToast(e.message); }
    finally { state.compressingKey = ''; render(); scrollChatBottom(); }
  };
  document.getElementById('compressChatBtn')?.addEventListener('click', runChatCompress);
  document.getElementById('suggestCompressChatBtn')?.addEventListener('click', runChatCompress);

  document.getElementById('newContextBtn')?.addEventListener('click', () => {
    const key = state.activeChatKey;
    if (!key) return;
    state.nextClearContext[key] = !state.nextClearContext[key];
    if (state.nextClearContext[key]) {
      if (!state.chatCache[key]) state.chatCache[key] = [];
      state.chatCache[key].push({
        id: 'sys-' + Date.now(),
        role: 'system',
        content: '下条消息将开启全新对话上下文',
        createdAtMs: Date.now(),
      });
      showToast('已就绪：发送下一条消息时将开启新对话');
    }
    render(); scrollChatBottom();
  });

  const sendChatHandler = () => {
    const inp = document.getElementById('chatInput') as HTMLTextAreaElement | null;
    if (!inp) return;
    const val = inp.value;
    if (!val.trim() && state.pendingAttachments.length === 0) return;
    inp.value = '';
    sendDirectChat(val);
  };
  document.getElementById('sendChatBtn')?.addEventListener('click', sendChatHandler);
  document.getElementById('stopChatBtn')?.addEventListener('click', () => {
    state.abortControllers.get(state.activeChatKey)?.abort();
  });
  document.getElementById('chatInput')?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChatHandler(); } });
  document.getElementById('clearChatBtn')?.addEventListener('click', async () => {
    if (!confirm('确认清空当前对话记录？')) return;
    await api(`/api/chat/history/${encodeURIComponent(state.activeChatKey)}`, { method: 'DELETE' });
    state.chatCache[state.activeChatKey] = [];
    delete state.chatPreviews[state.activeChatKey];
    render();
  });

  document.querySelectorAll<HTMLElement>('[data-group-id]').forEach(el => {
    el.onclick = () => {
      const gid = el.dataset.groupId || '';
      state.activeGroupId = gid;
      delete state.unreadCounts[`group:${gid}`];
      state.mobileShowList = false;
      render(); scrollChatBottom();
    };
  });
  const openNewGroup = () => { state.editingGroup = null; state.modal = 'group'; render(); };
  document.getElementById('newGroupBtn')?.addEventListener('click', openNewGroup);
  document.getElementById('emptyNewGroupBtn')?.addEventListener('click', openNewGroup);
  const runGroupCompress = async () => {
    const g = state.groups.find(x => x.id === state.activeGroupId);
    if (!g || state.compressingKey) return;
    const gKey = `group:${g.id}`;
    state.compressingKey = gKey; render();
    showToast('正在提炼群聊结构化压缩摘要…');
    try {
      const res = await api<{ message: ChatMessage }>(`/api/groups/${encodeURIComponent(g.id)}/compress`, { method: 'POST' });
      if (res.message) g.messages.push(res.message);
      showToast('群聊上下文已压缩（原记录已保留）');
    } catch (e: any) { showToast(e.message); }
    finally { state.compressingKey = ''; render(); scrollChatBottom(); }
  };
  document.getElementById('groupCompressBtn')?.addEventListener('click', runGroupCompress);
  document.getElementById('suggestCompressGroupBtn')?.addEventListener('click', runGroupCompress);

  document.getElementById('groupNewCtxBtn')?.addEventListener('click', async () => {
    const g = state.groups.find(x => x.id === state.activeGroupId);
    if (!g) return;
    try {
      const res = await api<{ message: ChatMessage }>(`/api/groups/${encodeURIComponent(g.id)}/new-context`, { method: 'POST' });
      if (res.message) g.messages.push(res.message);
      showToast('已开启新群聊上下文');
      render(); scrollChatBottom();
    } catch (e: any) { showToast(e.message); }
  });
  document.getElementById('editGroupBtn')?.addEventListener('click', () => { state.editingGroup = state.groups.find(g => g.id === state.activeGroupId) || null; state.modal = 'group'; render(); });
  document.getElementById('deleteGroupBtn')?.addEventListener('click', async () => {
    if (!confirm('确认删除该群聊？')) return;
    await api(`/api/groups/${encodeURIComponent(state.activeGroupId)}`, { method: 'DELETE' });
    state.activeGroupId = ''; await refreshAllData(); render();
  });
  document.getElementById('groupModeSelect')?.addEventListener('change', async e => {
    const g = state.groups.find(x => x.id === state.activeGroupId);
    if (!g) return;
    g.mode = (e.target as HTMLSelectElement).value;
    await api(`/api/groups/${encodeURIComponent(g.id)}`, { method: 'PUT', body: JSON.stringify({ name: g.name, mode: g.mode, maxRelayHops: g.maxRelayHops ?? 4, sharedContext: g.sharedContext, commanderUuid: g.commanderUuid, members: g.members }) });
    render();
  });
  document.querySelectorAll<HTMLElement>('[data-insert-mention]').forEach(btn => {
    btn.onclick = () => { const inp = document.getElementById('groupInput') as HTMLTextAreaElement | null; if (inp) { inp.value += btn.dataset.insertMention || ''; inp.focus(); } };
  });
  const sendGroupHandler = () => {
    const inp = document.getElementById('groupInput') as HTMLTextAreaElement | null;
    if (!inp) return;
    const val = inp.value;
    if (!val.trim() && state.pendingAttachments.length === 0) return;
    inp.value = '';
    sendGroupChat(val);
  };
  document.getElementById('sendGroupBtn')?.addEventListener('click', sendGroupHandler);
  document.getElementById('stopGroupBtn')?.addEventListener('click', () => {
    state.abortControllers.get(`group:${state.activeGroupId}`)?.abort();
  });
  document.getElementById('groupInput')?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendGroupHandler(); } });

  document.querySelectorAll<HTMLElement>('[data-note-id]').forEach(el => {
    el.onclick = () => { state.activeNoteId = el.dataset.noteId || ''; state.mobileShowList = false; render(); };
  });
  const createNewNote = async () => {
    const res = await api<{ note: WebNote }>('/api/notes', { method: 'POST', body: JSON.stringify({ title: '新笔记', content: '' }) });
    state.notes.unshift(res.note); state.activeNoteId = res.note.id; state.mobileShowList = false; render();
  };
  document.getElementById('newNoteBtn')?.addEventListener('click', createNewNote);
  document.getElementById('emptyNewNoteBtn')?.addEventListener('click', createNewNote);
  document.getElementById('saveNoteBtn')?.addEventListener('click', async () => {
    const n = state.notes.find(x => x.id === state.activeNoteId);
    if (!n) return;
    const title = (document.getElementById('noteTitleInput') as HTMLInputElement).value;
    const content = (document.getElementById('noteBodyInput') as HTMLTextAreaElement).value;
    await api(`/api/notes/${encodeURIComponent(n.id)}`, { method: 'PUT', body: JSON.stringify({ title, content, pinned: n.pinned, tags: n.tags }) });
    n.title = title; n.content = content; showToast('笔记已保存'); render();
  });
  document.getElementById('exportNoteBtn')?.addEventListener('click', () => {
    const n = state.notes.find(x => x.id === state.activeNoteId);
    if (!n) return;
    const blob = new Blob([`# ${n.title}\n\n${n.content}`], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${n.title || 'note'}.md`; a.click();
  });
  document.getElementById('deleteNoteBtn')?.addEventListener('click', async () => {
    if (!confirm('确认删除该笔记？')) return;
    await api(`/api/notes/${encodeURIComponent(state.activeNoteId)}`, { method: 'DELETE' });
    state.activeNoteId = ''; await refreshAllData(); render();
  });

  const openAddAcct = () => {
    stopQrPoll(); state.editingAccount = null;
    state.draftProviderId = 'dot'; state.draftAlias = ''; state.draftProxy = ''; state.draftCookie = ''; state.draftMobile = ''; state.smsError = '';
    state.qrImg = ''; state.qrToken = ''; state.harkAuthUrl = ''; state.dotOauthUrl = ''; state.pendingDotOauth = null;
    state.modal = 'account'; render();
  };
  document.getElementById('quickAddAccountBtn')?.addEventListener('click', openAddAcct);
  document.getElementById('openAddAccountBtn')?.addEventListener('click', openAddAcct);
  document.getElementById('emptyAddAccountBtn')?.addEventListener('click', openAddAcct);
  document.getElementById('checkProxiesBtn')?.addEventListener('click', async () => {
    if (state.checkingProxies) return;
    state.checkingProxies = true; render();
    showToast('正在并行测试所有账号代理延迟…');
    try {
      const res = await api<{ results: { uuid: string; ok: boolean; latencyMs: number; proxyUsed: string; error?: string }[] }>('/api/admin/accounts/check-proxies', { method: 'POST' });
      const map: typeof state.proxyResults = {};
      for (const r of (res.results || [])) map[r.uuid] = r;
      state.proxyResults = map;
      const okCnt = (res.results || []).filter(x => x.ok).length;
      showToast(`代理检测完成：${okCnt}/${(res.results || []).length} 可用`);
    } catch (e: any) { showToast(e.message); }
    finally { state.checkingProxies = false; render(); }
  });
  document.querySelectorAll<HTMLElement>('[data-move-acct]').forEach(btn => {
    btn.onclick = async () => {
      const uuid = btn.dataset.moveAcct || '';
      const dir = Number(btn.dataset.moveDir || '0');
      const idx = state.adminAccounts.findIndex(x => x.uuid === uuid);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= state.adminAccounts.length) return;
      const arr = [...state.adminAccounts];
      [arr[idx], arr[next]] = [arr[next], arr[idx]];
      state.adminAccounts = arr;
      render();
      try {
        await api('/api/admin/accounts/reorder', { method: 'POST', body: JSON.stringify({ uuids: arr.map(x => x.uuid) }) });
        await refreshAllData(); render();
      } catch (e: any) { showToast(e.message); }
    };
  });
  document.getElementById('openMaamImportBtn')?.addEventListener('click', () => { state.modal = 'maam'; render(); });
  document.getElementById('refreshAllBtn')?.addEventListener('click', async () => {
    showToast('正在批量刷新所有启用账号额度…');
    try { await api('/api/admin/accounts/refresh-all', { method: 'POST' }); await refreshAllData(); showToast('全部额度刷新完成'); render(); } catch (e: any) { showToast(e.message); }
  });
  document.querySelectorAll<HTMLElement>('[data-refresh-acct]').forEach(btn => {
    btn.onclick = async () => {
      showToast('正在校验登录态与额度…');
      try { await api(`/api/admin/accounts/${encodeURIComponent(btn.dataset.refreshAcct!)}/refresh`, { method: 'POST' }); await refreshAllData(); showToast('刷新完成'); render(); } catch (e: any) { showToast(e.message); }
    };
  });
  document.querySelectorAll<HTMLElement>('[data-sync-cue]').forEach(btn => {
    btn.onclick = async () => {
      try { const res = await api(`/api/admin/accounts/${encodeURIComponent(btn.dataset.syncCue!)}/sync-cue-agents`, { method: 'POST' }); await refreshAllData(); showToast(`已同步 ${(res.agents || []).length} 个官方 Agent`); render(); } catch (e: any) { showToast(e.message); }
    };
  });
  document.querySelectorAll<HTMLElement>('[data-edit-acct]').forEach(btn => {
    btn.onclick = () => {
      stopQrPoll();
      const found = state.adminAccounts.find(x => x.uuid === btn.dataset.editAcct) || null;
      state.editingAccount = found;
      state.draftProviderId = found?.providerId || 'dot';
      state.draftAlias = found?.alias || '';
      state.draftProxy = found?.proxyUrl || '';
      state.draftCookie = ''; state.draftMobile = ''; state.smsError = '';
      state.qrImg = ''; state.harkAuthUrl = ''; state.dotOauthUrl = ''; state.pendingDotOauth = null;
      state.modal = 'account'; render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-toggle-acct]').forEach(btn => {
    btn.onclick = async () => {
      const a = state.adminAccounts.find(x => x.uuid === btn.dataset.toggleAcct);
      if (!a) return;
      await api(`/api/admin/accounts/${encodeURIComponent(a.uuid)}`, { method: 'PUT', body: JSON.stringify({ enabled: !a.enabled }) });
      await refreshAllData(); render();
    };
  });
  document.querySelectorAll<HTMLElement>('[data-del-acct]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('确认删除该账号？')) return;
      await api(`/api/admin/accounts/${encodeURIComponent(btn.dataset.delAcct!)}`, { method: 'DELETE' });
      await refreshAllData(); render();
    };
  });

  document.getElementById('resetGroupPromptsBtn')?.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const def = state.defaultGroupPrompts;
    if (!def) return;
    (document.getElementById('gpParallel') as HTMLTextAreaElement).value = def.parallelHint;
    (document.getElementById('gpReview') as HTMLTextAreaElement).value = def.reviewHint;
    (document.getElementById('gpA2a') as HTMLTextAreaElement).value = def.a2aHint;
    (document.getElementById('gpCmdPlan') as HTMLTextAreaElement).value = def.commanderPlanHint;
    (document.getElementById('gpCmdSynth') as HTMLTextAreaElement).value = def.commanderSynthHint;
    showToast('已填充默认提示词，点击下方「保存全部设置」生效');
  });

  document.getElementById('saveSettingsBtn')?.addEventListener('click', async () => {
    const wlRaw = (document.getElementById('setBotWhitelist') as HTMLInputElement).value;
    const payload: WebSettings = {
      siteTitle: (document.getElementById('setSiteTitle') as HTMLInputElement).value.trim() || '叠号 Web',
      defaultProxyUrl: (document.getElementById('setDefaultProxy') as HTMLInputElement).value.trim() || undefined,
      autoApproveSafeTools: (document.getElementById('setAutoApprove') as HTMLInputElement).checked,
      allowUserGroups: (document.getElementById('setAllowUserGroups') as HTMLInputElement).checked,
      quotaRefreshIntervalMins: Number((document.getElementById('setQuotaInterval') as HTMLSelectElement).value || 30),
      allowAiNotes: (document.getElementById('setAllowAiNotes') as HTMLInputElement).checked,
      botWebhookEnabled: (document.getElementById('setBotEnabled') as HTMLInputElement).checked,
      botWebhookSecret: (document.getElementById('setBotSecret') as HTMLInputElement).value.trim(),
      botDefaultProvider: (document.getElementById('setBotProvider') as HTMLSelectElement).value,
      botWhitelist: wlRaw.split(',').map(s => s.trim()).filter(Boolean),
      groupPrompts: {
        parallelHint: (document.getElementById('gpParallel') as HTMLTextAreaElement)?.value.trim() || '',
        reviewHint: (document.getElementById('gpReview') as HTMLTextAreaElement)?.value.trim() || '',
        a2aHint: (document.getElementById('gpA2a') as HTMLTextAreaElement)?.value.trim() || '',
        commanderPlanHint: (document.getElementById('gpCmdPlan') as HTMLTextAreaElement)?.value.trim() || '',
        commanderSynthHint: (document.getElementById('gpCmdSynth') as HTMLTextAreaElement)?.value.trim() || '',
      },
    };
    await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
    state.settings = payload; document.title = payload.siteTitle;
    showToast('全部系统与通道设置已保存');
  });
  document.getElementById('openAddUserBtn')?.addEventListener('click', () => { state.editingUser = null; state.modal = 'user'; render(); });
  document.querySelectorAll<HTMLElement>('[data-edit-user]').forEach(btn => {
    btn.onclick = () => { state.editingUser = state.users.find(u => u.username === btn.dataset.editUser) || null; state.modal = 'user'; render(); };
  });
  document.querySelectorAll<HTMLElement>('[data-del-user]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm(`确认删除用户 ${btn.dataset.delUser}？`)) return;
      await api(`/api/admin/users/${encodeURIComponent(btn.dataset.delUser!)}`, { method: 'DELETE' });
      await refreshAllData(); render();
    };
  });

  const closeModal = () => { stopQrPoll(); state.modal = null; render(); };
  document.getElementById('closeModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn')?.addEventListener('click', closeModal);
  document.getElementById('modalBackdrop')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeModal();
  });

  if (state.modal === 'notify') {
    document.getElementById('testSoundBtn')?.addEventListener('click', () => {
      const pack = (document.getElementById('nfPack') as HTMLSelectElement).value as NotifyPrefs['soundPack'];
      const vol = Number((document.getElementById('nfVol') as HTMLInputElement).value) / 100;
      playNotifySound(pack, vol);
    });
    document.getElementById('saveNotifyBtn')?.addEventListener('click', async () => {
      const browserNotify = (document.getElementById('nfBrowser') as HTMLInputElement).checked;
      if (browserNotify && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
      state.notify = {
        soundEnabled: (document.getElementById('nfSound') as HTMLInputElement).checked,
        soundPack: (document.getElementById('nfPack') as HTMLSelectElement).value as NotifyPrefs['soundPack'],
        volume: Number((document.getElementById('nfVol') as HTMLInputElement).value) / 100,
        browserNotify,
      };
      localStorage.setItem('diehao_notify', JSON.stringify(state.notify));
      state.modal = null; showToast('提醒设置已保存'); render();
    });
  }

  if (state.modal === 'notePicker') {
    document.querySelectorAll<HTMLElement>('[data-pick-note]').forEach(btn => {
      btn.onclick = () => {
        const n = state.notes.find(x => x.id === btn.dataset.pickNote);
        state.modal = null; render();
        if (!n) return;
        const inp = (document.getElementById('chatInput') || document.getElementById('groupInput')) as HTMLTextAreaElement | null;
        if (inp) { inp.value = `${inp.value}${inp.value ? '\n\n' : ''}[引用笔记：${n.title}]\n${n.content}\n`; inp.focus(); }
      };
    });
  }

  if (state.modal === 'maam') {
    document.getElementById('runMaamImportBtn')?.addEventListener('click', async () => {
      const fi = document.getElementById('maamFileInput') as HTMLInputElement;
      const pass = (document.getElementById('maamPassphrase') as HTMLInputElement).value;
      if (!fi.files?.[0]) return showToast('请先选择 .maam 文件');
      if (!pass.trim()) return showToast('请输入同步口令');
      try {
        const text = await fi.files[0].text();
        const res = await api('/api/admin/import/maam', { method: 'POST', body: JSON.stringify({ bundleJson: text, passphrase: pass }) });
        const sm = res.summary;
        state.modal = null; await refreshAllData();
        showToast(`导入成功：新增 ${sm.addedAccounts} 号，更新 ${sm.updatedAccounts} 号，API ${sm.importedExternalApis} 个，笔记 ${sm.importedNotes} 篇`);
        render();
      } catch (e: any) { showToast(e.message); }
    });
  }

  if (state.modal === 'account') {
    updateAccountModalVisibility();
    const syncDrafts = () => {
      const pSel = document.getElementById('acctProvider') as HTMLSelectElement | null;
      if (pSel) state.draftProviderId = pSel.value;
      const al = document.getElementById('acctAlias') as HTMLInputElement | null;
      if (al) state.draftAlias = al.value;
      const px = document.getElementById('acctProxy') as HTMLInputElement | null;
      if (px) state.draftProxy = px.value;
      const ck = document.getElementById('acctCookie') as HTMLTextAreaElement | null;
      if (ck) state.draftCookie = ck.value;
      const mb = document.getElementById('xdSmsMobile') as HTMLInputElement | null;
      if (mb) state.draftMobile = mb.value;
    };
    document.getElementById('acctProvider')?.addEventListener('change', () => { syncDrafts(); updateAccountModalVisibility(); });
    document.getElementById('acctAlias')?.addEventListener('input', syncDrafts);
    document.getElementById('acctProxy')?.addEventListener('input', syncDrafts);
    document.getElementById('acctCookie')?.addEventListener('input', syncDrafts);
    document.getElementById('xdSmsMobile')?.addEventListener('input', syncDrafts);

    document.getElementById('startDotOauthBtn')?.addEventListener('click', async () => {
      syncDrafts();
      try { const res = await api('/api/admin/dot/oauth/start', { method: 'POST' }); state.dotOauthState = res.state; state.dotOauthUrl = res.authUrl; render(); } catch (e: any) { showToast(e.message); }
    });
    document.getElementById('exchangeDotBtn')?.addEventListener('click', async () => {
      syncDrafts();
      const callbackInput = (document.getElementById('dotCallbackInput') as HTMLInputElement)?.value.trim();
      if (!callbackInput) return showToast('请粘贴回调 URL');
      try {
        const proxyUrl = state.draftProxy.trim() || undefined;
        const res = await api('/api/admin/dot/oauth/exchange', { method: 'POST', body: JSON.stringify({ state: state.dotOauthState, callbackInput, proxyUrl }) });
        state.pendingDotOauth = res.dotOauth;
        if (!state.draftAlias && res.email) state.draftAlias = res.email;
        showToast(`Dot OAuth 成功 (${res.email || res.planType || 'ChatGPT'})`);
        render();
      } catch (e: any) { showToast(e.message); }
    });

    document.getElementById('sendXdSmsBtn')?.addEventListener('click', async () => {
      syncDrafts();
      state.smsError = '';
      const mobile = state.draftMobile.trim();
      if (!mobile) return showToast('请输入手机号');
      try {
        const proxyUrl = state.draftProxy.trim() || undefined;
        await api('/api/admin/xiaodou/sms/send', { method: 'POST', body: JSON.stringify({ mobile, proxyUrl }) });
        showToast('短信验证码已发送');
      } catch (e: any) { state.smsError = e.message; render(); showToast(e.message); }
    });
    document.getElementById('verifyXdSmsBtn')?.addEventListener('click', async () => {
      syncDrafts();
      state.smsError = '';
      const mobile = state.draftMobile.trim();
      const code = (document.getElementById('xdSmsCode') as HTMLInputElement)?.value.trim();
      if (!mobile || !code) return showToast('请输入手机号和验证码');
      try {
        const proxyUrl = state.draftProxy.trim() || undefined;
        const res = await api('/api/admin/xiaodou/sms/verify', { method: 'POST', body: JSON.stringify({ mobile, code, proxyUrl }) });
        state.draftCookie = res.cookieHeader || '';
        showToast('小豆短信登录成功，已填入 Cookie');
        render();
      } catch (e: any) { state.smsError = e.message; render(); showToast(e.message); }
    });

    document.getElementById('startXiaodouQrBtn')?.addEventListener('click', async () => {
      syncDrafts();
      stopQrPoll();
      try {
        const proxyUrl = state.draftProxy.trim() || undefined;
        const res = await api('/api/admin/xiaodou/qr/start', { method: 'POST', body: JSON.stringify({ proxyUrl }) });
        state.qrToken = res.token;
        state.qrImg = res.qrPngBase64?.startsWith('data:') ? res.qrPngBase64 : `data:image/png;base64,${res.qrPngBase64}`;
        state.qrStatus = '请使用豆包 / 抖音 App 扫码登录…';
        render();
        state.qrTimer = window.setInterval(async () => {
          try {
            const p = await api('/api/admin/xiaodou/qr/poll', { method: 'POST', body: JSON.stringify({ token: state.qrToken, proxyUrl }) });
            if (p.status === 'scanned') { state.qrStatus = '已扫码，请在手机上点击确认…'; render(); }
            else if (p.status === 'confirmed') {
              stopQrPoll(); state.qrStatus = '登录成功，已自动填入 Cookie'; state.draftCookie = p.cookieHeader || ''; render();
            } else if (p.status === 'expired' || p.status === 'failed') {
              stopQrPoll(); state.qrStatus = p.error || '二维码已过期'; render();
            }
          } catch {}
        }, 2200);
      } catch (e: any) { showToast(e.message); }
    });

    document.getElementById('startHarkOauthBtn')?.addEventListener('click', async () => {
      syncDrafts();
      try { const proxyUrl = state.draftProxy.trim() || undefined; const res = await api('/api/admin/hark/oauth/start', { method: 'POST', body: JSON.stringify({ proxyUrl }) }); state.harkNonce = res.nonce; state.harkAuthUrl = res.authUrl; render(); } catch (e: any) { showToast(e.message); }
    });
    document.getElementById('redeemHarkBtn')?.addEventListener('click', async () => {
      syncDrafts();
      const callbackUrl = (document.getElementById('harkCallbackInput') as HTMLInputElement)?.value.trim();
      if (!callbackUrl) return showToast('请粘贴回调链接');
      try {
        const proxyUrl = state.draftProxy.trim() || undefined;
        const res = await api('/api/admin/hark/oauth/redeem', { method: 'POST', body: JSON.stringify({ nonce: state.harkNonce, callbackUrl, proxyUrl }) });
        state.draftCookie = res.cookieHeader || '';
        showToast('Hark Cookie 换取成功，点击保存即可');
        render();
      } catch (e: any) { showToast(e.message); }
    });

    const normalizeCookieInput = (raw: string): string => {
      const s = raw.trim();
      if (!s) return '';
      if (/^curl\s+/i.test(s)) {
        const mB = s.match(/(?:^|\s)(?:-b|--cookie)\s+(['"])([\s\S]*?)\1/);
        if (mB?.[2]) return mB[2].trim();
        const mH = s.match(/(?:^|\s)-H\s+(['"])\s*cookie\s*:\s*([\s\S]*?)\1/i);
        if (mH?.[2]) return mH[2].trim();
      }
      return s.replace(/^cookie\s*:\s*/i, '').trim();
    };

    document.getElementById('saveAccountBtn')?.addEventListener('click', async () => {
      const providerId = (document.getElementById('acctProvider') as HTMLSelectElement).value;
      const alias = (document.getElementById('acctAlias') as HTMLInputElement).value.trim();
      const cookieHeader = normalizeCookieInput((document.getElementById('acctCookie') as HTMLTextAreaElement)?.value || '');
      const baseUrl = (document.getElementById('acctBaseUrl') as HTMLInputElement)?.value.trim() || '';
      const apiKey = (document.getElementById('acctApiKey') as HTMLInputElement)?.value.trim() || '';
      const model = (document.getElementById('acctModel') as HTMLInputElement)?.value.trim() || '';
      const systemPrompt = (document.getElementById('acctSysPrompt') as HTMLTextAreaElement)?.value || '';
      const proxyUrl = (document.getElementById('acctProxy') as HTMLInputElement)?.value.trim() || '';
      try {
        const body: any = { providerId, alias, cookieHeader, baseUrl, apiKey, model, systemPrompt, proxyUrl };
        if (state.pendingDotOauth) body.dotOauth = state.pendingDotOauth;
        if (state.editingAccount) await api(`/api/admin/accounts/${encodeURIComponent(state.editingAccount.uuid)}`, { method: 'PUT', body: JSON.stringify(body) });
        else await api('/api/admin/accounts', { method: 'POST', body: JSON.stringify(body) });
        stopQrPoll(); state.modal = null; await refreshAllData(); showToast('账号已保存'); render();
      } catch (e: any) { showToast(e.message); }
    });
  }

  if (state.modal === 'group') {
    const setCardSelected = (card: HTMLElement, on: boolean) => {
      const chk = card.querySelector<HTMLInputElement>('.grp-member-chk');
      if (chk) chk.checked = on;
      card.classList.toggle('selected', on);
    };
    document.querySelectorAll<HTMLElement>('[data-pick-card]').forEach(card => {
      card.onclick = (e) => {
        if ((e.target as HTMLElement).closest('.grp-pick-extra')) return;
        const chk = card.querySelector<HTMLInputElement>('.grp-member-chk');
        setCardSelected(card, !chk?.checked);
      };
    });
    document.getElementById('grpSelOnlineBtn')?.addEventListener('click', () => {
      let cnt = 0;
      document.querySelectorAll<HTMLElement>('[data-pick-card]').forEach(card => {
        const isOnline = card.dataset.online === '1';
        setCardSelected(card, isOnline);
        if (isOnline) cnt++;
      });
      if (cnt === 0) showToast('当前没有已在线的账号，可先去账号池点刷额度');
    });
    document.getElementById('grpSelAllBtn')?.addEventListener('click', () => {
      document.querySelectorAll<HTMLElement>('[data-pick-card]').forEach(card => setCardSelected(card, true));
    });
    document.getElementById('grpSelNoneBtn')?.addEventListener('click', () => {
      document.querySelectorAll<HTMLElement>('[data-pick-card]').forEach(card => setCardSelected(card, false));
    });

    document.getElementById('saveGroupBtn')?.addEventListener('click', async () => {
      const name = (document.getElementById('grpName') as HTMLInputElement).value.trim();
      const mode = (document.getElementById('grpMode') as HTMLSelectElement).value;
      const maxRelayHops = Number((document.getElementById('grpMaxHops') as HTMLSelectElement)?.value || 4);
      const sharedContext = (document.getElementById('grpContext') as HTMLTextAreaElement).value;
      const commanderUuid = (document.querySelector<HTMLInputElement>('input[name="grpCommander"]:checked'))?.value || undefined;
      const members: WebGroupMember[] = Array.from(document.querySelectorAll<HTMLInputElement>('.grp-member-chk:checked')).map(chk => {
        const roleInp = document.querySelector<HTMLInputElement>(`.grp-member-role[data-role-for="${chk.value}"]`);
        return { accountUuid: chk.value, rolePrompt: roleInp?.value.trim() || '' };
      });
      if (!name) return showToast('请填写群聊名称');
      if (members.length === 0) return showToast('请至少选择一个 AI 成员');
      try {
        const payload = { name, mode, maxRelayHops, sharedContext, commanderUuid, members };
        if (state.editingGroup) await api(`/api/groups/${encodeURIComponent(state.editingGroup.id)}`, { method: 'PUT', body: JSON.stringify(payload) });
        else { const res = await api<{ group: WebGroup }>('/api/groups', { method: 'POST', body: JSON.stringify(payload) }); state.activeGroupId = res.group.id; }
        state.modal = null; await refreshAllData(); render();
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
        await api('/api/admin/users', { method: 'POST', body: JSON.stringify({ username, password: password || undefined, role, note, enabled }) });
        state.modal = null; await refreshAllData(); showToast('用户已保存'); render();
      } catch (e: any) { showToast(e.message); }
    });
  }
}

bootstrap();
