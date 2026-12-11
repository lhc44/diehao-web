use crate::auth::{hash_password, now_ms, AuthConfig, StoredUser, UserRole};
use crate::platform::ImportedCookieSpec;
use crate::protocol_dot::DotOAuthCredentials;
use crate::protocol_hark::HarkPkceStart;
use crate::storage::{CueAgentProfile, GroupMediaAttachment, QuotaDetail};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebAccount {
  pub uuid: String,
  pub provider_id: String, // "muse" | "hark" | "cue" | "xiaodou" | "dot" | "openai_api"
  pub alias: String,
  #[serde(default = "default_true")]
  pub enabled: bool,
  #[serde(default)]
  pub cookie_header: String,
  #[serde(default)]
  pub dot_oauth: Option<DotOAuthCredentials>,
  #[serde(default)]
  pub base_url: String,
  #[serde(default)]
  pub api_key: String,
  #[serde(default)]
  pub model: String,
  #[serde(default)]
  pub system_prompt: String,
  #[serde(default)]
  pub proxy_url: Option<String>,
  #[serde(default)]
  pub timezone: Option<String>,
  #[serde(default)]
  pub email: Option<String>,
  #[serde(default)]
  pub online_status: String, // "online" | "needs_auth" | "error" | "unknown"
  #[serde(default)]
  pub last_error: Option<String>,
  #[serde(default)]
  pub quota_text: Option<String>,
  #[serde(default)]
  pub quota_percent: Option<f64>,
  #[serde(default)]
  pub quota_detail: Option<QuotaDetail>,
  #[serde(default)]
  pub cue_agents: Vec<CueAgentProfile>,
  #[serde(default)]
  pub bound_thread_url: Option<String>,
  #[serde(default)]
  pub last_checked_ms: i64,
  #[serde(default)]
  pub created_at_ms: i64,
}

fn default_true() -> bool {
  true
}

pub fn provider_display_name(provider_id: &str) -> &'static str {
  match provider_id {
    "muse" => "Muse · Meta",
    "hark" => "Hark",
    "cue" => "Cue",
    "xiaodou" => "小豆 · 豆包",
    "dot" => "ChatGPT · Dot",
    "openai_api" => "OpenAI 兼容 API",
    _ => "自定义渠道",
  }
}

/// Strictly sanitized account view returned to non-admin authorized users.
/// NEVER exposes cookies, API keys, proxy URLs, emails, or upstream base URLs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicAccountView {
  pub uuid: String,
  pub provider_id: String,
  pub provider_name: String,
  pub alias: String,
  pub enabled: bool,
  pub is_external: bool,
  pub model: Option<String>,
  pub online_status: String,
  pub quota_text: Option<String>,
  pub quota_percent: Option<f64>,
  pub quota_detail: Option<QuotaDetail>,
  pub cue_agents: Vec<CueAgentProfile>,
}

impl From<&WebAccount> for PublicAccountView {
  fn from(a: &WebAccount) -> Self {
    let is_ext = a.provider_id == "openai_api";
    Self {
      uuid: a.uuid.clone(),
      provider_id: a.provider_id.clone(),
      provider_name: provider_display_name(&a.provider_id).to_string(),
      alias: a.alias.clone(),
      enabled: a.enabled,
      is_external: is_ext,
      model: if is_ext && !a.model.is_empty() {
        Some(a.model.clone())
      } else {
        None
      },
      online_status: if a.online_status.is_empty() {
        "unknown".to_string()
      } else {
        a.online_status.clone()
      },
      quota_text: a.quota_text.clone(),
      quota_percent: a.quota_percent,
      quota_detail: a.quota_detail.clone(),
      cue_agents: a.cue_agents.clone(),
    }
  }
}

/// Admin-only account view. Includes metadata and credential presence,
/// while masking raw secrets unless explicitly replaced.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminAccountView {
  pub uuid: String,
  pub provider_id: String,
  pub provider_name: String,
  pub alias: String,
  pub enabled: bool,
  pub has_cookie: bool,
  pub has_dot_oauth: bool,
  pub has_api_key: bool,
  pub base_url: String,
  pub model: String,
  pub system_prompt: String,
  pub proxy_url: Option<String>,
  pub timezone: Option<String>,
  pub email: Option<String>,
  pub online_status: String,
  pub last_error: Option<String>,
  pub quota_text: Option<String>,
  pub quota_percent: Option<f64>,
  pub quota_detail: Option<QuotaDetail>,
  pub cue_agents: Vec<CueAgentProfile>,
  pub last_checked_ms: i64,
  pub created_at_ms: i64,
}

