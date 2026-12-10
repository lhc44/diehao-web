use base64::Engine;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use url::Url;

pub fn is_dynamic_rotating_proxy(proxy_url: &Url) -> bool {
  let raw = proxy_url.as_str();
  raw.contains("{rand}") || raw.contains("%7Brand%7D")
}

pub fn resolve_local_http_proxy(upstream: &Url) -> Result<Url, String> {
  Ok(upstream.clone())
}

pub fn resolve_media_http_proxy(upstream: &Url) -> Result<Url, String> {
  Ok(upstream.clone())
}

pub async fn connect_proxied_tcp(
  proxy_url: Option<&Url>,
  target_host: &str,
  target_port: u16,
) -> Result<TcpStream, String> {
  let Some(proxy) = proxy_url else {
    return TcpStream::connect((target_host, target_port))
      .await
      .map_err(|e| format!("直连 {target_host}:{target_port} 失败: {e}"));
  };

  let proxy_host = proxy
    .host_str()
    .ok_or_else(|| "代理地址缺少主机名".to_string())?;
  let proxy_port = proxy
    .port_or_known_default()
    .ok_or_else(|| "代理地址缺少端口".to_string())?;
  let mut stream = TcpStream::connect((proxy_host, proxy_port))
    .await
    .map_err(|e| format!("连接代理 {proxy_host}:{proxy_port} 失败: {e}"))?;

  match proxy.scheme().to_ascii_lowercase().as_str() {
    "http" | "https" => {
      let mut req = format!(
        "CONNECT {target_host}:{target_port} HTTP/1.1\r\nHost: {target_host}:{target_port}\r\nProxy-Connection: Keep-Alive\r\n"
      );
      if !proxy.username().is_empty() || proxy.password().is_some() {
        let cred = format!("{}:{}", proxy.username(), proxy.password().unwrap_or(""));
        let b64 = base64::engine::general_purpose::STANDARD.encode(cred.as_bytes());
        req.push_str(&format!("Proxy-Authorization: Basic {b64}\r\n"));
      }
      req.push_str("\r\n");
      stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| format!("发送 HTTP CONNECT 失败: {e}"))?;

      let mut buf = Vec::with_capacity(1024);
      let mut tmp = [0u8; 256];
      loop {
        let n = stream
          .read(&mut tmp)
          .await
          .map_err(|e| format!("读取代理响应失败: {e}"))?;
        if n == 0 {
          return Err("HTTP 代理在 CONNECT 握手期间断开连接".to_string());
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 8192 {
          break;
        }
      }
      let head = String::from_utf8_lossy(&buf);
      let first_line = head.lines().next().unwrap_or("");
      if !first_line.contains(" 200") {
        return Err(format!("HTTP 代理拒绝 CONNECT: {first_line}"));
      }
      Ok(stream)
    }
    "socks5" | "socks5h" => {
      let has_auth = !proxy.username().is_empty() || proxy.password().is_some();
      let methods: &[u8] = if has_auth { &[0x05, 0x02, 0x00, 0x02] } else { &[0x05, 0x01, 0x00] };
      stream
        .write_all(methods)
        .await
        .map_err(|e| format!("SOCKS5 握手发送失败: {e}"))?;
      let mut resp = [0u8; 2];
      stream
        .read_exact(&mut resp)
        .await
        .map_err(|e| format!("SOCKS5 握手响应失败: {e}"))?;
      if resp[0] != 0x05 {
        return Err("无效的 SOCKS5 协议版本".to_string());
      }
      if resp[1] == 0x02 {
        let u = proxy.username().as_bytes();
        let p = proxy.password().unwrap_or("").as_bytes();
        let mut auth = Vec::with_capacity(3 + u.len() + p.len());
        auth.push(0x01);
        auth.push(u.len() as u8);
        auth.extend_from_slice(u);
        auth.push(p.len() as u8);
        auth.extend_from_slice(p);
        stream
          .write_all(&auth)
          .await
          .map_err(|e| format!("SOCKS5 鉴权发送失败: {e}"))?;
        let mut aresp = [0u8; 2];
        stream
          .read_exact(&mut aresp)
          .await
          .map_err(|e| format!("SOCKS5 鉴权响应失败: {e}"))?;
        if aresp[1] != 0x00 {
          return Err("SOCKS5 用户名/密码认证失败".to_string());
        }
      } else if resp[1] != 0x00 {
        return Err(format!("SOCKS5 不支持的认证方式: {}", resp[1]));
      }

      let host_bytes = target_host.as_bytes();
      let mut connect = Vec::with_capacity(7 + host_bytes.len());
      connect.extend_from_slice(&[0x05, 0x01, 0x00, 0x03, host_bytes.len() as u8]);
      connect.extend_from_slice(host_bytes);
      connect.extend_from_slice(&target_port.to_be_bytes());
      stream
        .write_all(&connect)
        .await
        .map_err(|e| format!("SOCKS5 CONNECT 发送失败: {e}"))?;
      let mut cresp = [0u8; 4];
      stream
        .read_exact(&mut cresp)
        .await
        .map_err(|e| format!("SOCKS5 CONNECT 响应失败: {e}"))?;
      if cresp[1] != 0x00 {
        return Err(format!("SOCKS5 CONNECT 失败，错误码: {}", cresp[1]));
      }
      let skip = match cresp[3] {
        0x01 => 4 + 2,
        0x03 => {
          let mut l = [0u8; 1];
          stream.read_exact(&mut l).await.map_err(|e| e.to_string())?;
          l[0] as usize + 2
        }
        0x04 => 16 + 2,
        _ => return Err("SOCKS5 未知地址类型".to_string()),
      };
      let mut discard = vec![0u8; skip];
      stream.read_exact(&mut discard).await.map_err(|e| e.to_string())?;
      Ok(stream)
    }
    other => Err(format!("不支持的代理协议: {other}")),
  }
}
