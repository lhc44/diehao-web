use crate::auth::{
  hash_password, make_session_token, now_ms, resolve_request_user, verify_password, AuthUser,
  PublicUserInfo, StoredUser, UserRole, SESSION_COOKIE_NAME,
};
use crate::protocol_client::{DirectUploadAttachment, ProtocolOutcome};
use crate::protocol_dot::DotOAuthCredentials;
use crate::state::{
  provider_display_name, AdminAccountView, AppState, ChatMessage, GroupPromptTemplates,
  PublicAccountView, WebAccount, WebGroup, WebGroupMember, WebNote, WebSettings,
};
use crate::storage::{
  DirectApprovalRequest, ExternalAgentKind, ExternalAgentRecord, GroupMediaAttachment,
};
use async_stream::stream;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use futures_util::Stream;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::convert::Infallible;
use std::sync::atomic::AtomicBool;
use tokio::sync::mpsc;
use uuid::Uuid;

pub fn build_router(state: AppState) -> Router {
  Router::new()
    .route("/api/health", get(health))
    .route("/api/auth/login", post(auth_login))
    .route("/api/auth/logout", post(auth_logout))
    .route("/api/me", get(get_me))
    // Chat & collaboration (admin + authorized user)
    .route("/api/chat/channels", get(get_chat_channels))
    .route("/api/chat/search", get(chat_search))
    .route("/api/chat/history/:target_id", get(get_chat_history).delete(clear_chat_history))
    .route("/api/chat/send", post(chat_send_sse))
    .route("/api/chat/approval", post(chat_approval_sse))
    .route("/api/chat/compress", post(chat_compress_context))
    .route("/api/groups", get(list_groups).post(create_group))
    .route("/api/groups/:id", put(update_group).delete(delete_group))
    .route("/api/groups/:id/send", post(group_send_sse))
    .route("/api/groups/:id/new-context", post(group_new_context))
    .route("/api/groups/:id/compress", post(group_compress_context))
    .route("/api/notes", get(list_notes).post(create_note))
    .route("/api/notes/:id", put(update_note).delete(delete_note))
    // Admin-only management endpoints (hard 403 for non-admin)
    .route("/api/admin/accounts", get(admin_list_accounts).post(admin_create_account))
    .route(
      "/api/admin/accounts/:uuid",
      put(admin_update_account).delete(admin_delete_account),
    )
    .route("/api/admin/accounts/:uuid/refresh", post(admin_refresh_account))
    .route("/api/admin/accounts/refresh-all", post(admin_refresh_all_accounts))
    .route("/api/admin/accounts/check-proxies", post(admin_check_proxies))
    .route("/api/admin/accounts/reorder", post(admin_reorder_accounts))
    .route(
      "/api/admin/accounts/:uuid/sync-cue-agents",
      post(admin_sync_cue_agents),
    )
    .route("/api/admin/xiaodou/qr/start", post(admin_xiaodou_qr_start))
    .route("/api/admin/xiaodou/qr/poll", post(admin_xiaodou_qr_poll))
    .route("/api/admin/xiaodou/sms/send", post(admin_xiaodou_sms_send))
    .route("/api/admin/xiaodou/sms/verify", post(admin_xiaodou_sms_verify))
    .route("/api/admin/hark/oauth/start", post(admin_hark_oauth_start))
    .route("/api/admin/hark/oauth/redeem", post(admin_hark_oauth_redeem))
    .route("/api/admin/dot/oauth/start", post(admin_dot_oauth_start))
    .route("/api/admin/dot/oauth/exchange", post(admin_dot_oauth_exchange))
    .route("/api/admin/import/maam", post(admin_import_maam))
    .route("/api/admin/settings", get(admin_get_settings).put(admin_update_settings))
    .route("/api/admin/users", get(admin_list_users).post(admin_upsert_user))
    .route("/api/admin/users/:username", delete(admin_delete_user))
    // External Bot Webhook (QQ / WeChat iLink / Custom Bot)
    .route("/api/bot/webhook", post(bot_webhook_handler))
    .with_state(state)
}

struct AbortOnDrop<T>(tokio::task::JoinHandle<T>);
impl<T> Drop for AbortOnDrop<T> {
  fn drop(&mut self) {
    self.0.abort();
  }
}

fn json_err(code: StatusCode, msg: impl Into<String>) -> Response {
  (code, Json(json!({ "error": msg.into() }))).into_response()
}

async fn require_user(state: &AppState, headers: &HeaderMap) -> Result<AuthUser, Response> {
  let users = state.users.read().await;
  resolve_request_user(&state.auth, headers, &users)
    .ok_or_else(|| json_err(StatusCode::UNAUTHORIZED, "未登录或会话已失效"))
}

async fn require_admin(state: &AppState, headers: &HeaderMap) -> Result<AuthUser, Response> {
  let user = require_user(state, headers).await?;
  if !user.role.is_admin() {
    return Err(json_err(
      StatusCode::FORBIDDEN,
      "权限不足：该操作仅限管理员执行",
    ));
  }
  Ok(user)
}

async fn health() -> impl IntoResponse {
  Json(json!({
    "ok": true,
    "service": "diehao-web",
    "version": env!("CARGO_PKG_VERSION")
  }))
}

#[derive(Deserialize)]
struct LoginReq {
  username: String,
  password: String,
}

async fn auth_login(State(state): State<AppState>, Json(req): Json<LoginReq>) -> Response {
  let username = req.username.trim();
  let users = state.users.read().await;
  let Some(stored) = users.get(username) else {
    return json_err(StatusCode::UNAUTHORIZED, "用户名或密码错误");
  };
  if !stored.enabled {
    return json_err(StatusCode::FORBIDDEN, "该账号已被禁用");
  }
  if !verify_password(&req.password, &stored.password_hash) {
    return json_err(StatusCode::UNAUTHORIZED, "用户名或密码错误");
  }
  let token = make_session_token(&state.auth.session_secret, &stored.username, stored.role);
  let cookie = format!(
    "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"
  );
  let mut resp = Json(json!({
    "ok": true,
    "user": {
      "username": stored.username,
      "role": stored.role,
      "authMode": "standalone"
    }
  }))
  .into_response();
  if let Ok(hv) = HeaderValue::from_str(&cookie) {
    resp.headers_mut().insert(header::SET_COOKIE, hv);
  }
  resp
}

async fn auth_logout() -> Response {
  let mut resp = Json(json!({ "ok": true })).into_response();
  let cookie = format!("{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  if let Ok(hv) = HeaderValue::from_str(&cookie) {
    resp.headers_mut().insert(header::SET_COOKIE, hv);
  }
  resp
}

async fn get_me(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
  let users = state.users.read().await;
  let settings = state.settings.read().await;
  match resolve_request_user(&state.auth, &headers, &users) {
    Some(u) => Json(json!({
      "authenticated": true,
      "username": u.username,
      "role": u.role,
      "authMode": u.auth_mode,
      "siteTitle": settings.site_title,
      "allowUserGroups": settings.allow_user_groups,
      "allowAiNotes": settings.allow_ai_notes,
      "trustProxySso": state.auth.trust_proxy_sso
    })),
    None => Json(json!({
      "authenticated": false,
      "siteTitle": settings.site_title,
      "trustProxySso": state.auth.trust_proxy_sso
    })),
  }
}

// ==================== CHAT CHANNELS & HISTORY ====================

async fn get_chat_channels(State(state): State<AppState>, headers: HeaderMap) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let accounts = state.accounts.read().await;
  let public_accounts: Vec<PublicAccountView> = accounts
    .iter()
    .filter(|a| a.enabled)
    .map(PublicAccountView::from)
    .collect();

  let providers = vec![
    json!({ "id": "muse", "name": "Muse · Meta", "badge": "Noise+PB" }),
    json!({ "id": "hark", "name": "Hark", "badge": "原生协议" }),
    json!({ "id": "cue", "name": "Cue", "badge": "RPC+WS" }),
    json!({ "id": "xiaodou", "name": "小豆 · 豆包", "badge": "原生直连" }),
    json!({ "id": "dot", "name": "ChatGPT · Dot", "badge": "Aeon直连" }),
    json!({ "id": "openai_api", "name": "OpenAI 兼容 API", "badge": "API通道" }),
  ];

  let mut previews = serde_json::Map::new();
  for a in &public_accounts {
    let msgs = state.load_chat_history(&user.username, &a.uuid);
    if let Some(last) = msgs.last() {
      let snippet: String = last.content.replace('\n', " ").chars().take(48).collect();
      previews.insert(
        a.uuid.clone(),
        json!({ "text": snippet, "atMs": last.created_at_ms }),
      );
    }
  }
  for pid in ["muse", "hark", "cue", "xiaodou", "dot", "openai_api"] {
    let key = format!("auto:{pid}");
    let msgs = state.load_chat_history(&user.username, &key);
    if let Some(last) = msgs.last() {
      let snippet: String = last.content.replace('\n', " ").chars().take(48).collect();
      previews.insert(key, json!({ "text": snippet, "atMs": last.created_at_ms }));
    }
  }

  Json(json!({
    "role": user.role,
    "providers": providers,
    "accounts": public_accounts,
    "previews": previews
  }))
  .into_response()
}

#[derive(Deserialize)]
struct SearchQuery {
  #[serde(default)]
  q: String,
}

async fn chat_search(
  State(state): State<AppState>,
  headers: HeaderMap,
  Query(query): Query<SearchQuery>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let q = query.q.trim().to_lowercase();
  if q.is_empty() {
    return Json(json!({ "hits": [] })).into_response();
  }

  let accounts = state.accounts.read().await;
  let mut name_map = std::collections::HashMap::<String, String>::new();
  for a in accounts.iter() {
    name_map.insert(a.uuid.clone(), a.alias.clone());
  }
  for pid in ["muse", "hark", "cue", "xiaodou", "dot", "openai_api"] {
    name_map.insert(
      format!("auto:{pid}"),
      format!("智能切号 · {}", provider_display_name(pid)),
    );
  }
  drop(accounts);

  let mut hits: Vec<Value> = Vec::new();
  let mut keys: Vec<String> = name_map.keys().cloned().collect();
  keys.sort();
  for key in keys {
    let msgs = state.load_chat_history(&user.username, &key);
    let target_name = name_map.get(&key).cloned().unwrap_or_else(|| key.clone());
    for m in msgs.iter().rev() {
      if m.content.to_lowercase().contains(&q) {
        let snippet: String = m.content.replace('\n', " ").chars().take(90).collect();
        hits.push(json!({
          "targetType": "chat",
          "targetId": key,
          "targetName": target_name,
          "role": m.role,
          "snippet": snippet,
          "createdAtMs": m.created_at_ms
        }));
        if hits.len() >= 60 {
          break;
        }
      }
    }
  }

  let groups = state.groups.read().await;
  for g in groups.iter() {
    if user.role != UserRole::Admin && g.owner != user.username {
      continue;
    }
    for m in g.messages.iter().rev() {
      if m.content.to_lowercase().contains(&q) {
        let snippet: String = m.content.replace('\n', " ").chars().take(90).collect();
        hits.push(json!({
          "targetType": "group",
          "targetId": g.id,
          "targetName": g.name,
          "role": m.role,
          "snippet": snippet,
          "createdAtMs": m.created_at_ms
        }));
        if hits.len() >= 80 {
          break;
        }
      }
    }
  }
  drop(groups);

  hits.sort_by(|a, b| {
    let ta = a.get("createdAtMs").and_then(|v| v.as_u64()).unwrap_or(0);
    let tb = b.get("createdAtMs").and_then(|v| v.as_u64()).unwrap_or(0);
    tb.cmp(&ta)
  });
  hits.truncate(40);
  Json(json!({ "hits": hits })).into_response()
}

async fn get_chat_history(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(target_id): Path<String>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let msgs = state.load_chat_history(&user.username, &target_id);
  Json(json!({ "messages": msgs })).into_response()
}

async fn clear_chat_history(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(target_id): Path<String>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let _ = state.save_chat_history(&user.username, &target_id, &[]);
  Json(json!({ "ok": true })).into_response()
}

// ==================== CORE PROTOCOL EXECUTION ====================

enum TurnOutcome {
  Reply(String, Vec<GroupMediaAttachment>),
  Approval {
    partial_text: String,
    approval: DirectApprovalRequest,
  },
}

fn outcome_to_turn(
  outcome: ProtocolOutcome<crate::protocol_client::ProtocolReply>,
) -> Result<TurnOutcome, String> {
  match outcome {
    ProtocolOutcome::Ok(r) => Ok(TurnOutcome::Reply(r.text, r.media)),
    ProtocolOutcome::NeedsAuth(m) => Err(format!("登录态已过期或未配置: {m}")),
    ProtocolOutcome::FallbackWebView(m) => Err(format!("协议调用受限或异常: {m}")),
    ProtocolOutcome::NeedsApproval {
      partial_text,
      approval,
      ..
    } => Ok(TurnOutcome::Approval {
      partial_text,
      approval,
    }),
  }
}

async fn run_account_turn(
  state: &AppState,
  account: &WebAccount,
  prompt: &str,
  system_prompt_override: Option<&str>,
  attachments: &[DirectUploadAttachment],
  clear_context: bool,
  progress_tx: mpsc::UnboundedSender<String>,
) -> Result<(String, Vec<crate::storage::GroupMediaAttachment>), String> {
  match run_account_turn_detailed(
    state,
    account,
    prompt,
    system_prompt_override,
    attachments,
    clear_context,
    &[],
    progress_tx,
  )
  .await?
  {
    TurnOutcome::Reply(t, m) => Ok((t, m)),
    TurnOutcome::Approval { approval, .. } => Err(format!(
      "触发高危操作审批拦截: {}",
      approval.display_hint.as_deref().unwrap_or(&approval.summary)
    )),
  }
}

