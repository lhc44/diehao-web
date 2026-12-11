#![allow(dead_code, unused_imports, unused_variables)]

mod auth;
mod group_orchestrator;
mod group_transport;
mod maam_import;
mod platform;
mod protocol_client;
mod protocol_cue;
mod protocol_dot;
mod protocol_hark;
mod protocol_muse;
mod protocol_xiaodou;
mod providers;
mod proxy_bridge;
mod routes;
mod state;
mod storage;

use crate::state::AppState;
use std::net::SocketAddr;
use std::path::PathBuf;
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

#[tokio::main]
async fn main() {
  let bind_addr: SocketAddr = std::env::var("BIND_ADDR")
    .unwrap_or_else(|_| "0.0.0.0:8788".to_string())
    .parse()
    .expect("valid BIND_ADDR");
  let data_dir = PathBuf::from(std::env::var("DATA_DIR").unwrap_or_else(|_| "./data".to_string()));
  let static_dir = PathBuf::from(
    std::env::var("STATIC_DIR").unwrap_or_else(|_| "./static".to_string()),
  );

  let state = AppState::init(data_dir.clone());
  tokio::spawn(routes::run_background_quota_refresh(state.clone()));
  println!(
    "[diehao-web] starting on http://{} (data_dir={}, static_dir={}, trust_proxy_sso={})",
    bind_addr,
    data_dir.display(),
    static_dir.display(),
    state.auth.trust_proxy_sso
  );

  let index_file = static_dir.join("index.html");
  let spa = ServeDir::new(&static_dir).not_found_service(ServeFile::new(index_file));

  let app = routes::build_router(state)
    .fallback_service(spa)
    .layer(axum::extract::DefaultBodyLimit::max(50 * 1024 * 1024))
    .layer(
      CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any),
    );

  let listener = tokio::net::TcpListener::bind(bind_addr)
    .await
    .expect("failed to bind address");
  axum::serve(listener, app)
    .await
    .expect("server exited with error");
}
