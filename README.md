# 叠号 Web（Diehao Web）

基于 Rust (`axum`) + 原生 TypeScript 构建的 **全 Web 端多 AI 账号协同工作台**，面向自托管与团队共享场景，核心特色是 **管理员与授权人严格权限分离（RBAC）**。

> 本项目基于 [ldjx7/multi-agent-account-manager（叠号）](https://github.com/ldjx7/multi-agent-account-manager) 的原生协议直连模块（Apache-2.0）进行全服务端 Web 化改造，致谢原作者与 LINUX DO 开源社区。

## 核心特性

- **全 Web 端微信风格三栏工作台**：无需安装桌面/手机客户端，浏览器直接打开即可使用（支持深/浅色主题与移动端自适应）。
- **管理员 vs 授权人严格 RBAC 隔离**：
  - **管理员（`admin`）**：拥有完整账号管理权（新增/编辑/删除账号、录入 Cookie / API Key、小豆扫码登录、Hark PKCE OAuth、额度刷新、代理配置、系统设置与用户授权）。
  - **授权人（`user`）**：**仅有使用权**——只能使用单聊、智能切号（按最高剩余额度自动路由）、多 AI 群聊与个人 Markdown 笔记本；前端不渲染任何管理入口，后端所有 `/api/admin/*` 接口强制返回 `403 Forbidden`，聊天接口返回严格脱敏的账号视图，**零 Cookie / API Key / 代理地址暴露**。
- **全原生协议直连（无需 WebView / 浏览器内核）**：
  - **Muse · Meta**：Noise_XX_25519 + Protobuf 加密 WebSocket 原生直连与安全工具自动审批
  - **Hark**：原生会话收发 + PKCE OAuth 登录辅助 + 双上限额度同步
  - **Cue（`cue.im`）**：RPC + Socket.IO 流式通道 + 官方 Agent 同步
  - **小豆（豆包原生通道）**：原生协议流式对话 + **网页内二维码扫码 & 手机号短信验证码登录**
  - **ChatGPT · Dot**：原生 `aeon` 协议直连 + **官方 OAuth PKCE 回调辅助** + 5 小时/周限额与 Credits 同步
  - **OpenAI 兼容 API**：支持接入任意中转站、自建模型或网关
  - **`.maam` 加密备份一键导入**：兼容桌面/移动端叠号导出的 `.maam` 文件，AES-256-GCM 解密增量合并账号、Cookie、Dot OAuth、外部 API 与笔记
- **富媒体附件与多 AI 协同群聊**：
  - 单聊/群聊支持拖拽、粘贴、按钮上传图片/PDF/文档，聊天气泡支持 **PDF 在线预览弹窗**。
  - 群聊支持 **并行讨论**、**评审流**、**A2A 接力**、**🎖️ 指挥官派活（拆解 → 并行执行 → 汇总）** 四种模式、单成员独立人设及 `@成员` / `@全体` 点名路由。
- **进阶运维与体验**：
  - **后台定时静默刷额度**（可配 0/15/30/60/120 分钟）、**AI 读写与一键收藏全局笔记本**、**4 套 WebAudio 提示音（清脆琉璃/轻快气泡/温暖木琴/柔和钢琴）与浏览器系统通知**、**外部机器人 Webhook 转发接口（`POST /api/bot/webhook`，支持 QQ/微信机器人桥接与白名单）**。
- **双模式鉴权**：
  - **独立部署模式**（默认）：内置 PBKDF2-SHA256 + HMAC-SHA256 Cookie 登录与用户管理。
  - **反向代理 SSO 模式**（`TRUST_PROXY_SSO=true`）：配合 Nginx `auth_request` + `SSO_PROXY_SECRET` 无缝对接已有门户单点登录。

## 快速部署（Docker Compose）

```bash
git clone https://github.com/lhc44/diehao-web.git
cd diehao-web
ADMIN_USER=admin ADMIN_PASS=YourStrongPass123 docker compose up -d --build
```

启动后访问 `http://<你的服务器IP>:8788` 即可登录。

## 环境变量说明

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BIND_ADDR` | `0.0.0.0:8788` | 服务监听地址 |
| `DATA_DIR` | `/data` | 持久化数据目录（账号凭据、会话、群聊、笔记） |
| `ADMIN_USER` | `admin` | 独立模式初始管理员用户名 |
| `ADMIN_PASS` | `admin123456` | 独立模式初始管理员密码（首次启动生效） |
| `DEFAULT_OUTBOUND_PROXY` | *(空)* | 全局默认出站代理（如 `http://127.0.0.1:10808` 或 `socks5://...`） |
| `TRUST_PROXY_SSO` | `false` | 设为 `true` 时信任反向代理注入的 `X-Portal-User` / `X-Portal-Role` 请求头 |
| `SSO_PROXY_SECRET` | *(空)* | 反向代理共享密钥（校验 `X-Diehao-Proxy-Secret` 防伪造请求头） |

## 开源协议

基于 [Apache-2.0](LICENSE) 协议开源。