#[allow(clippy::too_many_arguments)]
async fn run_account_turn_detailed(
  state: &AppState,
  account: &WebAccount,
  prompt: &str,
  system_prompt_override: Option<&str>,
  attachments: &[DirectUploadAttachment],
  clear_context: bool,
  api_history: &[(String, String)],
  progress_tx: mpsc::UnboundedSender<String>,
) -> Result<TurnOutcome, String> {
  let proxy_url = state.effective_proxy_url(account).await;
  let auto_approve_enabled = state.settings.read().await.auto_approve_safe_tools;

  match account.provider_id.as_str() {
    "muse" => {
      let flag = AtomicBool::new(auto_approve_enabled);
      let pick = |req: &crate::storage::DirectApprovalRequest| -> Option<String> {
        let lower = req.display_hint.as_deref().unwrap_or("").to_ascii_lowercase();
        let dangerous = ["delete", "remove", "logout", "pay", "password", "删除", "注销", "付款", "退出"];
        if dangerous.iter().any(|k| lower.contains(k)) {
          return None;
        }
        req
          .options
          .iter()
          .find(|o| {
            if o.destructive {
              return false;
            }
            let l = o.label.to_ascii_lowercase();
            l.contains("allow") || l.contains("approve") || l.contains("允许") || l.contains("同意")
          })
          .map(|o| o.decision.clone())
      };
      let auto = crate::protocol_muse::MuseInlineAutoApprove {
        enabled: &flag,
        max_rounds: 6,
        pick_decision: &pick,
      };
      let outcome = crate::protocol_muse::send_and_stream_reply_with_auto_approve(
        proxy_url.as_ref(),
        &account.cookie_header,
        prompt,
        attachments,
        Some(progress_tx),
        Some(&auto),
      )
      .await;
      outcome_to_turn(outcome)
    }
    "hark" => {
      let outcome = crate::protocol_hark::send_and_poll_reply(
        proxy_url.as_ref(),
        &account.cookie_header,
        account.timezone.as_deref(),
        prompt,
        attachments,
        account.bound_thread_url.as_deref(),
        Some(progress_tx),
      )
      .await;
      outcome_to_turn(outcome)
    }
    "cue" => {
      let outcome = crate::protocol_cue::send_and_stream_reply_with_meta(
        proxy_url.as_ref(),
        &account.cookie_header,
        account.timezone.as_deref(),
        prompt,
        account.bound_thread_url.as_deref(),
        None,
        Some(progress_tx),
      )
      .await;
      match outcome {
        ProtocolOutcome::Ok(res) => Ok(TurnOutcome::Reply(res.reply.text, res.reply.media)),
        ProtocolOutcome::NeedsAuth(m) => Err(format!("需要重新登录: {m}")),
        ProtocolOutcome::FallbackWebView(m) => Err(format!("协议调用失败: {m}")),
        ProtocolOutcome::NeedsApproval {
          partial_text,
          approval,
          ..
        } => Ok(TurnOutcome::Approval {
          partial_text,
          approval,
        }),
      }
    }
    "dot" => {
      let outcome = if let Some(ref oauth) = account.dot_oauth {
        let sess = oauth.to_session_info();
        crate::protocol_dot::send_and_stream_with_session(
          proxy_url.as_ref(),
          &sess,
          prompt,
          account.bound_thread_url.as_deref(),
          Some(progress_tx),
        )
        .await
      } else {
        crate::protocol_dot::send_and_stream_reply(
          proxy_url.as_ref(),
          &account.cookie_header,
          prompt,
          account.bound_thread_url.as_deref(),
          Some(progress_tx),
        )
        .await
      };
      outcome_to_turn(outcome)
    }
    "xiaodou" => {
      let outcome = crate::protocol_xiaodou::send_and_stream_reply(
        proxy_url.as_ref(),
        &account.cookie_header,
        prompt,
        clear_context,
        Some(progress_tx),
      )
      .await;
      outcome_to_turn(outcome)
    }
    "openai_api" => {
      let sys = system_prompt_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&account.system_prompt);
      let ext = ExternalAgentRecord {
        id: account.uuid.clone(),
        name: account.alias.clone(),
        kind: ExternalAgentKind::OpenaiApi,
        base_url: account.base_url.clone(),
        api_key: account.api_key.clone(),
        model: account.model.clone(),
        command: String::new(),
        args: vec![],
        workdir: None,
        created_at_ms: account.created_at_ms.max(0) as u64,
      };
      let tx = progress_tx.clone();
      let reply = crate::group_transport::execute_openai_api_turn_with_context(
        &ext,
        proxy_url.as_ref(),
        sys,
        api_history,
        prompt,
        attachments,
        move |delta| {
          let _ = tx.send(delta);
        },
      )
      .await?;
      Ok(TurnOutcome::Reply(reply, vec![]))
    }
    other => Err(format!("不支持的协议渠道: {other}")),
  }
}

fn outcome_to_result(
  outcome: ProtocolOutcome<crate::protocol_client::ProtocolReply>,
) -> Result<(String, Vec<crate::storage::GroupMediaAttachment>), String> {
  match outcome {
    ProtocolOutcome::Ok(r) => Ok((r.text, r.media)),
    ProtocolOutcome::NeedsAuth(m) => Err(format!("登录态已过期或未配置: {m}")),
    ProtocolOutcome::FallbackWebView(m) => Err(format!("协议调用受限或异常: {m}")),
    ProtocolOutcome::NeedsApproval { approval, .. } => {
      Err(format!("触发高危操作审批拦截: {}", approval.display_hint.as_deref().unwrap_or("高危操作")))
    }
  }
}

// ==================== DIRECT CHAT SSE ====================

fn attachments_to_media_previews(atts: &[DirectUploadAttachment]) -> Vec<GroupMediaAttachment> {
  atts
    .iter()
    .map(|a| {
      let lower_mime = a.mime_type.to_ascii_lowercase();
      let lower_name = a.name.to_ascii_lowercase();
      let kind = if lower_mime.starts_with("image/") {
        "image"
      } else if lower_mime == "application/pdf" || lower_name.ends_with(".pdf") {
        "pdf"
      } else {
        "file"
      };
      let data_url = if a.data_base64.starts_with("data:") {
        a.data_base64.clone()
      } else {
        format!("data:{};base64,{}", a.mime_type, a.data_base64)
      };
      GroupMediaAttachment {
        kind: kind.to_string(),
        url: data_url,
        name: Some(a.name.clone()),
        mime_type: Some(a.mime_type.clone()),
        local_path: None,
        text_preview: None,
        size_bytes: Some(a.size as u64),
        sync_blob_sha256: None,
      }
    })
    .collect()
}

