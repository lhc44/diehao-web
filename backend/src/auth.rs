use axum::http::HeaderMap;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use pbkdf2::pbkdf2_hmac;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

type HmacSha256 = Hmac<Sha256>;

pub const SESSION_COOKIE_NAME: &str = "diehao_web_session";
const SESSION_TTL_SECS: u64 = 30 * 24 * 3600;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UserRole {
  Admin,
  User,
}

impl UserRole {
  pub fn is_admin(self) -> bool {
    matches!(self, UserRole::Admin)
  }

  pub fn from_str_lossy(s: &str) -> Self {
    if s.trim().eq_ignore_ascii_case("admin") {
      UserRole::Admin
    } else {
      UserRole::User
    }
  }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUser {
  pub username: String,
  pub role: UserRole,
  pub auth_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredUser {
  pub username: String,
  pub password_hash: String,
  pub role: UserRole,
  #[serde(default)]
  pub note: String,
  #[serde(default = "default_true")]
  pub enabled: bool,
  #[serde(default)]
  pub created_at_ms: i64,
}

fn default_true() -> bool {
  true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicUserInfo {
  pub username: String,
  pub role: UserRole,
  pub note: String,
  pub enabled: bool,
  pub created_at_ms: i64,
}

impl From<&StoredUser> for PublicUserInfo {
  fn from(u: &StoredUser) -> Self {
    Self {
      username: u.username.clone(),
      role: u.role,
      note: u.note.clone(),
      enabled: u.enabled,
      created_at_ms: u.created_at_ms,
    }
  }
}

#[derive(Debug, Clone)]
pub struct AuthConfig {
  pub trust_proxy_sso: bool,
  pub sso_proxy_secret: String,
  pub session_secret: Vec<u8>,
}

impl AuthConfig {
  pub fn load_or_create(data_dir: &Path) -> Self {
    let trust_proxy_sso = matches!(
      std::env::var("TRUST_PROXY_SSO")
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase()
        .as_str(),
      "1" | "true" | "yes"
    );
    let sso_proxy_secret = std::env::var("SSO_PROXY_SECRET").unwrap_or_default();

    let secret_path = data_dir.join(".session_secret");
    let session_secret = if let Ok(raw) = fs::read_to_string(&secret_path) {
      let trimmed = raw.trim();
      if trimmed.len() >= 32 {
        trimmed.as_bytes().to_vec()
      } else {
        generate_and_save_secret(&secret_path)
      }
    } else {
      generate_and_save_secret(&secret_path)
    };

    Self {
      trust_proxy_sso,
      sso_proxy_secret,
      session_secret,
    }
  }
}

fn generate_and_save_secret(path: &Path) -> Vec<u8> {
  let mut buf = [0u8; 32];
  rand::thread_rng().fill_bytes(&mut buf);
  let hex = hex_encode(&buf);
  let _ = fs::write(path, &hex);
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
  }
  hex.into_bytes()
}

pub fn now_secs() -> u64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .unwrap_or_default()
    .as_secs()
}

pub fn now_ms() -> i64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .unwrap_or_default()
    .as_millis() as i64
}

fn hex_encode(bytes: &[u8]) -> String {
  let mut out = String::with_capacity(bytes.len() * 2);
  for b in bytes {
    use std::fmt::Write;
    let _ = write!(&mut out, "{:02x}", b);
  }
  out
}

pub fn hash_password(password: &str) -> String {
  let mut salt = [0u8; 16];
  rand::thread_rng().fill_bytes(&mut salt);
  let salt_hex = hex_encode(&salt);
  let mut dk = [0u8; 32];
  pbkdf2_hmac::<Sha256>(password.as_bytes(), salt_hex.as_bytes(), 120_000, &mut dk);
  format!("{}${}", salt_hex, hex_encode(&dk))
}

