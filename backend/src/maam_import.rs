use crate::auth::now_ms;
use crate::platform::ImportedCookieSpec;
use crate::protocol_dot::DotOAuthCredentials;
use crate::state::{provider_display_name, AppState, WebAccount, WebNote};
use crate::storage::{AccountRecord, ExternalAgentKind, ExternalAgentRecord, NoteRecord};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use pbkdf2::pbkdf2_hmac;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::collections::BTreeMap;
use uuid::Uuid;

const SYNC_BUNDLE_MAGIC: &str = "MAAM_SYNC";
const SYNC_BUNDLE_VERSION: u32 = 1;
const MAX_SYNC_BODY_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptedSyncEnvelope {
  magic: String,
  version: u32,
  kdf: String,
  iterations: u32,
  cipher: String,
  salt_b64: String,
  nonce_b64: String,
  ciphertext_b64: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MaamBundlePayload {
  #[serde(default)]
  accounts: Vec<AccountRecord>,
  #[serde(default)]
  account_cookies: BTreeMap<String, Vec<ImportedCookieSpec>>,
  #[serde(default)]
  dot_oauth_credentials: BTreeMap<String, DotOAuthCredentials>,
  #[serde(default)]
  external_agents: Vec<ExternalAgentRecord>,
  #[serde(default)]
  notes: Vec<NoteRecord>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MaamImportResult {
  pub added_accounts: usize,
  pub updated_accounts: usize,
  pub imported_external_apis: usize,
  pub imported_notes: usize,
}

pub async fn import_maam_backup(
  state: &AppState,
  owner_username: &str,
  bundle_json: &str,
  passphrase: &str,
) -> Result<MaamImportResult, String> {
  let pass = passphrase.trim();
  if pass.is_empty() {
    return Err("请输入 .maam 同步口令".to_string());
  }
  let trimmed = bundle_json.trim();
  if trimmed.is_empty() {
    return Err("备份文件内容不能为空".to_string());
  }
  if trimmed.len() > MAX_SYNC_BODY_BYTES {
    return Err("备份文件过大（上限 16MB）".to_string());
  }
  let env: EncryptedSyncEnvelope = serde_json::from_str(trimmed)
    .map_err(|_| "备份格式无效，请确认上传的是叠号 .maam 加密文件".to_string())?;
  if env.magic != SYNC_BUNDLE_MAGIC || env.version != SYNC_BUNDLE_VERSION {
    return Err("不支持的 .maam 备份版本".to_string());
  }
  if env.cipher != "aes-256-gcm" || env.kdf != "pbkdf2-sha256" {
    return Err("不支持的加密算法".to_string());
  }
  if !(10_000..=1_000_000).contains(&env.iterations) {
    return Err("加密迭代参数无效".to_string());
  }

  let salt = B64
    .decode(env.salt_b64.trim())
    .map_err(|_| "备份数据损坏（salt）".to_string())?;
  let nonce_bytes = B64
    .decode(env.nonce_b64.trim())
    .map_err(|_| "备份数据损坏（nonce）".to_string())?;
  let ciphertext = B64
    .decode(env.ciphertext_b64.trim())
    .map_err(|_| "备份数据损坏（ciphertext）".to_string())?;
  if nonce_bytes.len() != 12 {
    return Err("备份 nonce 长度无效".to_string());
  }

  let mut key = [0u8; 32];
  pbkdf2_hmac::<Sha256>(pass.as_bytes(), &salt, env.iterations, &mut key);
  let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "初始化解密器失败".to_string())?;
  let plaintext = cipher
    .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
    .map_err(|_| "口令错误或 .maam 文件已损坏".to_string())?;

  let payload: MaamBundlePayload = serde_json::from_slice(&plaintext)
    .map_err(|e| format!("解密成功但解析备份内容失败: {e}"))?;

  let mut added_accounts = 0usize;
  let mut updated_accounts = 0usize;
  let mut imported_external_apis = 0usize;
  let mut imported_notes = 0usize;

  {
    let mut accounts = state.accounts.write().await;
    for rec in payload.accounts {
      let pid = rec.provider_id.as_str().to_string();
      if !matches!(pid.as_str(), "muse" | "hark" | "cue" | "xiaodou" | "dot") {
        continue;
      }
      let key_pair = format!("{}:{}", pid, rec.uuid);
      let cookie_header = payload
        .account_cookies
        .get(&key_pair)
        .or_else(|| payload.account_cookies.get(&rec.uuid))
        .map(|specs| {
          specs
            .iter()
            .map(|c| format!("{}={}", c.name, c.value))
            .collect::<Vec<_>>()
            .join("; ")
        })
        .unwrap_or_default();
      let dot_oauth = payload
        .dot_oauth_credentials
        .get(&key_pair)
        .or_else(|| payload.dot_oauth_credentials.get(&rec.uuid))
        .cloned();

      if let Some(existing) = accounts.iter_mut().find(|a| a.uuid == rec.uuid) {
        if !cookie_header.is_empty() {
          existing.cookie_header = cookie_header;
        }
        if dot_oauth.is_some() {
          existing.dot_oauth = dot_oauth;
        }
        if !rec.alias.trim().is_empty() {
          existing.alias = rec.alias;
        }
        if rec.proxy_url.is_some() {
          existing.proxy_url = rec.proxy_url;
        }
        updated_accounts += 1;
      } else {
        accounts.push(WebAccount {
          uuid: rec.uuid,
          provider_id: pid.clone(),
          alias: if rec.alias.trim().is_empty() {
            format!("{} 账号", provider_display_name(&pid))
          } else {
            rec.alias
          },
          enabled: true,
          cookie_header,
          dot_oauth,
          base_url: String::new(),
          api_key: String::new(),
          model: String::new(),
          system_prompt: String::new(),
          proxy_url: rec.proxy_url,
          timezone: rec.timezone,
          email: None,
          online_status: "unknown".to_string(),
          last_error: None,
          quota_text: rec.quota_text,
          quota_percent: rec.quota_percent.map(|p| p as f64),
          quota_detail: rec.quota_detail,
          cue_agents: rec.cue_agents,
          bound_thread_url: None,
          last_checked_ms: 0,
          created_at_ms: now_ms(),
        });
        added_accounts += 1;
      }
    }

    for ext in payload.external_agents {
      if ext.kind != ExternalAgentKind::OpenaiApi {
        continue;
      }
      if accounts.iter().any(|a| a.uuid == ext.id) {
        continue;
      }
      accounts.push(WebAccount {
        uuid: if ext.id.is_empty() {
          Uuid::new_v4().to_string()
        } else {
          ext.id
        },
        provider_id: "openai_api".to_string(),
        alias: if ext.name.trim().is_empty() {
          ext.model.clone()
        } else {
          ext.name
        },
        enabled: true,
        cookie_header: String::new(),
        dot_oauth: None,
        base_url: ext.base_url,
        api_key: ext.api_key,
        model: ext.model,
        system_prompt: String::new(),
        proxy_url: None,
        timezone: None,
        email: None,
        online_status: "online".to_string(),
        last_error: None,
        quota_text: Some("API 就绪".to_string()),
        quota_percent: Some(100.0),
        quota_detail: None,
        cue_agents: vec![],
        bound_thread_url: None,
        last_checked_ms: now_ms(),
        created_at_ms: now_ms(),
      });
      imported_external_apis += 1;
    }
  }
  state.save_accounts().await?;

  if !payload.notes.is_empty() {
    let mut notes = state.notes.write().await;
    for n in payload.notes {
      if notes.iter().any(|x| x.id == n.id) {
        continue;
      }
      notes.push(WebNote {
        id: n.id,
        owner: owner_username.to_string(),
        title: n.title,
        content: n.content,
        pinned: n.pinned,
        tags: n.tags,
        updated_at_ms: now_ms(),
      });
      imported_notes += 1;
    }
    drop(notes);
    let _ = state.save_notes().await;
  }

  Ok(MaamImportResult {
    added_accounts,
    updated_accounts,
    imported_external_apis,
    imported_notes,
  })
}