async fn maybe_apply_ai_note_appends(state: &AppState, owner: &str, text: &str) -> Vec<String> {
  if !state.settings.read().await.allow_ai_notes {
    return vec![];
  }
  let mut saved_titles = Vec::new();
  let mut rest = text;
  while let Some(start) = rest.find("[NOTE_APPEND:") {
    let after_tag = &rest[start + 13..];
    let Some(title_end) = after_tag.find(']') else { break };
    let title = after_tag[..title_end].trim().to_string();
    let content_start = &after_tag[title_end + 1..];
    let Some(end_tag) = content_start.find("[/NOTE_APPEND]") else { break };
    let body = content_start[..end_tag].trim().to_string();
    rest = &content_start[end_tag + 14..];
    if title.is_empty() || body.is_empty() {
      continue;
    }
    {
      let mut notes = state.notes.write().await;
      if let Some(existing) = notes.iter_mut().find(|n| n.owner == owner && n.title == title) {
        if !existing.content.is_empty() {
          existing.content.push_str("\n\n");
        }
        existing.content.push_str(&body);
        existing.updated_at_ms = now_ms();
      } else {
        notes.insert(
          0,
          WebNote {
            id: Uuid::new_v4().to_string(),
            owner: owner.to_string(),
            title: title.clone(),
            content: body,
            pinned: false,
            tags: vec!["AI整理".to_string()],
            updated_at_ms: now_ms(),
          },
        );
      }
    }
    saved_titles.push(title);
  }
  if !saved_titles.is_empty() {
    let _ = state.save_notes().await;
  }
  saved_titles
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatSendReq {
  account_uuid: Option<String>,
  provider_id: Option<String>,
  prompt: String,
  #[serde(default)]
  clear_context: bool,
  #[serde(default)]
  history_key: Option<String>,
  #[serde(default)]
  attachments: Vec<DirectUploadAttachment>,
}

async fn chat_send_sse(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<ChatSendReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let prompt = req.prompt.trim().to_string();
  if prompt.is_empty() {
    return json_err(StatusCode::BAD_REQUEST, "消息内容不能为空");
  }

  // Pick explicit account OR smart-pick highest quota account in provider
  let selected_account = {
    let accounts = state.accounts.read().await;
    if let Some(ref uuid) = req.account_uuid {
      accounts.iter().find(|a| a.uuid == *uuid && a.enabled).cloned()
    } else if let Some(ref pid) = req.provider_id {
      let mut candidates: Vec<&WebAccount> = accounts
        .iter()
        .filter(|a| a.provider_id == *pid && a.enabled && a.online_status != "needs_auth")
        .collect();
      candidates.sort_by(|a, b| {
        let a_on = if a.online_status == "online" { 1u8 } else { 0u8 };
        let b_on = if b.online_status == "online" { 1u8 } else { 0u8 };
        b_on.cmp(&a_on).then_with(|| {
          b.quota_percent
            .unwrap_or(-1.0)
            .partial_cmp(&a.quota_percent.unwrap_or(-1.0))
            .unwrap_or(std::cmp::Ordering::Equal)
        })
      });
      candidates.first().cloned().cloned()
    } else {
      None
    }
  };

  let Some(account) = selected_account else {
    return json_err(
      StatusCode::NOT_FOUND,
      "没有可用的目标账号，请联系管理员先添加并启用账号",
    );
  };

  let history_key = req
    .history_key
    .unwrap_or_else(|| account.uuid.clone());

  let user_media = attachments_to_media_previews(&req.attachments);
  let mut history = state.load_chat_history(&user.username, &history_key);
  if req.clear_context {
    history.push(ChatMessage {
      id: Uuid::new_v4().to_string(),
      role: "system".to_string(),
      content: "已开启新对话上下文".to_string(),
      sender_name: None,
      provider_id: None,
      account_uuid: None,
      media: vec![],
      created_at_ms: now_ms(),
    });
  }
  let api_history: Vec<(String, String)> = if req.clear_context {
    vec![]
  } else {
    let mut out = Vec::new();
    let last_sys_idx = history.iter().rposition(|m| m.role == "system");
    if let Some(si) = last_sys_idx {
      let sys_txt = history[si].content.trim();
      if sys_txt.starts_with("[上下文压缩摘要]") {
        out.push(("user".to_string(), format!("以下是此前对话的结构化记忆摘要，请在此基础上继续：\n{sys_txt}")));
        out.push(("assistant".to_string(), "明白，我已完整记住以上目标、硬约束与关键事实，请继续。".to_string()));
      }
    }
    let start_idx = last_sys_idx.map(|i| i + 1).unwrap_or(0);
    let slice = &history[start_idx..];
    let skip = slice.len().saturating_sub(24);
    for m in &slice[skip..] {
      if m.role == "user" || m.role == "assistant" {
        out.push((m.role.clone(), m.content.chars().take(4000).collect()));
      }
    }
    out
  };
  let user_msg = ChatMessage {
    id: Uuid::new_v4().to_string(),
    role: "user".to_string(),
    content: prompt.clone(),
    sender_name: Some(user.username.clone()),
    provider_id: Some(account.provider_id.clone()),
    account_uuid: Some(account.uuid.clone()),
    media: user_media,
    created_at_ms: now_ms(),
  };
  history.push(user_msg);
  let _ = state.save_chat_history(&user.username, &history_key, &history);

  let (tx, mut rx) = mpsc::unbounded_channel::<String>();
  let state_clone = state.clone();
  let acct_clone = account.clone();
  let username_clone = user.username.clone();
  let clear_ctx = req.clear_context;
  let attachments_clone = req.attachments;

  let sse_stream = stream! {
    let meta = json!({
      "type": "meta",
      "accountUuid": acct_clone.uuid,
      "alias": acct_clone.alias,
      "providerId": acct_clone.provider_id,
      "providerName": provider_display_name(&acct_clone.provider_id)
    });
    yield Ok::<Event, Infallible>(Event::default().event("meta").data(meta.to_string()));

    let mut handle = AbortOnDrop(tokio::spawn(async move {
      run_account_turn_detailed(&state_clone, &acct_clone, &prompt, None, &attachments_clone, clear_ctx, &api_history, tx).await
    }));

    let mut last_sent = String::new();
    while let Some(chunk) = rx.recv().await {
      if chunk != last_sent {
        last_sent = chunk.clone();
        let ev = json!({ "text": chunk });
        yield Ok(Event::default().event("delta").data(ev.to_string()));
      }
    }

    match (&mut handle.0).await {
      Ok(Ok(TurnOutcome::Reply(final_text, media))) => {
        let saved_notes = maybe_apply_ai_note_appends(&state, &username_clone, &final_text).await;
        if !saved_notes.is_empty() {
          yield Ok(Event::default().event("note_saved").data(json!({ "titles": saved_notes }).to_string()));
        }
        let mut h = state.load_chat_history(&username_clone, &history_key);
        let msg = ChatMessage {
          id: Uuid::new_v4().to_string(),
          role: "assistant".to_string(),
          content: final_text.clone(),
          sender_name: Some(account.alias.clone()),
          provider_id: Some(account.provider_id.clone()),
          account_uuid: Some(account.uuid.clone()),
          media: media.clone(),
          created_at_ms: now_ms(),
        };
        h.push(msg.clone());
        let _ = state.save_chat_history(&username_clone, &history_key, &h);
        yield Ok(Event::default().event("done").data(serde_json::to_string(&msg).unwrap_or_default()));
      }
      Ok(Ok(TurnOutcome::Approval { partial_text, approval })) => {
        let payload = json!({
          "accountUuid": account.uuid,
          "historyKey": history_key,
          "partialText": partial_text,
          "approval": approval
        });
        yield Ok(Event::default().event("approval").data(payload.to_string()));
      }
      Ok(Err(err_msg)) => {
        yield Ok(Event::default().event("error").data(json!({ "error": err_msg }).to_string()));
      }
      Err(e) => {
        yield Ok(Event::default().event("error").data(json!({ "error": format!("任务执行异常: {e}") }).to_string()));
      }
    }
  };

  Sse::new(sse_stream)
    .keep_alive(KeepAlive::default())
    .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatApprovalReq {
  account_uuid: String,
  history_key: String,
  approval: DirectApprovalRequest,
  decision: String,
}

async fn chat_approval_sse(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<ChatApprovalReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let account = {
    let accounts = state.accounts.read().await;
    accounts
      .iter()
      .find(|a| a.uuid == req.account_uuid && a.enabled)
      .cloned()
  };
  let Some(account) = account else {
    return json_err(StatusCode::NOT_FOUND, "目标账号不存在或已禁用");
  };

  let (tx, mut rx) = mpsc::unbounded_channel::<String>();
  let state_clone = state.clone();
  let acct_clone = account.clone();
  let username_clone = user.username.clone();
  let history_key = req.history_key.clone();
  let approval = req.approval;
  let decision = req.decision;

  let sse_stream = stream! {
    let handle = tokio::spawn(async move {
      let proxy_url = state_clone.effective_proxy_url(&acct_clone).await;
      let outcome = match acct_clone.provider_id.as_str() {
        "muse" => crate::protocol_muse::resolve_approval_and_resume(
          proxy_url.as_ref(),
          &acct_clone.cookie_header,
          &approval.approval_id,
          &decision,
          approval.message_revision,
          approval.allow_always_scope.as_deref(),
          Some(tx),
        ).await,
        "hark" => crate::protocol_hark::resolve_approval_and_resume(
          proxy_url.as_ref(),
          &acct_clone.cookie_header,
          approval.conversation_id.as_deref().unwrap_or(""),
          approval.dispatch_id.as_deref().unwrap_or(""),
          &approval.approval_id,
          &decision,
          Some(tx),
        ).await,
        other => ProtocolOutcome::FallbackWebView(format!("渠道 {other} 暂不支持原地审批")),
      };
      outcome_to_turn(outcome)
    });

    let mut last_sent = String::new();
    while let Some(chunk) = rx.recv().await {
      if chunk != last_sent {
        last_sent = chunk.clone();
        yield Ok::<Event, Infallible>(Event::default().event("delta").data(json!({ "text": chunk }).to_string()));
      }
    }

    match handle.await {
      Ok(Ok(TurnOutcome::Reply(final_text, media))) => {
        let mut h = state.load_chat_history(&username_clone, &history_key);
        let msg = ChatMessage {
          id: Uuid::new_v4().to_string(),
          role: "assistant".to_string(),
          content: final_text,
          sender_name: Some(account.alias.clone()),
          provider_id: Some(account.provider_id.clone()),
          account_uuid: Some(account.uuid.clone()),
          media,
          created_at_ms: now_ms(),
        };
        h.push(msg.clone());
        let _ = state.save_chat_history(&username_clone, &history_key, &h);
        yield Ok(Event::default().event("done").data(serde_json::to_string(&msg).unwrap_or_default()));
      }
      Ok(Ok(TurnOutcome::Approval { partial_text, approval })) => {
        let payload = json!({
          "accountUuid": account.uuid,
          "historyKey": history_key,
          "partialText": partial_text,
          "approval": approval
        });
        yield Ok(Event::default().event("approval").data(payload.to_string()));
      }
      Ok(Err(err_msg)) => {
        yield Ok(Event::default().event("error").data(json!({ "error": err_msg }).to_string()));
      }
      Err(e) => {
        yield Ok(Event::default().event("error").data(json!({ "error": format!("审批执行异常: {e}") }).to_string()));
      }
    }
  };

  Sse::new(sse_stream)
    .keep_alive(KeepAlive::default())
    .into_response()
}

// ==================== MULTI-AI GROUP CHAT ====================

async fn list_groups(State(state): State<AppState>, headers: HeaderMap) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let groups = state.groups.read().await;
  let visible: Vec<WebGroup> = groups
    .iter()
    .filter(|g| user.role.is_admin() || g.owner == user.username)
    .cloned()
    .collect();
  Json(json!({ "groups": visible })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertGroupReq {
  name: String,
  #[serde(default = "default_parallel")]
  mode: String,
  #[serde(default)]
  max_relay_hops: Option<u8>,
  #[serde(default)]
  shared_context: String,
  #[serde(default)]
  commander_uuid: Option<String>,
  #[serde(default)]
  members: Vec<WebGroupMember>,
}

fn default_parallel() -> String {
  "parallel".to_string()
}

async fn create_group(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<UpsertGroupReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  if !user.role.is_admin() && !state.settings.read().await.allow_user_groups {
    return json_err(StatusCode::FORBIDDEN, "管理员已关闭普通用户创建群聊");
  }
  let name = req.name.trim();
  if name.is_empty() {
    return json_err(StatusCode::BAD_REQUEST, "群聊名称不能为空");
  }
  let now = now_ms();
  let group = WebGroup {
    id: Uuid::new_v4().to_string(),
    owner: user.username,
    name: name.to_string(),
    mode: req.mode,
    max_relay_hops: req.max_relay_hops.unwrap_or(4).clamp(1, 8),
    shared_context: req.shared_context,
    commander_uuid: req.commander_uuid,
    members: req.members,
    messages: vec![],
    created_at_ms: now,
    updated_at_ms: now,
  };
  {
    let mut groups = state.groups.write().await;
    groups.insert(0, group.clone());
  }
  let _ = state.save_groups().await;
  Json(json!({ "ok": true, "group": group })).into_response()
}

async fn update_group(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
  Json(req): Json<UpsertGroupReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let updated = {
    let mut groups = state.groups.write().await;
    let Some(g) = groups.iter_mut().find(|g| g.id == id) else {
      return json_err(StatusCode::NOT_FOUND, "群聊不存在");
    };
    if !user.role.is_admin() && g.owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权编辑该群聊");
    }
    if !req.name.trim().is_empty() {
      g.name = req.name.trim().to_string();
    }
    g.mode = req.mode;
    if let Some(hops) = req.max_relay_hops {
      g.max_relay_hops = hops.clamp(1, 8);
    }
    g.shared_context = req.shared_context;
    g.commander_uuid = req.commander_uuid;
    g.members = req.members;
    g.updated_at_ms = now_ms();
    g.clone()
  };
  let _ = state.save_groups().await;
  Json(json!({ "ok": true, "group": updated })).into_response()
}

async fn delete_group(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  {
    let mut groups = state.groups.write().await;
    let Some(pos) = groups.iter().position(|g| g.id == id) else {
      return json_err(StatusCode::NOT_FOUND, "群聊不存在");
    };
    if !user.role.is_admin() && groups[pos].owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权删除该群聊");
    }
    groups.remove(pos);
  }
  let _ = state.save_groups().await;
  Json(json!({ "ok": true })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GroupSendReq {
  prompt: String,
  #[serde(default)]
  mode: Option<String>,
  #[serde(default)]
  attachments: Vec<DirectUploadAttachment>,
}

const COMPRESS_ANCHOR_PREFIX: &str = "[上下文压缩摘要]";

fn build_structured_compress_prompt(transcript: &str) -> String {
  format!(
    "请把以下对话记录压缩成一份高密度、零失真的结构化记忆摘要，严格按以下 4 个标题输出（总字数控制在 500 字以内，严禁丢失端口号、路径、字段名、人名及明确禁止项）：\n\n\
    【当前目标】\n- ...\n\n\
    【已定共识与硬约束】\n- ...\n\n\
    【关键事实与精确标识】\n- ...\n\n\
    【尚未解决的问题】\n- ...\n\n\
    --- 待压缩原始对话 ---\n{transcript}"
  )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatCompressReq {
  history_key: String,
  account_uuid: Option<String>,
}

async fn chat_compress_context(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<ChatCompressReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let mut history = state.load_chat_history(&user.username, &req.history_key);
  let last_sys = history.iter().rposition(|m| m.role == "system");
  let start_idx = last_sys.map(|i| i + 1).unwrap_or(0);
  let mut transcript_lines = Vec::new();
  if let Some(si) = last_sys {
    if history[si].content.trim().starts_with(COMPRESS_ANCHOR_PREFIX) {
      transcript_lines.push(history[si].content.clone());
    }
  }
  let mut msg_count = 0usize;
  for m in &history[start_idx..] {
    if m.role == "user" || m.role == "assistant" {
      msg_count += 1;
      let who = m.sender_name.as_deref().unwrap_or(if m.role == "user" { "用户" } else { "AI" });
      let clip: String = m.content.trim().chars().take(900).collect();
      transcript_lines.push(format!("{who}: {clip}"));
    }
  }
  if msg_count < 2 {
    return json_err(StatusCode::BAD_REQUEST, "当前未压缩对话不足 2 条，无需压缩");
  }
  let transcript: String = transcript_lines.join("\n").chars().take(14000).collect();

  // Pick explicit account or first enabled online account
  let target_acct = {
    let accounts = state.accounts.read().await;
    req
      .account_uuid
      .as_deref()
      .and_then(|id| accounts.iter().find(|a| a.uuid == id && a.enabled).cloned())
      .or_else(|| {
        accounts
          .iter()
          .find(|a| a.uuid == req.history_key && a.enabled)
          .cloned()
      })
      .or_else(|| {
        accounts
          .iter()
          .find(|a| a.enabled && a.online_status == "online")
          .cloned()
      })
      .or_else(|| accounts.iter().find(|a| a.enabled).cloned())
  };
  let Some(acct) = target_acct else {
    return json_err(StatusCode::BAD_REQUEST, "没有可用账号执行压缩");
  };

  let (tx, _rx) = mpsc::unbounded_channel::<String>();
  let prompt = build_structured_compress_prompt(&transcript);
  let summary = match run_account_turn(&state, &acct, &prompt, None, &[], false, tx).await {
    Ok((txt, _)) if !txt.trim().is_empty() => txt.trim().to_string(),
    Ok(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "压缩摘要为空"),
    Err(e) => return json_err(StatusCode::BAD_GATEWAY, format!("压缩失败: {e}")),
  };

  let anchor = ChatMessage {
    id: Uuid::new_v4().to_string(),
    role: "system".to_string(),
    content: format!("{COMPRESS_ANCHOR_PREFIX}\n{summary}"),
    sender_name: Some(format!("由 {} 提炼（压缩了 {} 条）", acct.alias, msg_count)),
    provider_id: Some(acct.provider_id.clone()),
    account_uuid: Some(acct.uuid.clone()),
    media: vec![],
    created_at_ms: now_ms(),
  };
  history.push(anchor.clone());
  let _ = state.save_chat_history(&user.username, &req.history_key, &history);
  Json(json!({ "ok": true, "message": anchor })).into_response()
}

async fn group_compress_context(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let (group, summarizer) = {
    let groups = state.groups.read().await;
    let Some(g) = groups.iter().find(|g| g.id == id).cloned() else {
      return json_err(StatusCode::NOT_FOUND, "群聊不存在");
    };
    if !user.role.is_admin() && g.owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权访问该群聊");
    }
    drop(groups);
    let accounts = state.accounts.read().await;
    let picked = g
      .commander_uuid
      .as_deref()
      .and_then(|cid| accounts.iter().find(|a| a.uuid == cid && a.enabled).cloned())
      .or_else(|| {
        g.members.iter().find_map(|m| {
          accounts
            .iter()
            .find(|a| a.uuid == m.account_uuid && a.enabled && a.online_status == "online")
            .cloned()
        })
      })
      .or_else(|| {
        g.members
          .iter()
          .find_map(|m| accounts.iter().find(|a| a.uuid == m.account_uuid && a.enabled).cloned())
      })
      .or_else(|| accounts.iter().find(|a| a.enabled && a.online_status == "online").cloned());
    (g, picked)
  };
  let Some(acct) = summarizer else {
    return json_err(StatusCode::BAD_REQUEST, "群聊中没有可用账号执行压缩");
  };

  let last_sys = group.messages.iter().rposition(|m| m.role == "system");
  let start_idx = last_sys.map(|i| i + 1).unwrap_or(0);
  let mut transcript_lines = Vec::new();
  if let Some(si) = last_sys {
    if group.messages[si].content.trim().starts_with(COMPRESS_ANCHOR_PREFIX) {
      transcript_lines.push(group.messages[si].content.clone());
    }
  }
  let mut msg_count = 0usize;
  for m in &group.messages[start_idx..] {
    if m.role == "user" || m.role == "assistant" {
      msg_count += 1;
      let who = m.sender_name.as_deref().unwrap_or(if m.role == "user" { "用户" } else { "AI" });
      let clip: String = m.content.trim().chars().take(700).collect();
      transcript_lines.push(format!("{who}: {clip}"));
    }
  }
  if msg_count < 2 {
    return json_err(StatusCode::BAD_REQUEST, "当前未压缩群消息不足 2 条，无需压缩");
  }
  let transcript: String = transcript_lines.join("\n").chars().take(14000).collect();

  let (tx, _rx) = mpsc::unbounded_channel::<String>();
  let prompt = build_structured_compress_prompt(&transcript);
  let summary = match run_account_turn(&state, &acct, &prompt, None, &[], false, tx).await {
    Ok((txt, _)) if !txt.trim().is_empty() => txt.trim().to_string(),
    Ok(_) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, "压缩摘要为空"),
    Err(e) => return json_err(StatusCode::BAD_GATEWAY, format!("压缩失败: {e}")),
  };

  let anchor = ChatMessage {
    id: Uuid::new_v4().to_string(),
    role: "system".to_string(),
    content: format!("{COMPRESS_ANCHOR_PREFIX}\n{summary}"),
    sender_name: Some(format!("由 {} 提炼（压缩了 {} 条群消息）", acct.alias, msg_count)),
    provider_id: Some(acct.provider_id.clone()),
    account_uuid: Some(acct.uuid.clone()),
    media: vec![],
    created_at_ms: now_ms(),
  };
  append_group_msg(&state, &id, anchor.clone()).await;
  Json(json!({ "ok": true, "message": anchor })).into_response()
}

async fn group_new_context(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let msg = ChatMessage {
    id: Uuid::new_v4().to_string(),
    role: "system".to_string(),
    content: "已开启新群聊上下文（后续发言仅参考此分割线后的内容）".to_string(),
    sender_name: None,
    provider_id: None,
    account_uuid: None,
    media: vec![],
    created_at_ms: now_ms(),
  };
  {
    let mut groups = state.groups.write().await;
    let Some(g) = groups.iter_mut().find(|g| g.id == id) else {
      return json_err(StatusCode::NOT_FOUND, "群聊不存在");
    };
    if !user.role.is_admin() && g.owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权访问该群聊");
    }
    g.messages.push(msg.clone());
    g.updated_at_ms = now_ms();
  }
  let _ = state.save_groups().await;
  Json(json!({ "ok": true, "message": msg })).into_response()
}

fn build_group_context_pack(
  group: &WebGroup,
  all_members: &[(WebGroupMember, WebAccount)],
  self_acct: &WebAccount,
  self_member: &WebGroupMember,
) -> String {
  let mut out = String::new();
  out.push_str(&format!(
    "[多AI群聊场景]\n群名：{}\n你在本群的昵称：{}\n",
    group.name, self_acct.alias
  ));
  if !self_member.role_prompt.trim().is_empty() {
    out.push_str(&format!("你的角色设定：{}\n", self_member.role_prompt.trim()));
  }
  let roster = all_members
    .iter()
    .map(|(m, a)| {
      let role_s = m.role_prompt.trim();
      if role_s.is_empty() {
        format!("@{}({})", a.alias, provider_display_name(&a.provider_id))
      } else {
        format!("@{}({}·{})", a.alias, provider_display_name(&a.provider_id), role_s)
      }
    })
    .collect::<Vec<_>>()
    .join("、");
  out.push_str(&format!("本群全部成员：{roster}\n"));
  if !group.shared_context.trim().is_empty() {
    out.push_str(&format!("\n[群共享背景]\n{}\n", group.shared_context.trim()));
  }
  // Recent group history after last system reset/compression marker (excluding the current user message at the very end)
  let prior_len = group.messages.len().saturating_sub(1);
  let prior = &group.messages[..prior_len];
  let last_sys_idx = prior.iter().rposition(|m| m.role == "system");
  if let Some(si) = last_sys_idx {
    let sys_txt = prior[si].content.trim();
    if sys_txt.starts_with(COMPRESS_ANCHOR_PREFIX) {
      out.push_str(&format!("\n[本群此前讨论压缩摘要]\n{sys_txt}\n"));
    }
  }
  let start_idx = last_sys_idx.map(|i| i + 1).unwrap_or(0);
  let slice = &prior[start_idx..];
  let take_from = slice.len().saturating_sub(8);
  let recent: Vec<String> = slice[take_from..]
    .iter()
    .filter(|m| m.role == "user" || m.role == "assistant")
    .map(|m| {
      let who = m.sender_name.as_deref().unwrap_or(if m.role == "user" { "用户" } else { "AI" });
      let clip: String = m.content.trim().chars().take(500).collect();
      format!("{who}: {clip}")
    })
    .collect();
  if !recent.is_empty() {
    out.push_str("\n[本群近期对话记录]\n");
    out.push_str(&recent.join("\n"));
    out.push('\n');
  }
  out.push_str("\n（提示：直接以你的身份自然回复，不要复述上方方括号标签。）\n\n");
  out
}

fn acct_to_storage_key(a: &WebAccount) -> crate::storage::AccountKey {
  let pid = crate::providers::ProviderId::parse(&a.provider_id)
    .unwrap_or_else(crate::providers::ProviderId::api);
  crate::storage::AccountKey {
    provider_id: pid,
    uuid: a.uuid.clone(),
  }
}

fn parse_group_at_mentions(
  text: &str,
  members: &[(WebGroupMember, WebAccount)],
) -> (bool, Vec<(WebGroupMember, WebAccount)>) {
  if text.contains("@全体") || text.contains("@所有人") {
    return (true, members.to_vec());
  }
  let mut matched: Vec<(usize, (WebGroupMember, WebAccount))> = Vec::new();
  for pair in members {
    let (_, a) = pair;
    let alias_pat = format!("@{}", a.alias.trim());
    let pid_pat = format!("@{}", a.provider_id.trim());
    let pos = if !a.alias.trim().is_empty() {
      text.find(&alias_pat)
    } else {
      None
    }
    .or_else(|| text.find(&pid_pat));
    if let Some(p) = pos {
      matched.push((p, pair.clone()));
    }
  }
  matched.sort_by_key(|(p, _)| *p);
  (false, matched.into_iter().map(|(_, pair)| pair).collect())
}

fn select_a2a_relay_targets(
  reply_text: &str,
  speaker_uuid: &str,
  all_members: &[(WebGroupMember, WebAccount)],
  visited: &[String],
  max_per_hop: usize,
) -> Vec<(WebGroupMember, WebAccount)> {
  let (mention_all, mentioned) = parse_group_at_mentions(reply_text, all_members);
  let candidates = if mention_all {
    all_members.to_vec()
  } else {
    mentioned
  };
  candidates
    .into_iter()
    .filter(|(_, a)| a.uuid != speaker_uuid && !visited.iter().any(|v| v == &a.uuid))
    .take(max_per_hop)
    .collect()
}

async fn group_send_sse(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
  Json(req): Json<GroupSendReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let prompt = req.prompt.trim().to_string();
  if prompt.is_empty() {
    return json_err(StatusCode::BAD_REQUEST, "消息内容不能为空");
  }

  let (group, member_accounts) = {
    let mut groups = state.groups.write().await;
    let Some(g) = groups.iter_mut().find(|g| g.id == id) else {
      return json_err(StatusCode::NOT_FOUND, "群聊不存在");
    };
    if !user.role.is_admin() && g.owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权访问该群聊");
    }
    let user_msg = ChatMessage {
      id: Uuid::new_v4().to_string(),
      role: "user".to_string(),
      content: prompt.clone(),
      sender_name: Some(user.username.clone()),
      provider_id: None,
      account_uuid: None,
      media: attachments_to_media_previews(&req.attachments),
      created_at_ms: now_ms(),
    };
    g.messages.push(user_msg);
    g.updated_at_ms = now_ms();
    let g_clone = g.clone();
    drop(groups);
    let _ = state.save_groups().await;

    let accounts = state.accounts.read().await;
    let mut resolved: Vec<(WebGroupMember, WebAccount)> = vec![];
    for m in &g_clone.members {
      if let Some(a) = accounts.iter().find(|a| a.uuid == m.account_uuid && a.enabled) {
        resolved.push((m.clone(), a.clone()));
      }
    }
    (g_clone, resolved)
  };

  if member_accounts.is_empty() {
    return json_err(StatusCode::BAD_REQUEST, "群聊中没有可用的启用账号");
  }

  let mode = req.mode.unwrap_or_else(|| group.mode.clone());
  let max_relay_hops = group.max_relay_hops.clamp(1, 8);
  let (mention_all, explicit_hits) = parse_group_at_mentions(&prompt, &member_accounts);

  // Mode-aware @mention routing (matching original session_manager.rs semantics):
  // - parallel: @A restricts to A; no @ or @全体 -> all members
  // - review: @A (1 person) puts A first as drafter and keeps all other members as reviewers; @A @B -> in @ order
  // - commander: never drops workers; if user @s 1 person, promote them as this turn's commander
  // - a2a: hop 0 starts with @target(s) (or first member if none, or all if @全体), then AI @mentions hand off automatically
  let mentioned: Vec<(WebGroupMember, WebAccount)> = if mention_all || explicit_hits.is_empty() {
    member_accounts.clone()
  } else if mode == "commander" {
    member_accounts.clone()
  } else if mode == "review" && explicit_hits.len() == 1 {
    let first_uuid = explicit_hits[0].1.uuid.clone();
    let mut ordered = vec![explicit_hits[0].clone()];
    for pair in &member_accounts {
      if pair.1.uuid != first_uuid {
        ordered.push(pair.clone());
      }
    }
    ordered
  } else {
    explicit_hits.clone()
  };

  let shared_ctx = group.shared_context.clone();
  let group_id = group.id.clone();
  let commander_uuid_cfg = if mode == "commander" && explicit_hits.len() == 1 && !mention_all {
    Some(explicit_hits[0].1.uuid.clone())
  } else {
    group.commander_uuid.clone()
  };
  let req_attachments = req.attachments;
  let owner_username = user.username.clone();
  let gp = state.settings.read().await.group_prompts.clone();
  let gp_def = GroupPromptTemplates::default();
  let pick_hint = |custom: &str, def: &str| -> String {
    if custom.trim().is_empty() { def.to_string() } else { custom.trim().to_string() }
  };
  let parallel_hint = pick_hint(&gp.parallel_hint, &gp_def.parallel_hint);
  let review_hint = pick_hint(&gp.review_hint, &gp_def.review_hint);
  let a2a_hint = pick_hint(&gp.a2a_hint, &gp_def.a2a_hint);
  let cmd_plan_hint = pick_hint(&gp.commander_plan_hint, &gp_def.commander_plan_hint);
  let cmd_synth_hint = pick_hint(&gp.commander_synth_hint, &gp_def.commander_synth_hint);

  let sse_stream = stream! {
    let mut collected_replies: Vec<(String, String)> = Vec::new();

    if mode == "commander" && mentioned.len() >= 2 {
      use crate::group_orchestrator::{
        build_commander_synthesis_instruction, build_commander_system_instruction,
        build_worker_task_instruction, parse_commander_plan, slot_label, CommanderPlan,
        CommanderWorker,
      };
      let cmd_idx = commander_uuid_cfg
        .as_deref()
        .and_then(|cid| mentioned.iter().position(|(_, a)| a.uuid == cid))
        .unwrap_or(0);
      let (cmd_member, cmd_acct) = mentioned[cmd_idx].clone();
      let cmd_key = acct_to_storage_key(&cmd_acct);
      let is_cmd_hark = cmd_acct.provider_id == "hark";

      let worker_pairs: Vec<(WebGroupMember, WebAccount)> = mentioned
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != cmd_idx)
        .map(|(_, pair)| pair.clone())
        .collect();
      let orch_workers: Vec<CommanderWorker> = worker_pairs
        .iter()
        .enumerate()
        .map(|(i, (m, a))| CommanderWorker {
          key: acct_to_storage_key(a),
          slot: slot_label(i),
          alias: a.alias.clone(),
          provider_short: provider_display_name(&a.provider_id).to_string(),
          display_tag: a.alias.clone(),
          role: if m.role_prompt.trim().is_empty() { None } else { Some(m.role_prompt.trim().to_string()) },
        })
        .collect();

      let cmd_ctx = build_group_context_pack(&group, &member_accounts, &cmd_acct, &cmd_member);
      let plan_prompt = format!(
        "{cmd_ctx}[指挥官拆解要求]\n{cmd_plan_hint}\n\n{}",
        build_commander_system_instruction(1, 2, &prompt, &orch_workers, is_cmd_hark)
      );

      let plan_key = format!("cmd_plan_{}", cmd_acct.uuid);
      let plan_alias = format!("{}（指挥官拆解）", cmd_acct.alias);
      yield Ok::<Event, Infallible>(Event::default().event("member_start").data(json!({
        "accountUuid": plan_key,
        "alias": plan_alias,
        "providerId": cmd_acct.provider_id
      }).to_string()));

      let (ptx, mut prx) = mpsc::unbounded_channel::<String>();
      let st1 = state.clone();
      let ac1 = cmd_acct.clone();
      let atts1 = req_attachments.clone();
      let cmd_role = cmd_member.role_prompt.clone();
      let mut h1 = AbortOnDrop(tokio::spawn(async move {
        run_account_turn(&st1, &ac1, &plan_prompt, Some(&cmd_role), &atts1, false, ptx).await
      }));
      let mut last_p = String::new();
      while let Some(c) = prx.recv().await {
        if c != last_p {
          last_p = c.clone();
          yield Ok(Event::default().event("member_delta").data(json!({
            "accountUuid": plan_key,
            "alias": plan_alias,
            "text": c
          }).to_string()));
        }
      }
      let plan_text = match (&mut h1.0).await {
        Ok(Ok((txt, media))) => {
          let _ = maybe_apply_ai_note_appends(&state, &owner_username, &txt).await;
          let msg = ChatMessage {
            id: Uuid::new_v4().to_string(),
            role: "assistant".to_string(),
            content: txt.clone(),
            sender_name: Some(plan_alias.clone()),
            provider_id: Some(cmd_acct.provider_id.clone()),
            account_uuid: Some(plan_key.clone()),
            media,
            created_at_ms: now_ms(),
          };
          append_group_msg(&state, &group_id, msg.clone()).await;
          yield Ok(Event::default().event("member_done").data(serde_json::to_string(&msg).unwrap_or_default()));
          txt
        }
        Ok(Err(e)) => {
          yield Ok(Event::default().event("member_error").data(json!({ "accountUuid": plan_key, "alias": plan_alias, "error": e }).to_string()));
          String::new()
        }
        Err(e) => {
          yield Ok(Event::default().event("member_error").data(json!({ "accountUuid": plan_key, "alias": plan_alias, "error": e.to_string() }).to_string()));
          String::new()
        }
      };

      // Parse commander plan with original group_orchestrator (up to 2 rounds)
      let mut current_plan = parse_commander_plan(&plan_text, &orch_workers, &cmd_key);
      // Fallback: if commander wrote substantive plan text without strict @tag lines AND prompt is not a short greeting
      if matches!(current_plan, CommanderPlan::FinalAnswer(_))
        && !plan_text.trim().is_empty()
        && prompt.chars().count() > 10
        && (plan_text.contains("分工") || plan_text.contains("子任务") || plan_text.contains("负责"))
      {
        let fallback_tasks = orch_workers
          .iter()
          .map(|w| crate::group_orchestrator::CommanderDispatch {
            target_member: w.key.clone(),
            target_slot: w.slot.clone(),
            target_alias: w.alias.clone(),
            target_display_tag: w.display_tag.clone(),
            instruction: format!("请根据指挥官的整体分工方案，聚焦完成属于「{}」的任务：\n{}", w.alias, plan_text),
          })
          .collect();
        current_plan = CommanderPlan::Dispatch {
          summary: String::new(),
          tasks: fallback_tasks,
        };
      }

      for round in 1u8..=2u8 {
        let tasks = match current_plan {
          CommanderPlan::Dispatch { tasks, .. } if !tasks.is_empty() => tasks,
          _ => break,
        };

        let (ev_tx, mut ev_rx) = mpsc::unbounded_channel::<(String, Value)>();
        let mut worker_handles = Vec::new();
        let round_results: std::sync::Arc<tokio::sync::Mutex<Vec<(String, String, Result<String, String>)>>> =
          std::sync::Arc::new(tokio::sync::Mutex::new(Vec::new()));

        for task in tasks {
          let Some((member, acct)) = worker_pairs.iter().find(|(_, a)| a.uuid == task.target_member.uuid).cloned() else {
            continue;
          };
          let w_ctx = build_group_context_pack(&group, &member_accounts, &acct, &member);
          let w_prompt = format!(
            "{w_ctx}{}",
            build_worker_task_instruction(&cmd_acct.alias, &prompt, &task.instruction, acct.provider_id == "hark")
          );
          let w_key = if round == 1 { acct.uuid.clone() } else { format!("{}_r{}", acct.uuid, round) };
          let _ = ev_tx.send(("member_start".to_string(), json!({
            "accountUuid": w_key,
            "alias": acct.alias,
            "providerId": acct.provider_id
          })));
          let st = state.clone();
          let ac = acct.clone();
          let gid = group_id.clone();
          let owner_u = owner_username.clone();
          let etx = ev_tx.clone();
          let atts_w = req_attachments.clone();
          let role_sys = member.role_prompt.clone();
          let rr = round_results.clone();
          let slot_c = task.target_slot.clone();
          let tag_c = task.target_display_tag.clone();
          worker_handles.push(AbortOnDrop(tokio::spawn(async move {
            let (tx2, mut rx2) = mpsc::unbounded_channel::<String>();
            let etx_d = etx.clone();
            let u_d = w_key.clone();
            let a_d = ac.alias.clone();
            let fwd = tokio::spawn(async move {
              let mut last = String::new();
              while let Some(c) = rx2.recv().await {
                if c != last {
                  last = c.clone();
                  let _ = etx_d.send(("member_delta".to_string(), json!({ "accountUuid": u_d, "alias": a_d, "text": c })));
                }
              }
            });
            let res = run_account_turn(&st, &ac, &w_prompt, Some(&role_sys), &atts_w, false, tx2).await;
            let _ = fwd.await;
            match res {
              Ok((text, media)) => {
                let _ = maybe_apply_ai_note_appends(&st, &owner_u, &text).await;
                rr.lock().await.push((slot_c, tag_c, Ok(text.clone())));
                let msg = ChatMessage {
                  id: Uuid::new_v4().to_string(),
                  role: "assistant".to_string(),
                  content: text,
                  sender_name: Some(ac.alias.clone()),
                  provider_id: Some(ac.provider_id.clone()),
                  account_uuid: Some(w_key.clone()),
                  media,
                  created_at_ms: now_ms(),
                };
                append_group_msg(&st, &gid, msg.clone()).await;
                let _ = etx.send(("member_done".to_string(), serde_json::to_value(&msg).unwrap_or_default()));
              }
              Err(e) => {
                rr.lock().await.push((slot_c, tag_c, Err(e.clone())));
                let _ = etx.send(("member_error".to_string(), json!({ "accountUuid": w_key, "alias": ac.alias, "error": e })));
              }
            }
          })));
        }
        drop(ev_tx);
        while let Some((ev_name, val)) = ev_rx.recv().await {
          yield Ok(Event::default().event(ev_name).data(val.to_string()));
        }
        for mut h in worker_handles {
          let _ = (&mut h.0).await;
        }

        // Commander synthesizes (with shared context, commander role, failure visibility & 2800-char cap)
        let res_list = round_results.lock().await.clone();
        if res_list.is_empty() {
          break;
        }
        let synth_body = build_commander_synthesis_instruction(round, 2, &prompt, &res_list, is_cmd_hark);
        let synth_prompt = if shared_ctx.trim().is_empty() {
          format!("[指挥官汇总要求]\n{cmd_synth_hint}\n\n{synth_body}")
        } else {
          format!("[群共享背景]\n{}\n\n[指挥官汇总要求]\n{cmd_synth_hint}\n\n{synth_body}", shared_ctx.trim())
        };
        let synth_key = format!("cmd_synth_{}_r{}", cmd_acct.uuid, round);
        let synth_alias = format!("{}（指挥官汇总）", cmd_acct.alias);
        yield Ok(Event::default().event("member_start").data(json!({
          "accountUuid": synth_key,
          "alias": synth_alias,
          "providerId": cmd_acct.provider_id
        }).to_string()));
        let (stx, mut srx) = mpsc::unbounded_channel::<String>();
        let st3 = state.clone();
        let ac3 = cmd_acct.clone();
        let cmd_role3 = cmd_member.role_prompt.clone();
        let mut h3 = AbortOnDrop(tokio::spawn(async move {
          run_account_turn(&st3, &ac3, &synth_prompt, Some(&cmd_role3), &[], false, stx).await
        }));
        let mut last_s = String::new();
        while let Some(c) = srx.recv().await {
          if c != last_s {
            last_s = c.clone();
            yield Ok(Event::default().event("member_delta").data(json!({
              "accountUuid": synth_key,
              "alias": synth_alias,
              "text": c
            }).to_string()));
          }
        }
        match (&mut h3.0).await {
          Ok(Ok((txt, media))) => {
            let _ = maybe_apply_ai_note_appends(&state, &owner_username, &txt).await;
            let msg = ChatMessage {
              id: Uuid::new_v4().to_string(),
              role: "assistant".to_string(),
              content: txt.clone(),
              sender_name: Some(synth_alias.clone()),
              provider_id: Some(cmd_acct.provider_id.clone()),
              account_uuid: Some(synth_key.clone()),
              media,
              created_at_ms: now_ms(),
            };
            append_group_msg(&state, &group_id, msg.clone()).await;
            yield Ok(Event::default().event("member_done").data(serde_json::to_string(&msg).unwrap_or_default()));
            if round < 2 {
              current_plan = parse_commander_plan(&txt, &orch_workers, &cmd_key);
            } else {
              break;
            }
          }
          Ok(Err(e)) => {
            yield Ok(Event::default().event("member_error").data(json!({ "accountUuid": synth_key, "alias": synth_alias, "error": e }).to_string()));
            break;
          }
          Err(e) => {
            yield Ok(Event::default().event("member_error").data(json!({ "accountUuid": synth_key, "alias": synth_alias, "error": e.to_string() }).to_string()));
            break;
          }
        }
      }
    } else if mode == "a2a" {
      // 1:1 port of original A2aRelay: AI-to-AI @mention handoff up to max_relay_hops
      let initial_targets: Vec<(WebGroupMember, WebAccount)> = if !mention_all && !explicit_hits.is_empty() {
        explicit_hits.clone()
      } else if mention_all {
        member_accounts.clone()
      } else {
        member_accounts.iter().take(1).cloned().collect()
      };

      let mut visited: Vec<String> = initial_targets.iter().map(|(_, a)| a.uuid.clone()).collect();
      // Queue items: (hop_depth, member, acct, relay_prompt, speaker_label_opt)
      let mut queue: std::collections::VecDeque<(u8, WebGroupMember, WebAccount, String, Option<String>)> =
        initial_targets
          .into_iter()
          .map(|(m, a)| (0u8, m, a, prompt.clone(), None))
          .collect();

      while let Some((hop_depth, member, acct, turn_input, from_speaker)) = queue.pop_front() {
        let mut full_prompt = build_group_context_pack(&group, &member_accounts, &acct, &member);
        full_prompt.push_str(&format!("[本轮协作模式指引]\n{a2a_hint}\n\n"));

        if hop_depth < max_relay_hops {
          let other_names = member_accounts
            .iter()
            .filter(|(_, a)| a.uuid != acct.uuid && !visited.iter().any(|v| v == &a.uuid))
            .map(|(_, a)| format!("@{}", a.alias))
            .collect::<Vec<_>>()
            .join("、");
          if !other_names.is_empty() {
            full_prompt.push_str(&format!(
              "[接力标记说明]\n当前为 A2A 自主接力模式（第 {hop_depth}/{max_relay_hops} 跳）。如需接力给其他成员继续处理，请在回答末尾原样附上完整 @标记（可选：{other_names}）；无需接力则不要写 @。\n\n"
            ));
          }
        } else {
          full_prompt.push_str(&format!(
            "[接力标记说明]\n已达到本轮最大接力跳数（第 {hop_depth}/{max_relay_hops} 跳），请直接完成本轮最终回复，不要再 @ 其他成员。\n\n"
          ));
        }

        if let Some(ref prev_who) = from_speaker {
          full_prompt.push_str(&format!("[上一跳「{prev_who}」交接内容]\n{turn_input}\n"));
        } else {
          full_prompt.push_str(&format!("[当前用户发言]\n{turn_input}\n"));
        }

        let stage_alias = if hop_depth == 0 {
          acct.alias.clone()
        } else {
          format!("{}（A2A 接力 #{hop_depth}）", acct.alias)
        };
        let stream_key = if hop_depth == 0 {
          acct.uuid.clone()
        } else {
          format!("{}_hop{hop_depth}", acct.uuid)
        };

        yield Ok::<Event, Infallible>(Event::default().event("member_start").data(json!({
          "accountUuid": stream_key,
          "alias": stage_alias,
          "providerId": acct.provider_id
        }).to_string()));

        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let st = state.clone();
        let ac = acct.clone();
        let role_sys = member.role_prompt.clone();
        let atts_c = if hop_depth == 0 { req_attachments.clone() } else { vec![] };
        let mut handle = AbortOnDrop(tokio::spawn(async move {
          run_account_turn(&st, &ac, &full_prompt, Some(&role_sys), &atts_c, false, tx).await
        }));

        let mut last = String::new();
        while let Some(chunk) = rx.recv().await {
          if chunk != last {
            last = chunk.clone();
            yield Ok(Event::default().event("member_delta").data(json!({
              "accountUuid": stream_key,
              "alias": stage_alias,
              "text": chunk
            }).to_string()));
          }
        }

        match (&mut handle.0).await {
          Ok(Ok((text, media))) => {
            let _ = maybe_apply_ai_note_appends(&state, &owner_username, &text).await;
            let msg = ChatMessage {
              id: Uuid::new_v4().to_string(),
              role: "assistant".to_string(),
              content: text.clone(),
              sender_name: Some(stage_alias.clone()),
              provider_id: Some(acct.provider_id.clone()),
              account_uuid: Some(stream_key.clone()),
              media,
              created_at_ms: now_ms(),
            };
            append_group_msg(&state, &group_id, msg.clone()).await;
            yield Ok(Event::default().event("member_done").data(serde_json::to_string(&msg).unwrap_or_default()));

            if hop_depth < max_relay_hops {
              let next_targets = select_a2a_relay_targets(&text, &acct.uuid, &member_accounts, &visited, 2);
              let snippet: String = text.trim().chars().take(2000).collect();
              for (nm, na) in next_targets {
                if !visited.iter().any(|v| v == &na.uuid) {
                  visited.push(na.uuid.clone());
                }
                queue.push_back((
                  hop_depth + 1,
                  nm,
                  na,
                  format!("原始用户请求：{prompt}\n\n请接力回应上一跳「{}」的协作结果：\n{snippet}", acct.alias),
                  Some(acct.alias.clone()),
                ));
              }
            }
          }
          Ok(Err(e)) => {
            yield Ok(Event::default().event("member_error").data(json!({
              "accountUuid": stream_key,
              "alias": stage_alias,
              "error": e
            }).to_string()));
          }
          Err(e) => {
            yield Ok(Event::default().event("member_error").data(json!({
              "accountUuid": stream_key,
              "alias": stage_alias,
              "error": e.to_string()
            }).to_string()));
          }
        }
      }
    } else if mode == "review" {
      // 1:1 port of original Review chain: Drafter -> Reviewer(s) -> Finalizer
      let total_n = mentioned.len();
      for (idx, (member, acct)) in mentioned.into_iter().enumerate() {
        let mut full_prompt = build_group_context_pack(&group, &member_accounts, &acct, &member);
        let stage_tag = if total_n <= 1 {
          ""
        } else if idx == 0 {
          "初始方案"
        } else if idx + 1 == total_n {
          "综合定稿"
        } else {
          "评审补充"
        };
        let stage_inst = if idx == 0 {
          "请针对「当前用户发言」给出清晰完整的初始方案与关键依据。".to_string()
        } else if idx + 1 == total_n {
          format!("{review_hint}\n你是第 {}/{total_n} 位（综合定稿），请结合以上前序初稿与评审意见，输出最终完整结论。", idx + 1)
        } else {
          format!("{review_hint}\n你是第 {}/{total_n} 位（评审补充），请审视前序内容并补充遗漏或优化建议。", idx + 1)
        };
        full_prompt.push_str(&format!("[本轮评审阶段]\n{stage_inst}\n\n"));
        full_prompt.push_str(&format!("[当前用户发言]\n{}\n", prompt));
        if !collected_replies.is_empty() {
          full_prompt.push_str("\n[本轮前序成员产出]\n");
          for (name, txt) in &collected_replies {
            let clip: String = txt.trim().chars().take(1800).collect();
            full_prompt.push_str(&format!("### 前稿（{name}）\n{clip}\n\n"));
          }
        }

        let display_alias = if stage_tag.is_empty() {
          acct.alias.clone()
        } else {
          format!("{}（{stage_tag}）", acct.alias)
        };
        yield Ok::<Event, Infallible>(Event::default().event("member_start").data(json!({
          "accountUuid": acct.uuid,
          "alias": display_alias,
          "providerId": acct.provider_id
        }).to_string()));

        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let st = state.clone();
        let ac = acct.clone();
        let role_sys = member.role_prompt.clone();
        let atts_c = req_attachments.clone();
        let mut handle = AbortOnDrop(tokio::spawn(async move {
          run_account_turn(&st, &ac, &full_prompt, Some(&role_sys), &atts_c, false, tx).await
        }));

        let mut last = String::new();
        while let Some(chunk) = rx.recv().await {
          if chunk != last {
            last = chunk.clone();
            yield Ok(Event::default().event("member_delta").data(json!({
              "accountUuid": acct.uuid,
              "alias": display_alias,
              "text": chunk
            }).to_string()));
          }
        }

        match (&mut handle.0).await {
          Ok(Ok((text, media))) => {
            let _ = maybe_apply_ai_note_appends(&state, &owner_username, &text).await;
            collected_replies.push((acct.alias.clone(), text.clone()));
            let msg = ChatMessage {
              id: Uuid::new_v4().to_string(),
              role: "assistant".to_string(),
              content: text,
              sender_name: Some(display_alias.clone()),
              provider_id: Some(acct.provider_id.clone()),
              account_uuid: Some(acct.uuid.clone()),
              media,
              created_at_ms: now_ms(),
            };
            append_group_msg(&state, &group_id, msg.clone()).await;
            yield Ok(Event::default().event("member_done").data(serde_json::to_string(&msg).unwrap_or_default()));
          }
          Ok(Err(e)) => {
            yield Ok(Event::default().event("member_error").data(json!({
              "accountUuid": acct.uuid,
              "alias": display_alias,
              "error": e
            }).to_string()));
          }
          Err(e) => {
            yield Ok(Event::default().event("member_error").data(json!({
              "accountUuid": acct.uuid,
              "alias": display_alias,
              "error": e.to_string()
            }).to_string()));
          }
        }
      }
    } else {
      // Parallel with full group context
      let (ev_tx, mut ev_rx) = mpsc::unbounded_channel::<(String, Value)>();
      let mut handles = Vec::new();
      for (member, acct) in mentioned {
        let mut full_prompt = build_group_context_pack(&group, &member_accounts, &acct, &member);
        full_prompt.push_str(&format!("[本轮协作模式指引]\n{parallel_hint}\n\n[当前用户发言]\n{}", prompt));

        let _ = ev_tx.send(("member_start".to_string(), json!({
          "accountUuid": acct.uuid,
          "alias": acct.alias,
          "providerId": acct.provider_id
        })));

        let st = state.clone();
        let ac = acct.clone();
        let gid = group_id.clone();
        let owner_u = owner_username.clone();
        let etx = ev_tx.clone();
        let role_sys = member.role_prompt.clone();
        let atts_c = req_attachments.clone();
        handles.push(AbortOnDrop(tokio::spawn(async move {
          let (ptx, mut prx) = mpsc::unbounded_channel::<String>();
          let etx_delta = etx.clone();
          let uuid_d = ac.uuid.clone();
          let alias_d = ac.alias.clone();
          let forward = tokio::spawn(async move {
            let mut last = String::new();
            while let Some(c) = prx.recv().await {
              if c != last {
                last = c.clone();
                let _ = etx_delta.send(("member_delta".to_string(), json!({
                  "accountUuid": uuid_d,
                  "alias": alias_d,
                  "text": c
                })));
              }
            }
          });
          let res = run_account_turn(&st, &ac, &full_prompt, Some(&role_sys), &atts_c, false, ptx).await;
          let _ = forward.await;
          match res {
            Ok((text, media)) => {
              let _ = maybe_apply_ai_note_appends(&st, &owner_u, &text).await;
              let msg = ChatMessage {
                id: Uuid::new_v4().to_string(),
                role: "assistant".to_string(),
                content: text,
                sender_name: Some(ac.alias.clone()),
                provider_id: Some(ac.provider_id.clone()),
                account_uuid: Some(ac.uuid.clone()),
                media,
                created_at_ms: now_ms(),
              };
              append_group_msg(&st, &gid, msg.clone()).await;
              let _ = etx.send(("member_done".to_string(), serde_json::to_value(&msg).unwrap_or_default()));
            }
            Err(e) => {
              let _ = etx.send(("member_error".to_string(), json!({
                "accountUuid": ac.uuid,
                "alias": ac.alias,
                "error": e
              })));
            }
          }
        })));
      }
      drop(ev_tx);
      while let Some((ev_name, val)) = ev_rx.recv().await {
        yield Ok(Event::default().event(ev_name).data(val.to_string()));
      }
      for mut h in handles {
        let _ = (&mut h.0).await;
      }
    }

    yield Ok(Event::default().event("group_done").data(json!({ "ok": true }).to_string()));
  };

  Sse::new(sse_stream)
    .keep_alive(KeepAlive::default())
    .into_response()
}

