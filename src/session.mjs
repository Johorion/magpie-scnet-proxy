import { constants as cryptoConstants, createPublicKey, publicEncrypt } from "node:crypto";
import { ACX_PATH, AUTH, SCNET_PUBLIC_KEY } from "./context.mjs";
import { acx, isSessionError, postForm, ScnetError, sessionOf } from "./http.mjs";

/**
 * 登录续期 —— 全部照客户端 4.1.0 的做法（dist-electron/main/index.js 的 auth 模块）：
 *
 *  1. 客户端 M()（30 小时一次 / 唤醒时）：
 *     GET /acx/user/users/current-user-info?includeToken=true&refresh=true
 *     Token 头带当前 JWT，响应 data.token 就是续过的 JWT；data 同时覆盖 userInfo。
 *  2. 客户端 T() 的第一步：POST /ac/api/auth/loginDesktopClientByToken.action
 *     body `{desktopToken:<当前 JWT>}` —— 旧 JWT 还认的时候换一张新票。
 *  3. 客户端 T() 的兜底（记住密码的账号）：
 *     POST /ac/api/auth/loginDesktopClient.action
 *     body `{username, password:<RSA 密文 base64>, encrypted:true, isSevenDaysValidity:true}`
 *     密码用客户端内置公钥（SCNET_PUBLIC_KEY）做 RSA/PKCS1 加密，客户端就是这么发的。
 *  4. 三条都过不去 = 登录失效：`signIn: "expired"`，交给 magpie 标记账号。
 *
 * 所以插件登录时要把「账号 + RSA 密码密文」一起存进 metadata，才能像客户端一样静默重登。
 */

const PEM = `-----BEGIN PUBLIC KEY-----\n${SCNET_PUBLIC_KEY}\n-----END PUBLIC KEY-----`;

/** JWT 的 exp（SCNet 写成毫秒时间戳；万一是秒也认）→ 毫秒；解析不了给 0 */
export function jwtExpiryMs(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return 0;
    const payload = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    const exp = Number(payload?.exp);
    if (!Number.isFinite(exp) || exp <= 0) return 0;
    return exp > 1e11 ? exp : exp * 1000;
  } catch {
    return 0;
  }
}

/** 客户端同款：RSA/PKCS1 加密密码，base64 后当 password 发，encrypted=true */
export function rsaEncryptPassword(password) {
  const key = createPublicKey(PEM);
  return publicEncrypt({ key, padding: cryptoConstants.RSA_PKCS1_PADDING }, Buffer.from(String(password), "utf8")).toString("base64");
}

export function sessionFromLogin(res, body) {
  const data = body?.data ?? {};
  const jwt = String(data["X-Jwt-Access-Token"] ?? data.token ?? data.desktopToken ?? "").trim();
  if (!jwt) throw new ScnetError(`登录成功但没拿到 X-Jwt-Access-Token：${JSON.stringify(body).slice(0, 160)}`, { status: 401 });
  const uid = String(data.id ?? data.userId ?? "");
  return { session: sessionOf(jwt, res?.cookie || ""), uid, raw: data };
}

/** 1. 客户端 M()：current-user-info?includeToken=true&refresh=true */
export async function refreshByCurrentUser(session, fetchImpl = globalThis.fetch) {
  const data = await acx(session, `${ACX_PATH.currentUser}?includeToken=true&refresh=true`, null, "GET", fetchImpl);
  const token = String(data?.token ?? "").trim();
  return token ? sessionOf(token, session?.cookie || "") : null;
}

/** 2. 客户端 T() 第一步：desktopToken 换新 JWT */
export async function loginByDesktopToken(desktopToken, fetchImpl = globalThis.fetch) {
  const res = await postForm(AUTH.tokenLogin, { desktopToken, sensors_anon_id: "" }, "", fetchImpl);
  const code = String(res.json?.code ?? "");
  if (!res.ok || (code && code !== "0")) {
    throw new ScnetError(res.json?.msg ?? `桌面 Token 登录失败：${res.text.slice(0, 100)}`, {
      status: code === "1015" ? 401 : res.status,
      code,
    });
  }
  return sessionFromLogin(res, res.json);
}

/** 3. 客户端 T() 兜底：账号 + RSA 密码密文重登（7 天有效） */
export async function loginByPasswordCipher(username, passwordCipher, fetchImpl = globalThis.fetch) {
  const res = await postForm(
    AUTH.passwordLogin,
    { username, password: passwordCipher, encrypted: "true", isSevenDaysValidity: "true" },
    "",
    fetchImpl,
  );
  const code = String(res.json?.code ?? "");
  if (!res.ok || (code && code !== "0")) {
    throw new ScnetError(res.json?.msg ?? `账号密码登录失败：${res.text.slice(0, 120)}`, {
      status: res.status === 200 ? 401 : res.status,
      code,
    });
  }
  return sessionFromLogin(res, res.json);
}

/** 记录里能用来静默重登的凭据（只有账号密码登录才有） */
export function credentialsOf(auth) {
  return {
    username: String(auth?.metadata?.username ?? ""),
    passwordCipher: String(auth?.metadata?.passwordCipher ?? ""),
  };
}

/** 续期链：能滑就滑，滑不动换票，再不行重登；都不行才判失效 */
export async function renewSession({ session, credentials = {} }, fetchImpl = globalThis.fetch) {
  if (!session?.jwt) throw new ScnetError("没有网页会话，无法续期", { status: 401, code: "401", signIn: "expired" });

  try {
    const next = await refreshByCurrentUser(session, fetchImpl);
    if (next) return { session: next, via: "current-user" };
  } catch (error) {
    if (!isSessionError(error)) throw error;
  }

  try {
    const { session: next } = await loginByDesktopToken(session.jwt, fetchImpl);
    return { session: next, via: "desktop-token" };
  } catch (error) {
    if (!isSessionError(error)) throw error;
  }

  if (credentials.username && credentials.passwordCipher) {
    const { session: next } = await loginByPasswordCipher(credentials.username, credentials.passwordCipher, fetchImpl);
    return { session: next, via: "password" };
  }

  throw new ScnetError("超算互联网登录已失效：请重新登录（短信登录不能静默续期；账号密码登录或 API Key 更耐久）", {
    status: 401,
    code: "401",
    signIn: "expired",
  });
}