use crate::auth::{
  hash_password, make_session_token, now_ms, resolve_request_user, verify_password, AuthUser,
  PublicUserInfo, StoredUser, UserRole, SESSION_COOKIE_NAME,
};
use crate::protocol_client::ProtocolOutcome;
use crate::state::{
  provider_display_name, AdminAccountView, AppState, ChatMessage, PublicAccountView, WebAccount,
  WebGroup, WebGroupMember, WebNote, WebSettings,
};
use crate::storage::{ExternalAgentKind, ExternalAgentRecord};
use async_stream::stream;
use axum::extract::{Path, State};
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
    .route("/api/chat/history/:target_id", get(get_chat_history).delete(clear_chat_history))
    .route("/api/chat/send", post(chat_send_sse))
    .route("/api/groups", get(list_groups).post(create_group))
    .route("/api/groups/:id", put(update_group).delete(delete_group))
    .route("/api/groups/:id/send", post(group_send_sse))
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
    .route(
      "/api/admin/accounts/:uuid/sync-cue-agents",
      post(admin_sync_cue_agents),
    )
    .route("/api/admin/xiaodou/qr/start", post(admin_xiaodou_qr_start))
    .route("/api/admin/xiaodou/qr/poll", post(admin_xiaodou_qr_poll))
    .route("/api/admin/hark/oauth/start", post(admin_hark_oauth_start))
    .route("/api/admin/hark/oauth/redeem", post(admin_hark_oauth_redeem))
    .route("/api/admin/settings", get(admin_get_settings).put(admin_update_settings))
    .route("/api/admin/users", get(admin_list_users).post(admin_upsert_user))
    .route("/api/admin/users/:username", delete(admin_delete_user))
    .with_state(state)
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

  Json(json!({
    "role": user.role,
    "providers": providers,
    "accounts": public_accounts
  }))
  .into_response()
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

