# Changelog

## 0.4.3 — 2026-12-17

- 账号密码登录补齐客户端同款字段（`captcha` / `captchaKey` 空串），并对 `code 1014`
  给出可操作文案：用户名要填登录名（如 `actdly63ba`），不是手机号；忘记密码走短信验证码或客户端导入。
- 客户端导入支持 4.3.0 的 `autoLogin`（客户端「记住密码」）：磁盘会话过期时直接用存的账号密码重登，
  等价于客户端 `T()` 的兜底。
## 0.4.2 — 2026-12-17

- 修正固定券活动码：第二张是 `4BORvkfC`（原来写错了）。实机两张券都返回 `1001` = 已领过/当前不可领，属正常。
- 实机核对今日签到：活动 `8pL1aTrZ`（每日免费领 3000 万 Tokens · SCNet-Max · 7 天）已领取，
  SCNet-Max 余额 90,000,000（3 天份额），合计 1.9 亿 tokens。
## 0.4.1 — 2026-12-17

- 适配客户端 4.3.0 的签到：活动领取不变（published/list → redeem-status → claim-and-redeem），
  另加客户端在跑的「固定券」自动领取：`POST /acx/market/coupon/activity/redeem`
  - `2kFHnfgb`：couponCode = AES-128-ECB(BIOS 序列号, "1234567890abcdef") 的 hex
  - `4BORvkfC`：不带 couponCode
  - 返回 `code 1001` = 已领过/当前不可领，记进结果但不判失败
- 客户端导入支持 4.3.0：`desktopActiveSession.encrypted`（AES-256-GCM，密钥 = sha256(`["desktop-account/local-v1", userData, baseUrl, userId]`)）
  解出 `{accessToken, userInfo, cookies}`；旧版顶层 `accessToken` 继续兼容。
- token 过期时间优先读载荷里的 `expireTime`（桌面 token 7 天），老 JWT 仍读 `exp`。
- 实机核对：客户端 4.3.0 里「每日免费领 3000 万 Tokens（SCNet-Max，7 天）」就是活动 `8pL1aTrZ`，
  插件旧路径已可直接领；本次再补固定券两条。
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