async fn append_group_msg(state: &AppState, group_id: &str, msg: ChatMessage) {
  {
    let mut groups = state.groups.write().await;
    if let Some(g) = groups.iter_mut().find(|g| g.id == group_id) {
      g.messages.push(msg);
      if g.messages.len() > 200 {
        let drain = g.messages.len() - 200;
        g.messages.drain(0..drain);
      }
      g.updated_at_ms = now_ms();
    }
  }
  let _ = state.save_groups().await;
}

// ==================== GLOBAL MARKDOWN NOTEBOOK ====================

async fn list_notes(State(state): State<AppState>, headers: HeaderMap) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let notes = state.notes.read().await;
  let visible: Vec<WebNote> = notes
    .iter()
    .filter(|n| user.role.is_admin() || n.owner == user.username)
    .cloned()
    .collect();
  Json(json!({ "notes": visible })).into_response()
}

#[derive(Deserialize)]
struct UpsertNoteReq {
  title: String,
  content: String,
  #[serde(default)]
  pinned: bool,
  #[serde(default)]
  tags: Vec<String>,
}

async fn create_note(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<UpsertNoteReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let note = WebNote {
    id: Uuid::new_v4().to_string(),
    owner: user.username,
    title: if req.title.trim().is_empty() {
      "未命名笔记".to_string()
    } else {
      req.title.trim().to_string()
    },
    content: req.content,
    pinned: req.pinned,
    tags: req.tags,
    updated_at_ms: now_ms(),
  };
  {
    let mut notes = state.notes.write().await;
    notes.insert(0, note.clone());
  }
  let _ = state.save_notes().await;
  Json(json!({ "ok": true, "note": note })).into_response()
}

