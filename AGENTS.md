# AGENTS.md — magpie-scnet-proxy 执行者入口

先读这个再动代码。钩子字段契约见 `D:\项目\反代\baijiu666\magpie-PhanthyCode\HOOKS.md`。
任务：把超算互联网（SCNet）的 OpenAI 兼容网关接成 magpie 供应商，并且**像桌面客户端那样自己续登录**。

## 一、形状

```
agent (model: scnet-proxy/…) → magpie /v1/chat/completions
  → loader: baseURL https://api.scnet.cn/api/llm/v1, apiKey sk-…
     → 上游就是标准 chat completions（不再自己拦 fetch）

auth.refresh（到点自动跑）→ src/session.mjs renewSession
  1 current-user-info?includeToken=true&refresh=true
  2 loginDesktopClientByToken.action {desktopToken}
  3 loginDesktopClient.action {username, password:<RSA 密文>, encrypted:true, isSevenDaysValidity:true}
```

| 文件 | 负责 |
|---|---|
| `src/context.mjs` | 域名、端点、UA、客户端 RSA 公钥 |
| `src/http.mjs` | postForm / acx（Token 头 + Cookie）、ScnetError、isSessionError |
| `src/session.mjs` | JWT exp、RSA 密码加密、续期三链（renewSession） |
| `src/login.mjs` | 短信、密码、客户端导入、活动 API Key |
| `src/usage.mjs` | 免费额度 → magpie 窗口（used/amount/limit/runsOutAt/runsOut；到期作废不是周期重置，不写 resetsAt） |
| `src/checkin.mjs` | 每日福利领取 |
| `src/catalog.mjs` / `src/icon.mjs` | 静态模型表 / 图标（icon 与 package.json magpie.icon 必须同值） |
| `index.mjs` | 只做装配：config / auth(loader/usage/checkin/refresh/methods) / provider.models |

## 二、上游事实（2026-12-17 从客户端 4.1.0 反查 + 实测）

客户端 `dist-electron/main/index.js` 的 auth 模块（`H6`/`Vb`/`fV` 三个 chunk）：

1. **请求头**：客户端在 `webRequest.onBeforeSendHeaders` 里给 snnet 域注入 `token: <accessToken>`；
   插件等价写法是 `Token: <jwt>` + `Cookie: <jsessionid>`。
2. **登录接口**（表单 `application/x-www-form-urlencoded`）：
   - 发码 `POST /ac/api/auth/sendDesktopClientPhoneCode.action` `{phoneNum}`
   - 验证码登录 `POST /ac/api/auth/loginDesktopClientByPhoneCode.action` `{messageCode, isSevenDaysValidity:"true"}`（带回发码的 Cookie）
   - 密码登录 `POST /ac/api/auth/loginDesktopClient.action` `{username, password, encrypted:"true", isSevenDaysValidity:"true"}`
     —— `password` 是客户端内置公钥（512-bit RSA，`SCNET_PUBLIC_KEY`）的 PKCS1 密文 base64
   - token 登录 `POST /ac/api/auth/loginDesktopClientByToken.action` `{desktopToken}`
   返回里 JWT 在 `data["X-Jwt-Access-Token"]`，实测 JWT `exp` 比 `iat` 晚 **30 分钟**（写的是毫秒）。
3. **续期**（客户端 `M()` / `T()`）：
   - `GET /acx/user/users/current-user-info?includeToken=true&refresh=true` → 响应 `data.token` 是新 JWT；
   - 401 后 `loginDesktopClientByToken`，失败再走账号密码重登（客户端从 safeStorage 里取记住的密码）；
   - 客户端每 **30 小时**校验一次，唤醒时也校验；JWT 本身只有 30 分钟，所以续期必须靠上面这条链。
