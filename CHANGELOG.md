# Changelog

## 0.4.0 — 2026-12-17

重写。入口只做装配，逻辑拆进 `src/`（context / http / session / login / usage / checkin / catalog / icon）。

- **登录续期（照桌面客户端 4.1.0）**：
  1. `GET /acx/user/users/current-user-info?includeToken=true&refresh=true` 滑动会话（响应 `data.token` 即新 JWT）；
  2. 401 后 `POST /ac/api/auth/loginDesktopClientByToken.action {desktopToken}` 换票；
  3. 再失败用登录时存下的 **RSA 密码密文** 走 `loginDesktopClient.action` 静默重登（`isSevenDaysValidity=true`）。
  三条都失败才判 `signIn: "expired"`。
- `expires` 改为 JWT 的 `exp`（实测 30 分钟），`refreshLead` 5 分钟 + `keepAlive`，宿主到点自动续。
- 额度 / 福利接口撞到 401/1015 时就地续期、重试一次，并把新会话 `client.auth.set` 写回账号。
- 新增登录方式「从本机超算客户端导入」：读 `%APPDATA%\scnet-client\config.json` 的 `accessToken` + `userInfo`，导入时先滑一次会话。
- 账号密码登录保存 `metadata.username` + `metadata.passwordCipher`（RSA 密文，不是明文），供静默重登复用。
- 去掉自己拦 fetch 的假流式实现：`loader` 直接给 `baseURL` + 活动 API Key，交给 OpenAI 兼容 SDK。

## 0.3.4 — 2026-12-08

- 三登录、额度进度条、每日福利领取。