async fn update_note(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
  Json(req): Json<UpsertNoteReq>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  let updated = {
    let mut notes = state.notes.write().await;
    let Some(n) = notes.iter_mut().find(|n| n.id == id) else {
      return json_err(StatusCode::NOT_FOUND, "笔记不存在");
    };
    if !user.role.is_admin() && n.owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权编辑该笔记");
    }
    n.title = req.title.trim().to_string();
    n.content = req.content;
    n.pinned = req.pinned;
    n.tags = req.tags;
    n.updated_at_ms = now_ms();
    n.clone()
  };
  let _ = state.save_notes().await;
  Json(json!({ "ok": true, "note": updated })).into_response()
}

async fn delete_note(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(id): Path<String>,
) -> Response {
  let user = match require_user(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  {
    let mut notes = state.notes.write().await;
    let Some(pos) = notes.iter().position(|n| n.id == id) else {
      return json_err(StatusCode::NOT_FOUND, "笔记不存在");
    };
    if !user.role.is_admin() && notes[pos].owner != user.username {
      return json_err(StatusCode::FORBIDDEN, "无权删除该笔记");
    }
    notes.remove(pos);
  }
  let _ = state.save_notes().await;
  Json(json!({ "ok": true })).into_response()
}

// ==================== ADMIN-ONLY ACCOUNT MANAGEMENT ====================

async fn admin_list_accounts(State(state): State<AppState>, headers: HeaderMap) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let accounts = state.accounts.read().await;
  let views: Vec<AdminAccountView> = accounts.iter().map(AdminAccountView::from).collect();
  Json(json!({ "accounts": views })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateAccountReq {
  provider_id: String,
  alias: String,
  #[serde(default = "default_true")]
  enabled: bool,
  #[serde(default)]
  cookie_header: String,
  #[serde(default)]
  dot_oauth: Option<DotOAuthCredentials>,
  #[serde(default)]
  base_url: String,
  #[serde(default)]
  api_key: String,
  #[serde(default)]
  model: String,
  #[serde(default)]
  system_prompt: String,
  #[serde(default)]
  proxy_url: Option<String>,
  #[serde(default)]
  timezone: Option<String>,
}

fn default_true() -> bool {
  true
}

async fn admin_create_account(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<CreateAccountReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let pid = req.provider_id.trim().to_ascii_lowercase();
  if !matches!(pid.as_str(), "muse" | "hark" | "cue" | "xiaodou" | "dot" | "openai_api") {
    return json_err(StatusCode::BAD_REQUEST, "不支持的渠道类型");
  }
  let alias = if req.alias.trim().is_empty() {
    format!("{} 账号", provider_display_name(&pid))
  } else {
    req.alias.trim().to_string()
  };

  let acct = WebAccount {
    uuid: Uuid::new_v4().to_string(),
    provider_id: pid,
    alias,
    enabled: req.enabled,
    cookie_header: req.cookie_header.trim().to_string(),
    dot_oauth: req.dot_oauth,
    base_url: req.base_url.trim().to_string(),
    api_key: req.api_key.trim().to_string(),
    model: req.model.trim().to_string(),
    system_prompt: req.system_prompt,
    proxy_url: req.proxy_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
    timezone: req.timezone.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
    email: None,
    online_status: "unknown".to_string(),
    last_error: None,
    quota_text: None,
    quota_percent: None,
    quota_detail: None,
    cue_agents: vec![],
    bound_thread_url: None,
    last_checked_ms: 0,
    created_at_ms: now_ms(),
  };

  let new_uuid = acct.uuid.clone();
  let should_check = acct.enabled
    && (!acct.cookie_header.is_empty() || acct.dot_oauth.is_some() || !acct.api_key.is_empty());
  let mut view = AdminAccountView::from(&acct);
  {
    let mut accounts = state.accounts.write().await;
    accounts.push(acct);
  }
  if let Err(e) = state.save_accounts().await {
    return json_err(StatusCode::INTERNAL_SERVER_ERROR, e);
  }
  if should_check {
    if let Ok(Ok(refreshed)) = tokio::time::timeout(
      std::time::Duration::from_secs(12),
      refresh_single_account(&state, &new_uuid),
    )
    .await
    {
      view = refreshed;
    }
  }
  Json(json!({ "ok": true, "account": view })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAccountReq {
  alias: Option<String>,
  enabled: Option<bool>,
  cookie_header: Option<String>,
  dot_oauth: Option<DotOAuthCredentials>,
  base_url: Option<String>,
  api_key: Option<String>,
  model: Option<String>,
  system_prompt: Option<String>,
  proxy_url: Option<String>,
  timezone: Option<String>,
}

async fn admin_update_account(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(uuid): Path<String>,
  Json(req): Json<UpdateAccountReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let cred_updated = req
    .cookie_header
    .as_deref()
    .is_some_and(|s| !s.trim().is_empty())
    || req.dot_oauth.is_some()
    || req.api_key.as_deref().is_some_and(|s| !s.trim().is_empty())
    || req.proxy_url.is_some();
  let mut view = {
    let mut accounts = state.accounts.write().await;
    let Some(a) = accounts.iter_mut().find(|a| a.uuid == uuid) else {
      return json_err(StatusCode::NOT_FOUND, "账号不存在");
    };
    if let Some(alias) = req.alias {
      if !alias.trim().is_empty() {
        a.alias = alias.trim().to_string();
      }
    }
    if let Some(en) = req.enabled {
      a.enabled = en;
    }
    if let Some(cookie) = req.cookie_header {
      if !cookie.trim().is_empty() {
        a.cookie_header = cookie.trim().to_string();
      }
    }
    if let Some(oauth) = req.dot_oauth {
      a.dot_oauth = Some(oauth);
    }
    if let Some(base_url) = req.base_url {
      a.base_url = base_url.trim().to_string();
    }
    if let Some(api_key) = req.api_key {
      if !api_key.trim().is_empty() {
        a.api_key = api_key.trim().to_string();
      }
    }
    if let Some(model) = req.model {
      a.model = model.trim().to_string();
    }
    if let Some(sp) = req.system_prompt {
      a.system_prompt = sp;
    }
    if let Some(px) = req.proxy_url {
      a.proxy_url = if px.trim().is_empty() { None } else { Some(px.trim().to_string()) };
    }
    if let Some(tz) = req.timezone {
      a.timezone = if tz.trim().is_empty() { None } else { Some(tz.trim().to_string()) };
    }
    AdminAccountView::from(&*a)
  };
  let _ = state.save_accounts().await;
  if cred_updated && view.enabled {
    if let Ok(Ok(refreshed)) = tokio::time::timeout(
      std::time::Duration::from_secs(12),
      refresh_single_account(&state, &uuid),
    )
    .await
    {
      view = refreshed;
    }
  }
  Json(json!({ "ok": true, "account": view })).into_response()
}

async fn admin_delete_account(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(uuid): Path<String>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  {
    let mut accounts = state.accounts.write().await;
    accounts.retain(|a| a.uuid != uuid);
  }
  let _ = state.save_accounts().await;
  Json(json!({ "ok": true })).into_response()
}

fn used_to_remaining(used_pct: Option<u8>, quota_text: Option<&str>) -> Option<f64> {
  if let Some(u) = used_pct {
    return Some((100.0 - (u as f64)).clamp(0.0, 100.0));
  }
  if let Some(qt) = quota_text {
    let t = qt.trim();
    if t == "剩余 0" || t == "剩余0" || t.ends_with("剩余 0") {
      return Some(0.0);
    }
  }
  None
}

async fn refresh_single_account(state: &AppState, uuid: &str) -> Result<AdminAccountView, String> {
  let acct = {
    let accounts = state.accounts.read().await;
    accounts
      .iter()
      .find(|a| a.uuid == uuid)
      .cloned()
      .ok_or_else(|| "账号不存在".to_string())?
  };
  let proxy_url = state.effective_proxy_url(&acct).await;

  let (status, err, email, q_text, q_pct, q_detail) = match acct.provider_id.as_str() {
    "muse" => match crate::protocol_muse::fetch_account_status(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => {
        let rem = used_to_remaining(s.quota_percent, s.quota_text.as_deref());
        ("online", None, None, s.quota_text, rem, s.quota_detail)
      }
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "hark" => match crate::protocol_hark::fetch_account_status(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => {
        let rem = used_to_remaining(s.quota_percent, s.quota_text.as_deref());
        ("online", None, s.email.or(s.name), s.quota_text, rem, s.quota_detail)
      }
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "cue" => match crate::protocol_cue::check_session(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => {
        let rem = used_to_remaining(s.quota_percent, s.quota_text.as_deref());
        ("online", None, s.email.or(s.name), s.quota_text, rem, s.quota_detail)
      }
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "dot" => {
      if let Some(ref oauth) = acct.dot_oauth {
        let sess = oauth.to_session_info();
        let q = crate::protocol_dot::fetch_dot_quota(proxy_url.as_ref(), &sess).await;
        (
          "online",
          None,
          sess.email.or(sess.display_name),
          q.summary,
          q.remaining_percent.map(|p| p as f64),
          q.detail,
        )
      } else {
        match crate::protocol_dot::fetch_session_info(proxy_url.as_ref(), &acct.cookie_header).await {
          ProtocolOutcome::Ok(sess) => {
            let q = crate::protocol_dot::fetch_dot_quota(proxy_url.as_ref(), &sess).await;
            (
              "online",
              None,
              sess.email.or(sess.display_name),
              q.summary,
              q.remaining_percent.map(|p| p as f64),
              q.detail,
            )
          }
          ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
          ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
          ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
        }
      }
    }
    "xiaodou" => match crate::protocol_xiaodou::fetch_account_status(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => {
        let rem = used_to_remaining(s.quota_percent, s.quota_text.as_deref());
        ("online", None, s.name.or(s.mobile), s.quota_text, rem, s.quota_detail)
      }
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "openai_api" => {
      if acct.base_url.trim().is_empty() || acct.model.trim().is_empty() {
        ("error", Some("请配置 Base URL 和模型名称".to_string()), None, None, None, None)
      } else {
        ("online", None, Some(acct.model.clone()), Some("API 就绪".to_string()), Some(100.0), None)
      }
    }
    _ => ("unknown", None, None, None, None, None),
  };

  let view = {
    let mut accounts = state.accounts.write().await;
    let a = accounts
      .iter_mut()
      .find(|a| a.uuid == uuid)
      .ok_or_else(|| "账号不存在".to_string())?;
    a.online_status = status.to_string();
    a.last_error = err;
    if email.is_some() {
      a.email = email;
    }
    if q_text.is_some() {
      a.quota_text = q_text;
    }
    if q_pct.is_some() {
      a.quota_percent = q_pct;
    }
    if q_detail.is_some() {
      a.quota_detail = q_detail;
    }
    a.last_checked_ms = now_ms();
    AdminAccountView::from(&*a)
  };
  let _ = state.save_accounts().await;
  Ok(view)
}

async fn admin_refresh_account(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(uuid): Path<String>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  match refresh_single_account(&state, &uuid).await {
    Ok(view) => Json(json!({ "ok": true, "account": view })).into_response(),
    Err(e) => json_err(StatusCode::BAD_REQUEST, e),
  }
}

async fn admin_check_proxies(State(state): State<AppState>, headers: HeaderMap) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let accounts = state.accounts.read().await.clone();
  let mut tasks = Vec::new();
  for a in accounts {
    let st = state.clone();
    tasks.push(tokio::spawn(async move {
      let proxy_url = st.effective_proxy_url(&a).await;
      let proxy_label = proxy_url
        .as_ref()
        .map(|u| u.as_str().to_string())
        .unwrap_or_else(|| "直连".to_string());
      let started = std::time::Instant::now();
      let res = match crate::protocol_client::build_protocol_http_client(proxy_url.as_ref(), 6) {
        Ok(client) => client.get("https://www.gstatic.com/generate_204").send().await.map_err(|e| e.to_string()),
        Err(e) => Err(e),
      };
      let latency_ms = started.elapsed().as_millis() as u64;
      match res {
        Ok(resp) if resp.status().as_u16() < 400 => json!({
          "uuid": a.uuid,
          "ok": true,
          "latencyMs": latency_ms,
          "proxyUsed": proxy_label
        }),
        Ok(resp) => json!({
          "uuid": a.uuid,
          "ok": false,
          "latencyMs": latency_ms,
          "proxyUsed": proxy_label,
          "error": format!("HTTP {}", resp.status().as_u16())
        }),
        Err(e) => json!({
          "uuid": a.uuid,
          "ok": false,
          "latencyMs": latency_ms,
          "proxyUsed": proxy_label,
          "error": e.chars().take(60).collect::<String>()
        }),
      }
    }));
  }
  let mut results = Vec::new();
  for t in tasks {
    if let Ok(v) = t.await {
      results.push(v);
    }
  }
  Json(json!({ "ok": true, "results": results })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReorderAccountsReq {
  uuids: Vec<String>,
}

async fn admin_reorder_accounts(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<ReorderAccountsReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  {
    let mut accounts = state.accounts.write().await;
    let mut reordered = Vec::with_capacity(accounts.len());
    for id in &req.uuids {
      if let Some(pos) = accounts.iter().position(|a| a.uuid == *id) {
        reordered.push(accounts.remove(pos));
      }
    }
    reordered.append(&mut accounts);
    *accounts = reordered;
  }
  if let Err(e) = state.save_accounts().await {
    return json_err(StatusCode::INTERNAL_SERVER_ERROR, e);
  }
  Json(json!({ "ok": true })).into_response()
}

async fn admin_refresh_all_accounts(State(state): State<AppState>, headers: HeaderMap) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let uuids: Vec<String> = state
    .accounts
    .read()
    .await
    .iter()
    .filter(|a| a.enabled)
    .map(|a| a.uuid.clone())
    .collect();
  let mut results = Vec::new();
  for u in uuids {
    if let Ok(v) = refresh_single_account(&state, &u).await {
      results.push(v);
    }
  }
  Json(json!({ "ok": true, "accounts": results })).into_response()
}

async fn admin_sync_cue_agents(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(uuid): Path<String>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let acct = {
    let accounts = state.accounts.read().await;
    match accounts.iter().find(|a| a.uuid == uuid).cloned() {
      Some(a) => a,
      None => return json_err(StatusCode::NOT_FOUND, "账号不存在"),
    }
  };
  let proxy_url = state.effective_proxy_url(&acct).await;
  match crate::protocol_cue::list_cue_agents(proxy_url.as_ref(), &acct.cookie_header).await {
    ProtocolOutcome::Ok(agents) => {
      {
        let mut accounts = state.accounts.write().await;
        if let Some(a) = accounts.iter_mut().find(|a| a.uuid == uuid) {
          a.cue_agents = agents.clone();
        }
      }
      let _ = state.save_accounts().await;
      Json(json!({ "ok": true, "agents": agents })).into_response()
    }
    ProtocolOutcome::NeedsAuth(m) => json_err(StatusCode::UNAUTHORIZED, m),
    ProtocolOutcome::FallbackWebView(m) => json_err(StatusCode::BAD_GATEWAY, m),
    ProtocolOutcome::NeedsApproval { .. } => json_err(StatusCode::BAD_REQUEST, "需要审批"),
  }
}

// ==================== ADMIN ONBOARDING: XIAODOU QR & HARK PKCE ====================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProxyOptReq {
  proxy_url: Option<String>,
}

async fn admin_xiaodou_qr_start(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<ProxyOptReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let proxy_url = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok());
  match crate::protocol_xiaodou::create_qr_login(proxy_url.as_ref()).await {
    Ok(sess) => Json(json!({
      "ok": true,
      "token": sess.token,
      "qrPngBase64": sess.qr_data_url
    }))
    .into_response(),
    Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct XiaodouQrPollReq {
  token: String,
  proxy_url: Option<String>,
}

async fn admin_xiaodou_qr_poll(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<XiaodouQrPollReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let proxy_url = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok());
  match crate::protocol_xiaodou::poll_qr_login(proxy_url.as_ref(), &req.token).await {
    crate::protocol_xiaodou::XiaodouQrPollOutcome::New => {
      Json(json!({ "status": "pending" })).into_response()
    }
    crate::protocol_xiaodou::XiaodouQrPollOutcome::Scanned => {
      Json(json!({ "status": "scanned" })).into_response()
    }
    crate::protocol_xiaodou::XiaodouQrPollOutcome::Confirmed { cookies } => {
      let cookie_header = cookies
        .iter()
        .map(|c| format!("{}={}", c.name, c.value))
        .collect::<Vec<_>>()
        .join("; ");
      Json(json!({
        "status": "confirmed",
        "cookieHeader": cookie_header
      }))
      .into_response()
    }
    crate::protocol_xiaodou::XiaodouQrPollOutcome::Expired => {
      Json(json!({ "status": "expired" })).into_response()
    }
    crate::protocol_xiaodou::XiaodouQrPollOutcome::Refused => {
      Json(json!({ "status": "failed", "error": "手机端已拒绝登录" })).into_response()
    }
    crate::protocol_xiaodou::XiaodouQrPollOutcome::Error(e) => {
      Json(json!({ "status": "failed", "error": e })).into_response()
    }
  }
}

async fn admin_hark_oauth_start(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<ProxyOptReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let proxy_url = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok());
  let effective_proxy = if proxy_url.is_some() {
    proxy_url
  } else {
    state
      .settings
      .read()
      .await
      .default_proxy_url
      .as_deref()
      .and_then(|s| url::Url::parse(s).ok())
  };
  match crate::protocol_hark::start_hark_desktop_oauth(effective_proxy.as_ref(), "google", None).await
  {
    Ok(started) => {
      let nonce = started.pkce.nonce.clone();
      state.hark_oauth_pending.write().await.insert(nonce.clone(), started.pkce);
      Json(json!({ "ok": true, "nonce": nonce, "authUrl": started.browser_url })).into_response()
    }
    Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HarkRedeemReq {
  nonce: String,
  callback_url: String,
  proxy_url: Option<String>,
}

async fn admin_hark_oauth_redeem(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<HarkRedeemReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let Some(pkce) = state.hark_oauth_pending.write().await.remove(&req.nonce) else {
    return json_err(StatusCode::BAD_REQUEST, "OAuth 会话已过期，请重新发起");
  };
  let Ok(parsed_cb) = url::Url::parse(req.callback_url.trim()) else {
    return json_err(StatusCode::BAD_REQUEST, "无法解析回调链接");
  };
  let mut code_opt: Option<String> = None;
  let mut region_opt: Option<String> = None;
  for (k, v) in parsed_cb.query_pairs() {
    if k == "code" && !v.trim().is_empty() {
      code_opt = Some(v.to_string());
    } else if (k == "hark_region" || k == "region") && !v.trim().is_empty() {
      region_opt = Some(v.to_string());
    }
  }
  let Some(code) = code_opt else {
    return json_err(StatusCode::BAD_REQUEST, "回调链接中缺少 code 参数");
  };
  let effective_proxy = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok());
  let proxy = if effective_proxy.is_some() {
    effective_proxy
  } else {
    state
      .settings
      .read()
      .await
      .default_proxy_url
      .as_deref()
      .and_then(|s| url::Url::parse(s).ok())
  };
  match crate::protocol_hark::redeem_hark_desktop_code(
    proxy.as_ref(),
    &code,
    &pkce.verifier,
    region_opt.as_deref(),
  )
  .await
  {
    Ok(cookie_header) => Json(json!({ "ok": true, "cookieHeader": cookie_header })).into_response(),
    Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
  }
}

// ==================== ADMIN SETTINGS & STANDALONE USERS ====================

async fn admin_get_settings(State(state): State<AppState>, headers: HeaderMap) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let s = state.settings.read().await.clone();
  Json(json!({
    "settings": s,
    "defaultGroupPrompts": GroupPromptTemplates::default()
  }))
  .into_response()
}

async fn admin_update_settings(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<WebSettings>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  {
    let mut s = state.settings.write().await;
    *s = req.clone();
  }
  let _ = state.save_settings().await;
  Json(json!({ "ok": true, "settings": req })).into_response()
}

async fn admin_list_users(State(state): State<AppState>, headers: HeaderMap) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let users = state.users.read().await;
  let mut list: Vec<PublicUserInfo> = users.values().map(PublicUserInfo::from).collect();
  list.sort_by(|a, b| a.username.cmp(&b.username));
  Json(json!({ "users": list })).into_response()
}

#[derive(Deserialize)]
struct UpsertUserReq {
  username: String,
  password: Option<String>,
  role: UserRole,
  #[serde(default)]
  note: String,
  #[serde(default = "default_true")]
  enabled: bool,
}

async fn admin_upsert_user(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<UpsertUserReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let uname = req.username.trim().to_string();
  if uname.is_empty() || uname.len() > 32 {
    return json_err(StatusCode::BAD_REQUEST, "用户名长度需在 1-32 之间");
  }
  {
    let mut users = state.users.write().await;
    if let Some(existing) = users.get_mut(&uname) {
      if let Some(pw) = req.password.as_deref().filter(|p| !p.is_empty()) {
        existing.password_hash = hash_password(pw);
      }
      existing.role = req.role;
      existing.note = req.note;
      existing.enabled = req.enabled;
    } else {
      let Some(pw) = req.password.as_deref().filter(|p| p.len() >= 6) else {
        return json_err(StatusCode::BAD_REQUEST, "新建用户密码至少需要 6 位");
      };
      users.insert(
        uname.clone(),
        StoredUser {
          username: uname,
          password_hash: hash_password(pw),
          role: req.role,
          note: req.note,
          enabled: req.enabled,
          created_at_ms: now_ms(),
        },
      );
    }
  }
  let _ = state.save_users().await;
  Json(json!({ "ok": true })).into_response()
}

async fn admin_delete_user(
  State(state): State<AppState>,
  headers: HeaderMap,
  Path(username): Path<String>,
) -> Response {
  let actor = match require_admin(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  if actor.username == username {
    return json_err(StatusCode::BAD_REQUEST, "不能删除当前登录的管理员账号");
  }
  {
    let mut users = state.users.write().await;
    users.remove(&username);
  }
  let _ = state.save_users().await;
  Json(json!({ "ok": true })).into_response()
}

// ==================== V0.2: XIAODOU SMS, DOT OAUTH, .MAAM IMPORT, BOT WEBHOOK & BG QUOTA ====================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct XiaodouSmsSendReq {
  mobile: String,
  proxy_url: Option<String>,
}

async fn admin_xiaodou_sms_send(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<XiaodouSmsSendReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let proxy_url = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok());
  match crate::protocol_xiaodou::send_sms_code(proxy_url.as_ref(), &req.mobile).await {
    Ok(res) => {
      state
        .xiaodou_sms_pending
        .write()
        .await
        .insert(req.mobile.trim().to_string(), res.session_cookies);
      Json(json!({ "ok": true, "retryAfterSecs": res.retry_after_secs })).into_response()
    }
    Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct XiaodouSmsVerifyReq {
  mobile: String,
  code: String,
  proxy_url: Option<String>,
}

async fn admin_xiaodou_sms_verify(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<XiaodouSmsVerifyReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let pre_cookies = state
    .xiaodou_sms_pending
    .read()
    .await
    .get(req.mobile.trim())
    .cloned()
    .unwrap_or_default();
  let proxy_url = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok());
  match crate::protocol_xiaodou::verify_sms_login(
    proxy_url.as_ref(),
    &req.mobile,
    &req.code,
    &pre_cookies,
  )
  .await
  {
    Ok(res) => {
      state.xiaodou_sms_pending.write().await.remove(req.mobile.trim());
      let cookie_header = res
        .cookies
        .iter()
        .map(|c| format!("{}={}", c.name, c.value))
        .collect::<Vec<_>>()
        .join("; ");
      Json(json!({ "ok": true, "cookieHeader": cookie_header })).into_response()
    }
    Err(e) => json_err(StatusCode::BAD_REQUEST, e),
  }
}

async fn admin_dot_oauth_start(State(state): State<AppState>, headers: HeaderMap) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  use base64::Engine as _;
  use rand::RngCore as _;
  use sha2::Digest as _;

  let mut v_bytes = [0u8; 32];
  let mut s_bytes = [0u8; 16];
  rand::thread_rng().fill_bytes(&mut v_bytes);
  rand::thread_rng().fill_bytes(&mut s_bytes);
  let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(v_bytes);
  let challenge =
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(sha2::Sha256::digest(verifier.as_bytes()));
  let oauth_state = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(s_bytes);
  let redirect_uri = format!(
    "http://localhost:{}{}",
    crate::protocol_dot::DOT_OAUTH_PORTS[0],
    crate::protocol_dot::DOT_OAUTH_CALLBACK_PATH
  );
  let auth_url =
    crate::protocol_dot::build_oauth_authorize_url(&redirect_uri, &challenge, &oauth_state);
  state
    .dot_oauth_pending
    .write()
    .await
    .insert(oauth_state.clone(), (verifier, redirect_uri));
  Json(json!({
    "ok": true,
    "state": oauth_state,
    "authUrl": auth_url
  }))
  .into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DotOAuthExchangeReq {
  state: String,
  callback_input: String,
  proxy_url: Option<String>,
}

async fn admin_dot_oauth_exchange(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<DotOAuthExchangeReq>,
) -> Response {
  if let Err(r) = require_admin(&state, &headers).await {
    return r;
  }
  let Some((verifier, redirect_uri)) = state.dot_oauth_pending.write().await.remove(&req.state)
  else {
    return json_err(StatusCode::BAD_REQUEST, "Dot OAuth 会话已过期，请重新生成授权链接");
  };
  let parsed = match crate::protocol_dot::parse_manual_callback_input(&req.callback_input) {
    Ok(p) => p,
    Err(e) => return json_err(StatusCode::BAD_REQUEST, e),
  };
  let proxy = req
    .proxy_url
    .as_deref()
    .and_then(|s| url::Url::parse(s.trim()).ok())
    .or(None);
  let effective_proxy = if proxy.is_some() {
    proxy
  } else {
    state
      .settings
      .read()
      .await
      .default_proxy_url
      .as_deref()
      .and_then(|s| url::Url::parse(s).ok())
  };
  match parsed {
    crate::protocol_dot::DotManualCallbackInput::AccessToken(token) => {
      let creds = crate::protocol_dot::credentials_from_tokens(token, None, None, None);
      Json(json!({
        "ok": true,
        "dotOauth": creds,
        "email": creds.email,
        "planType": creds.plan_type
      }))
      .into_response()
    }
    crate::protocol_dot::DotManualCallbackInput::AuthCode { code, .. } => {
      match crate::protocol_dot::exchange_oauth_code(
        effective_proxy.as_ref(),
        &code,
        &verifier,
        &redirect_uri,
      )
      .await
      {
        Ok(creds) => Json(json!({
          "ok": true,
          "dotOauth": creds,
          "email": creds.email,
          "planType": creds.plan_type
        }))
        .into_response(),
        Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
      }
    }
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MaamImportReq {
  bundle_json: String,
  passphrase: String,
}

async fn admin_import_maam(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<MaamImportReq>,
) -> Response {
  let admin = match require_admin(&state, &headers).await {
    Ok(u) => u,
    Err(r) => return r,
  };
  match crate::maam_import::import_maam_backup(
    &state,
    &admin.username,
    &req.bundle_json,
    &req.passphrase,
  )
  .await
  {
    Ok(summary) => Json(json!({ "ok": true, "summary": summary })).into_response(),
    Err(e) => json_err(StatusCode::BAD_REQUEST, e),
  }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BotWebhookReq {
  #[serde(default)]
  secret: String,
  #[serde(default)]
  sender_id: String,
  prompt: String,
  #[serde(default)]
  provider_id: Option<String>,
}

async fn bot_webhook_handler(
  State(state): State<AppState>,
  headers: HeaderMap,
  Json(req): Json<BotWebhookReq>,
) -> Response {
  let settings = state.settings.read().await.clone();
  if !settings.bot_webhook_enabled {
    return json_err(StatusCode::FORBIDDEN, "外部机器人通道未启用");
  }
  let supplied_secret = headers
    .get("x-bot-secret")
    .and_then(|v| v.to_str().ok())
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .unwrap_or(req.secret.trim());
  if settings.bot_webhook_secret.trim().is_empty()
    || !crate::auth::constant_time_eq(
      supplied_secret.as_bytes(),
      settings.bot_webhook_secret.trim().as_bytes(),
    )
  {
    return json_err(StatusCode::UNAUTHORIZED, "Bot Secret 校验失败");
  }
  if !settings.bot_whitelist.is_empty()
    && !settings.bot_whitelist.iter().any(|w| w.trim() == req.sender_id.trim())
  {
    return json_err(StatusCode::FORBIDDEN, "发送者不在白名单中");
  }
  let pid = req
    .provider_id
    .as_deref()
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .unwrap_or(if settings.bot_default_provider.trim().is_empty() {
      "dot"
    } else {
      settings.bot_default_provider.trim()
    })
    .to_string();

  let selected = {
    let accounts = state.accounts.read().await;
    let mut cands: Vec<&WebAccount> = accounts
      .iter()
      .filter(|a| a.provider_id == pid && a.enabled && a.online_status != "needs_auth")
      .collect();
    cands.sort_by(|a, b| {
      b.quota_percent
        .unwrap_or(-1.0)
        .partial_cmp(&a.quota_percent.unwrap_or(-1.0))
        .unwrap_or(std::cmp::Ordering::Equal)
    });
    cands.first().cloned().cloned()
  };
  let Some(acct) = selected else {
    return json_err(StatusCode::NOT_FOUND, format!("渠道 {pid} 暂无可用账号"));
  };
  let (tx, _rx) = mpsc::unbounded_channel::<String>();
  match run_account_turn(&state, &acct, req.prompt.trim(), None, &[], false, tx).await {
    Ok((reply, media)) => Json(json!({
      "ok": true,
      "reply": reply,
      "alias": acct.alias,
      "providerId": acct.provider_id,
      "media": media
    }))
    .into_response(),
    Err(e) => json_err(StatusCode::BAD_GATEWAY, e),
  }
}

pub async fn run_background_quota_refresh(state: AppState) {
  let mut last_run = std::time::Instant::now();
  loop {
    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
    let mins = state.settings.read().await.quota_refresh_interval_mins;
    if mins == 0 {
      continue;
    }
    if last_run.elapsed().as_secs() < mins * 60 {
      continue;
    }
    last_run = std::time::Instant::now();
    let uuids: Vec<String> = state
      .accounts
      .read()
      .await
      .iter()
      .filter(|a| a.enabled && a.provider_id != "openai_api")
      .map(|a| a.uuid.clone())
      .collect();
    for u in uuids {
      let _ = refresh_single_account(&state, &u).await;
    }
  }
}
