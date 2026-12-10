use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedCookieSpec {
  pub name: String,
  pub value: String,
  pub domain: String,
  pub path: String,
  pub secure: bool,
  pub http_only: bool,
  pub same_site: Option<String>,
  pub max_age_secs: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HarkOAuthCallbackPayload {
  pub nonce: Option<String>,
  pub code: Option<String>,
  pub region: Option<String>,
  pub cookie: Option<String>,
  pub error: Option<String>,
}

pub fn new_reqwest_client_builder() -> reqwest::ClientBuilder {
  reqwest::Client::builder()
}