pub fn verify_password(password: &str, stored: &str) -> bool {
  let Some((salt_hex, expected_hex)) = stored.split_once('$') else {
    return false;
  };
  let mut dk = [0u8; 32];
  pbkdf2_hmac::<Sha256>(password.as_bytes(), salt_hex.as_bytes(), 120_000, &mut dk);
  let calc = hex_encode(&dk);
  constant_time_eq(calc.as_bytes(), expected_hex.as_bytes())
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
  if a.len() != b.len() {
    return false;
  }
  let mut diff = 0u8;
  for (x, y) in a.iter().zip(b.iter()) {
    diff |= x ^ y;
  }
  diff == 0
}

pub fn make_session_token(secret: &[u8], username: &str, role: UserRole) -> String {
  let exp = now_secs() + SESSION_TTL_SECS;
  let role_str = match role {
    UserRole::Admin => "admin",
    UserRole::User => "user",
  };
  let payload = format!("{username}:{role_str}:{exp}");
  let mut mac = HmacSha256::new_from_slice(secret).expect("valid hmac key");
  mac.update(payload.as_bytes());
  let sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
  let payload_b64 = URL_SAFE_NO_PAD.encode(payload.as_bytes());
  format!("{payload_b64}.{sig}")
}

pub fn verify_session_token(
  secret: &[u8],
  token: &str,
  users: &HashMap<String, StoredUser>,
) -> Option<AuthUser> {
  let (payload_b64, sig_b64) = token.split_once('.')?;
  let payload_bytes = URL_SAFE_NO_PAD.decode(payload_b64).ok()?;
  let payload = String::from_utf8(payload_bytes).ok()?;
  let mut mac = HmacSha256::new_from_slice(secret).expect("valid hmac key");
  mac.update(payload.as_bytes());
  let expected_sig = URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes());
  if !constant_time_eq(expected_sig.as_bytes(), sig_b64.as_bytes()) {
    return None;
  }
  let mut parts = payload.split(':');
  let username = parts.next()?.trim();
  let _role_str = parts.next()?;
  let exp: u64 = parts.next()?.parse().ok()?;
  if exp < now_secs() {
    return None;
  }
  let stored = users.get(username)?;
  if !stored.enabled {
    return None;
  }
  Some(AuthUser {
    username: stored.username.clone(),
    role: stored.role,
    auth_mode: "standalone".to_string(),
  })
}

pub fn extract_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
  let raw = headers.get(axum::http::header::COOKIE)?.to_str().ok()?;
  for part in raw.split(';') {
    let trimmed = part.trim();
    if let Some((k, v)) = trimmed.split_once('=') {
      if k.trim() == name {
        return Some(v.trim().to_string());
      }
    }
  }
  None
}

pub fn resolve_request_user(
  cfg: &AuthConfig,
  headers: &HeaderMap,
  users: &HashMap<String, StoredUser>,
) -> Option<AuthUser> {
  // 1. Trusted Reverse-Proxy SSO (Homelab Portal Nginx auth_request)
  if cfg.trust_proxy_sso {
    let secret_ok = if cfg.sso_proxy_secret.is_empty() {
      true
    } else {
      headers
        .get("x-diehao-proxy-secret")
        .and_then(|v| v.to_str().ok())
        .map(|v| constant_time_eq(v.as_bytes(), cfg.sso_proxy_secret.as_bytes()))
        .unwrap_or(false)
    };
    if secret_ok {
      if let Some(username) = headers
        .get("x-portal-user")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
      {
        let role = headers
          .get("x-portal-role")
          .and_then(|v| v.to_str().ok())
          .map(UserRole::from_str_lossy)
          .unwrap_or(UserRole::User);
        return Some(AuthUser {
          username: username.to_string(),
          role,
          auth_mode: "portal_sso".to_string(),
        });
      }
    }
  }

  // 2. Standalone HMAC Session Cookie
  let token = extract_cookie(headers, SESSION_COOKIE_NAME)?;
  verify_session_token(&cfg.session_secret, &token, users)
}