async fn run_account_turn(
  state: &AppState,
  account: &WebAccount,
  prompt: &str,
  system_prompt_override: Option<&str>,
  clear_context: bool,
  progress_tx: mpsc::UnboundedSender<String>,
) -> Result<(String, Vec<crate::storage::GroupMediaAttachment>), String> {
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
        &[],
        Some(progress_tx),
        Some(&auto),
      )
      .await;
      outcome_to_result(outcome)
    }
    "hark" => {
      let outcome = crate::protocol_hark::send_and_poll_reply(
        proxy_url.as_ref(),
        &account.cookie_header,
        account.timezone.as_deref(),
        prompt,
        &[],
        account.bound_thread_url.as_deref(),
        Some(progress_tx),
      )
      .await;
      outcome_to_result(outcome)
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
        ProtocolOutcome::Ok(res) => Ok((res.reply.text, res.reply.media)),
        ProtocolOutcome::NeedsAuth(m) => Err(format!("需要重新登录: {m}")),
        ProtocolOutcome::FallbackWebView(m) => Err(format!("协议调用失败: {m}")),
        ProtocolOutcome::NeedsApproval { approval, .. } => {
          Err(format!("需要审批确认: {}", approval.display_hint.as_deref().unwrap_or("高危操作")))
        }
      }
    }
    "dot" => {
      let outcome = crate::protocol_dot::send_and_stream_reply(
        proxy_url.as_ref(),
        &account.cookie_header,
        prompt,
        account.bound_thread_url.as_deref(),
        Some(progress_tx),
      )
      .await;
      outcome_to_result(outcome)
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
      outcome_to_result(outcome)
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
      let reply = crate::group_transport::execute_openai_api_turn(&ext, sys, prompt, move |delta| {
        let _ = tx.send(delta);
      })
      .await?;
      Ok((reply, vec![]))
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
        b.quota_percent
          .unwrap_or(-1.0)
          .partial_cmp(&a.quota_percent.unwrap_or(-1.0))
          .unwrap_or(std::cmp::Ordering::Equal)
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

  let mut history = state.load_chat_history(&user.username, &history_key);
  let user_msg = ChatMessage {
    id: Uuid::new_v4().to_string(),
    role: "user".to_string(),
    content: prompt.clone(),
    sender_name: Some(user.username.clone()),
    provider_id: Some(account.provider_id.clone()),
    account_uuid: Some(account.uuid.clone()),
    media: vec![],
    created_at_ms: now_ms(),
  };
  history.push(user_msg);
  let _ = state.save_chat_history(&user.username, &history_key, &history);

  let (tx, mut rx) = mpsc::unbounded_channel::<String>();
  let state_clone = state.clone();
  let acct_clone = account.clone();
  let username_clone = user.username.clone();
  let clear_ctx = req.clear_context;

  let sse_stream = stream! {
    let meta = json!({
      "type": "meta",
      "accountUuid": acct_clone.uuid,
      "alias": acct_clone.alias,
      "providerId": acct_clone.provider_id,
      "providerName": provider_display_name(&acct_clone.provider_id)
    });
    yield Ok::<Event, Infallible>(Event::default().event("meta").data(meta.to_string()));

    let handle = tokio::spawn(async move {
      run_account_turn(&state_clone, &acct_clone, &prompt, None, clear_ctx, tx).await
    });

    let mut last_sent = String::new();
    while let Some(chunk) = rx.recv().await {
      if chunk != last_sent {
        last_sent = chunk.clone();
        let ev = json!({ "text": chunk });
        yield Ok(Event::default().event("delta").data(ev.to_string()));
      }
    }

    match handle.await {
      Ok(Ok((final_text, media))) => {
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
      media: vec![],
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

  // @mention routing
  let mentioned: Vec<(WebGroupMember, WebAccount)> = if prompt.contains("@全体") {
    member_accounts.clone()
  } else {
    let hits: Vec<_> = member_accounts
      .iter()
      .filter(|(_, a)| {
        prompt.contains(&format!("@{}", a.alias))
          || prompt.contains(&format!("@{}", a.provider_id))
      })
      .cloned()
      .collect();
    if hits.is_empty() {
      member_accounts.clone()
    } else {
      hits
    }
  };

  let mode = req.mode.unwrap_or_else(|| group.mode.clone());
  let shared_ctx = group.shared_context.clone();
  let group_id = group.id.clone();

  let sse_stream = stream! {
    let mut collected_replies: Vec<(String, String)> = Vec::new();

    if mode == "review" || mode == "a2a" {
      // Sequential chain
      for (member, acct) in mentioned {
        let mut full_prompt = String::new();
        if !shared_ctx.trim().is_empty() {
          full_prompt.push_str(&format!("[共享背景]\n{}\n\n", shared_ctx.trim()));
        }
        if !member.role_prompt.trim().is_empty() {
          full_prompt.push_str(&format!("[你的角色设定]\n{}\n\n", member.role_prompt.trim()));
        }
        full_prompt.push_str(&format!("[用户问题]\n{}\n", prompt));
        if !collected_replies.is_empty() {
          full_prompt.push_str(if mode == "review" {
            "\n[前序成员观点，请你评审并补充]\n"
          } else {
            "\n[前序成员接力成果，请继续推进]\n"
          });
          for (name, txt) in &collected_replies {
            full_prompt.push_str(&format!("--- {name} ---\n{txt}\n\n"));
          }
        }

        yield Ok::<Event, Infallible>(Event::default().event("member_start").data(json!({
          "accountUuid": acct.uuid,
          "alias": acct.alias,
          "providerId": acct.provider_id
        }).to_string()));

        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let st = state.clone();
        let ac = acct.clone();
        let role_sys = member.role_prompt.clone();
        let handle = tokio::spawn(async move {
          run_account_turn(&st, &ac, &full_prompt, Some(&role_sys), false, tx).await
        });

        let mut last = String::new();
        while let Some(chunk) = rx.recv().await {
          if chunk != last {
            last = chunk.clone();
            yield Ok(Event::default().event("member_delta").data(json!({
              "accountUuid": acct.uuid,
              "alias": acct.alias,
              "text": chunk
            }).to_string()));
          }
        }

        match handle.await {
          Ok(Ok((text, media))) => {
            collected_replies.push((acct.alias.clone(), text.clone()));
            let msg = ChatMessage {
              id: Uuid::new_v4().to_string(),
              role: "assistant".to_string(),
              content: text,
              sender_name: Some(acct.alias.clone()),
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
              "alias": acct.alias,
              "error": e
            }).to_string()));
          }
          Err(e) => {
            yield Ok(Event::default().event("member_error").data(json!({
              "accountUuid": acct.uuid,
              "alias": acct.alias,
              "error": e.to_string()
            }).to_string()));
          }
        }
      }
    } else {
      // Parallel (or commander fallback -> parallel + synthesis)
      let (ev_tx, mut ev_rx) = mpsc::unbounded_channel::<(String, Value)>();
      let mut handles = Vec::new();
      for (member, acct) in mentioned {
        let mut full_prompt = String::new();
        if !shared_ctx.trim().is_empty() {
          full_prompt.push_str(&format!("[共享背景]\n{}\n\n", shared_ctx.trim()));
        }
        if !member.role_prompt.trim().is_empty() {
          full_prompt.push_str(&format!("[你的角色设定]\n{}\n\n", member.role_prompt.trim()));
        }
        full_prompt.push_str(&prompt);

        let _ = ev_tx.send(("member_start".to_string(), json!({
          "accountUuid": acct.uuid,
          "alias": acct.alias,
          "providerId": acct.provider_id
        })));

        let st = state.clone();
        let ac = acct.clone();
        let gid = group_id.clone();
        let etx = ev_tx.clone();
        let role_sys = member.role_prompt.clone();
        handles.push(tokio::spawn(async move {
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
          let res = run_account_turn(&st, &ac, &full_prompt, Some(&role_sys), false, ptx).await;
          let _ = forward.await;
          match res {
            Ok((text, media)) => {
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
        }));
      }
      drop(ev_tx);
      while let Some((ev_name, val)) = ev_rx.recv().await {
        yield Ok(Event::default().event(ev_name).data(val.to_string()));
      }
      for h in handles {
        let _ = h.await;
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

  let view = AdminAccountView::from(&acct);
  {
    let mut accounts = state.accounts.write().await;
    accounts.push(acct);
  }
  if let Err(e) = state.save_accounts().await {
    return json_err(StatusCode::INTERNAL_SERVER_ERROR, e);
  }
  Json(json!({ "ok": true, "account": view })).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAccountReq {
  alias: Option<String>,
  enabled: Option<bool>,
  cookie_header: Option<String>,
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
  let view = {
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
      ProtocolOutcome::Ok(s) => (
        "online",
        None,
        None,
        s.quota_text,
        s.quota_percent.map(|p| p as f64),
        s.quota_detail,
      ),
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "hark" => match crate::protocol_hark::fetch_account_status(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => (
        "online",
        None,
        s.email.or(s.name),
        s.quota_text,
        s.quota_percent.map(|p| p as f64),
        s.quota_detail,
      ),
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "cue" => match crate::protocol_cue::check_session(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => (
        "online",
        None,
        s.email.or(s.name),
        s.quota_text,
        s.quota_percent.map(|p| p as f64),
        s.quota_detail,
      ),
      ProtocolOutcome::NeedsAuth(m) => ("needs_auth", Some(m), None, None, None, None),
      ProtocolOutcome::FallbackWebView(m) => ("error", Some(m), None, None, None, None),
      ProtocolOutcome::NeedsApproval { .. } => ("online", None, None, None, None, None),
    },
    "dot" => match crate::protocol_dot::fetch_session_info(proxy_url.as_ref(), &acct.cookie_header).await {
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
    },
    "xiaodou" => match crate::protocol_xiaodou::fetch_account_status(proxy_url.as_ref(), &acct.cookie_header).await {
      ProtocolOutcome::Ok(s) => (
        "online",
        None,
        s.name.or(s.mobile),
        s.quota_text,
        s.quota_percent.map(|p| p as f64),
        s.quota_detail,
      ),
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
  Json(json!({ "settings": s })).into_response()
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