4. **活动 API Key**：`POST /acx/llm/api-key/createActivityApiKey {}` → `{apiKey:"sk-…"}`，模型网关只认它。
5. **额度**：`GET /acx/llm/account/config/status` → `accountId`；`POST /acx/charge/account/llmapi/resource/list/statistics {accountId}`
   → `data.list[]` 的 `purchaseCount`（总量）/`balance`（剩余）/`expireTime`/`status`。
6. **福利**：`/acx/operation/market/activity/published/list` → `records[]`；
   `/acx/market/coupon/redeem-status`（`status` 0 未领、20 已领）→ `/acx/market/coupon/claim-and-redeem {activityCode}`。
7. **客户端磁盘登录态**：`%APPDATA%\scnet-client\config.json` 的 `accessToken` + `userInfo`（含 `tokenList` 集群 token）。
   客户端自己续期成功后会写回这里，所以「导入」拿到的往往就是刚续过的。
8. **客户端 4.3.0 的会话存储变了**：`config.json` 只剩 `desktopActiveSession: {baseUrl, userId, userName, lastUsedAt, encrypted}`。
   `encrypted` = `local:` + base64(nonce12 + tag16 + ciphertext)，AES-256-GCM，
   密钥 = sha256(JSON.stringify(`["desktop-account/local-v1", userData, baseUrl, userId]`))。
   解开是 `{accessToken, userInfo, cookies}`；`cookies` 是 `{0:["jsessionid","jsessionid=…"],1:["Token","Token=…"]}`，
   Cookie 头要把每项第二个元素拼起来。这版 token 载荷是 `{userId, user, expireTime(ms 字符串), role}`，有效期 **7 天**（不是 30 分钟）。
9. **每日签到（4.3.0）**：活动还是 `published/list`→`redeem-status`→`claim-and-redeem`；
   客户端另外会自动领两张固定券 `POST /acx/market/coupon/activity/redeem`：
   `2kFHnfgb` 的 couponCode = AES-128-ECB(BIOS 序列号, key `1234567890abcdef`) 的 hex，`4BORvkfC` 不带 couponCode；
   `code 1001` = 已领过/不可领。序列号取法和客户端一样：`wmic bios get serialnumber /value`，取不到再 `powershell (Get-CimInstance Win32_BIOS).SerialNumber`。

## 三、静默坑

| # | 症状 | 判据 |
|---|---|---|
| 1 | 卡片显示「额度读取失败 / 用户未登录」 | 网页 JWT 30 分钟就过期，必须走 renewSession；别把 `expires` 写成 +30 天 |
| 2 | 续期一直 401 | 短信登录没有密码密文，第三条链走不通；登录结果里要存 `metadata.username/passwordCipher` |
| 3 | 密码登录 400 | 密码必须 RSA/PKCS1 加密后 base64，且 `encrypted=true`；明文直接发会被拒 |
| 4 | 模型 401 Authentication Failed | 聊天只能发活动 `sk-` key，网页 JWT 不行 |
| 5 | `used` 缺失导致账号被当满额 | 每条窗口必须给 `used`（0-100 百分比） |
| 6 | 换账号后额度还是旧号 | accountId 每次现取（config/status 优先），别缓存 |
| 7 | 改代码不生效 | 升 `version` |
| 8 | 插件行灰方块 | `auth.icon` 与 `package.json magpie.icon` 必须同值 |

## 四、命令

```bash
node --test                 # 假上游单测，零网络
node scripts/check.mjs      # 形状自查
magpie plugin add "D:\项目\反代\magpie-scnet-proxy"
magpie plugin login scnet-proxy
```

## 五、还没做 / 要真机验证

- 短信登录的会话到期后无法静默续期（没有密码），只能重新登录；README 已写明。
- 活动 API Key 的到期字段上游没返回，插件按 JWT 的 exp 触发续期，顺带在 key 不是 `sk-` 时重换。
- 客户端「记住密码」的 safeStorage blob 没有读（本机未开启自动登录），导入只取 accessToken。