impl From<&WebAccount> for AdminAccountView {
  fn from(a: &WebAccount) -> Self {
    Self {
      uuid: a.uuid.clone(),
      provider_id: a.provider_id.clone(),
      provider_name: provider_display_name(&a.provider_id).to_string(),
      alias: a.alias.clone(),
      enabled: a.enabled,
      has_cookie: !a.cookie_header.trim().is_empty(),
      has_dot_oauth: a.dot_oauth.is_some(),
      has_api_key: !a.api_key.trim().is_empty(),
      base_url: a.base_url.clone(),
      model: a.model.clone(),
      system_prompt: a.system_prompt.clone(),
      proxy_url: a.proxy_url.clone(),
      timezone: a.timezone.clone(),
      email: a.email.clone(),
      online_status: if a.online_status.is_empty() {
        "unknown".to_string()
      } else {
        a.online_status.clone()
      },
      last_error: a.last_error.clone(),
      quota_text: a.quota_text.clone(),
      quota_percent: a.quota_percent,
      quota_detail: a.quota_detail.clone(),
      cue_agents: a.cue_agents.clone(),
      last_checked_ms: a.last_checked_ms,
      created_at_ms: a.created_at_ms,
    }
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupPromptTemplates {
  #[serde(default)]
  pub parallel_hint: String,
  #[serde(default)]
  pub review_hint: String,
  #[serde(default)]
  pub a2a_hint: String,
  #[serde(default)]
  pub commander_plan_hint: String,
  #[serde(default)]
  pub commander_synth_hint: String,
}

impl Default for GroupPromptTemplates {
  fn default() -> Self {
    Self {
      parallel_hint: "请结合群聊背景和你的角色设定，独立给出清晰、直接、有价值的回复，避免客套废话。".to_string(),
      review_hint: "请先审视前序成员的观点，指出潜在遗漏、风险或错误，再补充更优方案；若你是最后一位，请综合前序观点给出清晰收口结论。".to_string(),
      a2a_hint: "请在承接前序成员产出成果的基础上继续向下一阶段推进，不要重复已完成内容；若你是最后一位，请整合产出最终交付结果。".to_string(),
      commander_plan_hint: "作为指挥官，请把任务精准拆解为可并行的子任务，用 `@成员名: 具体任务` 逐行派发；若用户只是简单打招呼，请直接简短回复，不要派活。".to_string(),
      commander_synth_hint: "作为指挥官，请结合群共享背景与各成员回传结果，去伪存真、明确标注失败或缺失项，输出结构化的最终交付结论。".to_string(),
    }
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSettings {
  #[serde(default = "default_site_title")]
  pub site_title: String,
  #[serde(default)]
  pub default_proxy_url: Option<String>,
  #[serde(default = "default_true")]
  pub auto_approve_safe_tools: bool,
  #[serde(default = "default_true")]
  pub allow_user_groups: bool,
  #[serde(default = "default_quota_interval")]
  pub quota_refresh_interval_mins: u64,
  #[serde(default = "default_true")]
  pub allow_ai_notes: bool,
  #[serde(default)]
  pub bot_webhook_enabled: bool,
  #[serde(default)]
  pub bot_webhook_secret: String,
  #[serde(default)]
  pub bot_default_provider: String,
  #[serde(default)]
  pub bot_whitelist: Vec<String>,
  #[serde(default)]
  pub group_prompts: GroupPromptTemplates,
}

fn default_quota_interval() -> u64 {
  30
}

fn default_site_title() -> String {
  "叠号 Web · 多 AI 协同工作台".to_string()
}

impl Default for WebSettings {
  fn default() -> Self {
    let env_proxy = std::env::var("DEFAULT_OUTBOUND_PROXY")
      .ok()
      .or_else(|| std::env::var("HTTPS_PROXY").ok())
      .or_else(|| std::env::var("HTTP_PROXY").ok())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    Self {
      site_title: default_site_title(),
      default_proxy_url: env_proxy,
      auto_approve_safe_tools: true,
      allow_user_groups: true,
      quota_refresh_interval_mins: default_quota_interval(),
      allow_ai_notes: true,
      bot_webhook_enabled: false,
      bot_webhook_secret: String::new(),
      bot_default_provider: "dot".to_string(),
      bot_whitelist: vec![],
      group_prompts: GroupPromptTemplates::default(),
    }
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
  pub id: String,
  pub role: String, // "user" | "assistant" | "system"
  pub content: String,
  #[serde(default)]
  pub sender_name: Option<String>,
  #[serde(default)]
  pub provider_id: Option<String>,
  #[serde(default)]
  pub account_uuid: Option<String>,
  #[serde(default)]
  pub media: Vec<GroupMediaAttachment>,
  #[serde(default)]
  pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebGroupMember {
  pub account_uuid: String,
  #[serde(default)]
  pub role_prompt: String,
  #[serde(default)]
  pub cue_agent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebGroup {
  pub id: String,
  pub owner: String,
  pub name: String,
  #[serde(default = "default_group_mode")]
  pub mode: String, // "parallel" | "review" | "a2a" | "commander"
  #[serde(default = "default_relay_hops")]
  pub max_relay_hops: u8,
  #[serde(default)]
  pub shared_context: String,
  #[serde(default)]
  pub commander_uuid: Option<String>,
  #[serde(default)]
  pub members: Vec<WebGroupMember>,
  #[serde(default)]
  pub messages: Vec<ChatMessage>,
  #[serde(default)]
  pub created_at_ms: i64,
  #[serde(default)]
  pub updated_at_ms: i64,
}

fn default_group_mode() -> String {
  "parallel".to_string()
}

fn default_relay_hops() -> u8 {
  4
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebNote {
  pub id: String,
  pub owner: String,
  pub title: String,
  pub content: String,
  #[serde(default)]
  pub pinned: bool,
  #[serde(default)]
  pub tags: Vec<String>,
  #[serde(default)]
  pub updated_at_ms: i64,
}

#[derive(Clone)]
pub struct AppState {
  pub data_dir: PathBuf,
  pub auth: AuthConfig,
  pub users: Arc<RwLock<HashMap<String, StoredUser>>>,
  pub accounts: Arc<RwLock<Vec<WebAccount>>>,
  pub settings: Arc<RwLock<WebSettings>>,
  pub groups: Arc<RwLock<Vec<WebGroup>>>,
  pub notes: Arc<RwLock<Vec<WebNote>>>,
  pub hark_oauth_pending: Arc<RwLock<HashMap<String, HarkPkceStart>>>,
  pub xiaodou_sms_pending: Arc<RwLock<HashMap<String, Vec<ImportedCookieSpec>>>>,
  pub dot_oauth_pending: Arc<RwLock<HashMap<String, (String, String)>>>,
}

impl AppState {
  pub fn init(data_dir: PathBuf) -> Self {
    let _ = fs::create_dir_all(&data_dir);
    let _ = fs::create_dir_all(data_dir.join("chats"));
    let auth = AuthConfig::load_or_create(&data_dir);

    let users_map = load_or_seed_users(&data_dir);
    let accounts: Vec<WebAccount> = load_json_or_default(&data_dir.join("accounts.json"));
    let settings: WebSettings = load_json_or_default(&data_dir.join("settings.json"));
    let groups: Vec<WebGroup> = load_json_or_default(&data_dir.join("groups.json"));
    let notes: Vec<WebNote> = load_json_or_default(&data_dir.join("notes.json"));

    Self {
      data_dir,
      auth,
      users: Arc::new(RwLock::new(users_map)),
      accounts: Arc::new(RwLock::new(accounts)),
      settings: Arc::new(RwLock::new(settings)),
      groups: Arc::new(RwLock::new(groups)),
      notes: Arc::new(RwLock::new(notes)),
      hark_oauth_pending: Arc::new(RwLock::new(HashMap::new())),
      xiaodou_sms_pending: Arc::new(RwLock::new(HashMap::new())),
      dot_oauth_pending: Arc::new(RwLock::new(HashMap::new())),
    }
  }

  pub async fn save_users(&self) -> Result<(), String> {
    let guard = self.users.read().await;
    save_json_atomic(&self.data_dir.join("users.json"), &*guard, true)
  }

  pub async fn save_accounts(&self) -> Result<(), String> {
    let guard = self.accounts.read().await;
    save_json_atomic(&self.data_dir.join("accounts.json"), &*guard, true)
  }

  pub async fn save_settings(&self) -> Result<(), String> {
    let guard = self.settings.read().await;
    save_json_atomic(&self.data_dir.join("settings.json"), &*guard, true)
  }

  pub async fn save_groups(&self) -> Result<(), String> {
    let guard = self.groups.read().await;
    save_json_atomic(&self.data_dir.join("groups.json"), &*guard, false)
  }

  pub async fn save_notes(&self) -> Result<(), String> {
    let guard = self.notes.read().await;
    save_json_atomic(&self.data_dir.join("notes.json"), &*guard, false)
  }

  pub fn chat_history_path(&self, username: &str, target_id: &str) -> PathBuf {
    let safe_user: String = username
      .chars()
      .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
      .collect();
    let safe_target: String = target_id
      .chars()
      .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
      .collect();
    let dir = self.data_dir.join("chats").join(safe_user);
    let _ = fs::create_dir_all(&dir);
    dir.join(format!("{safe_target}.json"))
  }

  pub fn load_chat_history(&self, username: &str, target_id: &str) -> Vec<ChatMessage> {
    load_json_or_default(&self.chat_history_path(username, target_id))
  }

  pub fn save_chat_history(
    &self,
    username: &str,
    target_id: &str,
    msgs: &[ChatMessage],
  ) -> Result<(), String> {
    let trimmed = if msgs.len() > 200 {
      &msgs[msgs.len() - 200..]
    } else {
      msgs
    };
    save_json_atomic(&self.chat_history_path(username, target_id), trimmed, false)
  }

  pub async fn effective_proxy_url(&self, account: &WebAccount) -> Option<url::Url> {
    let raw = account
      .proxy_url
      .as_deref()
      .map(str::trim)
      .filter(|s| !s.is_empty())
      .map(|s| s.to_string())
      .or_else(|| None);
    let candidate = if raw.is_some() {
      raw
    } else {
      self
        .settings
        .read()
        .await
        .default_proxy_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
    };
    candidate.and_then(|s| url::Url::parse(&s).ok())
  }
}

fn load_or_seed_users(data_dir: &Path) -> HashMap<String, StoredUser> {
  let path = data_dir.join("users.json");
  if path.exists() {
    if let Ok(raw) = fs::read_to_string(&path) {
      if let Ok(map) = serde_json::from_str::<HashMap<String, StoredUser>>(&raw) {
        if !map.is_empty() {
          return map;
        }
      }
    }
  }
  let admin_user = std::env::var("ADMIN_USER")
    .ok()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .unwrap_or_else(|| "admin".to_string());
  let admin_pass = std::env::var("ADMIN_PASS")
    .ok()
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .unwrap_or_else(|| "admin123456".to_string());

  let mut map = HashMap::new();
  map.insert(
    admin_user.clone(),
    StoredUser {
      username: admin_user,
      password_hash: hash_password(&admin_pass),
      role: UserRole::Admin,
      note: "默认管理员".to_string(),
      enabled: true,
      created_at_ms: now_ms(),
    },
  );
  let _ = save_json_atomic(&path, &map, true);
  map
}

fn load_json_or_default<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
  fs::read_to_string(path)
    .ok()
    .and_then(|s| serde_json::from_str(&s).ok())
    .unwrap_or_default()
}

fn save_json_atomic<T: Serialize + ?Sized>(
  path: &Path,
  value: &T,
  secret_mode: bool,
) -> Result<(), String> {
  if let Some(parent) = path.parent() {
    fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
  }
  let tmp = path.with_extension("json.tmp");
  let body = serde_json::to_string_pretty(value).map_err(|e| format!("序列化失败: {e}"))?;
  fs::write(&tmp, body).map_err(|e| format!("写入失败: {e}"))?;
  #[cfg(unix)]
  if secret_mode {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
  }
  fs::rename(&tmp, path).map_err(|e| format!("原子落盘失败: {e}"))?;
  Ok(())
}
