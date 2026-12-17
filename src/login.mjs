import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ACX_PATH, AUTH, CLIENT_CONFIG, CLIENT_DIR } from "./context.mjs";
import { acx, isSessionError, postForm, ScnetError, sessionOf } from "./http.mjs";
import { refreshByCurrentUser, rsaEncryptPassword, sessionFromLogin } from "./session.mjs";

/** 三种登录（全部是客户端同款接口） */

export async function sendSmsCode(phone, fetchImpl = globalThis.fetch) {
  const res = await postForm(AUTH.sms, { phoneNum: phone }, "", fetchImpl);
  const code = String(res.json?.code ?? "");
  if (!res.ok || (code && code !== "0")) {
    throw new ScnetError(`发送验证码失败：${res.json?.msg ?? res.text.slice(0, 80)}`, { status: 400, code });
  }
  return { cookie: res.cookie };
}

export async function loginBySmsCode(code, cookie, fetchImpl = globalThis.fetch) {
  const res = await postForm(AUTH.smsLogin, { messageCode: code, isSevenDaysValidity: "true" }, cookie, fetchImpl);
  const body = res.json ?? {};
  const biz = String(body.code ?? "");
  if (!res.ok || (biz && biz !== "0")) {
    throw new ScnetError(`验证码登录失败：${body.msg ?? res.text.slice(0, 120)}`, { status: 401, code: biz });
  }
  return sessionFromLogin(res, body);
}

/**
 * 账号密码登录。密码先用客户端同款公钥做 RSA/PKCS1 加密，密文原样再存一份进 metadata，
 * 之后会话过期时 renewSession 直接复用它静默重登 —— 这就是「客户端记住密码自动登录」的等价物。
 */
export async function loginByPasswordAccount(username, password, fetchImpl = globalThis.fetch) {
  const passwordCipher = rsaEncryptPassword(password);
  const res = await postForm(
    AUTH.passwordLogin,
    { username, password: passwordCipher, encrypted: "true", isSevenDaysValidity: "true" },
    "",
    fetchImpl,
  );
  const body = res.json ?? {};
  const biz = String(body.code ?? "");
  if (!res.ok || (biz && biz !== "0")) {
    throw new ScnetError(`账号密码登录失败：${body.msg ?? res.text.slice(0, 120)}`, {
      status: res.status === 200 ? 401 : res.status,
      code: biz,
    });
  }
  const out = sessionFromLogin(res, body);
  return { ...out, passwordCipher };
}

/** 网页会话换活动 API Key（模型网关只认这把 sk-） */
export async function activityApiKey(session, fetchImpl = globalThis.fetch) {
  const data = await acx(session, ACX_PATH.activityApiKey, {}, "POST", fetchImpl);
  const key = String(data?.apiKey ?? "").trim();
  if (!key) throw new ScnetError("换活动 API Key 失败：响应里没有 apiKey");
  return { key, baseUrl: String(data?.baseUrl ?? ""), model: String(data?.model ?? "") };
}

/** 客户端 config.json 位置：%APPDATA%\scnet-client\config.json（Electron userData）；测试可用 SCNET_CLIENT_DIR 指到夹具 */
export function clientConfigPath() {
  if (process.env.SCNET_CLIENT_DIR) return path.join(process.env.SCNET_CLIENT_DIR, CLIENT_CONFIG);
  const roaming = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(roaming, CLIENT_DIR, CLIENT_CONFIG);
}

/** 从客户端磁盘登录态里取 accessToken + userInfo（客户端每次续期都会把新 token 写回这里） */
export function readClientAuth() {
  const file = clientConfigPath();
  if (!fs.existsSync(file)) return null;
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const jwt = String(cfg?.accessToken ?? "").trim();
  if (!jwt) return null;
  const info = cfg?.userInfo ?? cfg?.cache_user_info ?? {};
  return { jwt, info, file };
}

/**
 * 「从本机客户端导入」：拿客户端存着的 JWT，先按客户端 M() 滑一次；
 * 客户端刚续过期的话这里直接就是新的。滑不动说明客户端也过期了，让它去开一次客户端。
 */
export async function importFromClient(fetchImpl = globalThis.fetch) {
  const found = readClientAuth();
  if (!found) throw new ScnetError("没找到超算客户端登录态：先打开一次客户端并登录（%APPDATA%\\scnet-client\\config.json）", { status: 400 });
  let session = sessionOf(found.jwt, "");
  let via = "client-token";
  try {
    const next = await refreshByCurrentUser(session, fetchImpl);
    if (next) {
      session = next;
      via = "client-refresh";
    }
  } catch (error) {
    if (!isSessionError(error)) throw error;
    throw new ScnetError("客户端里的登录态也过期了：打开客户端让它自动登录一次，再回来导入", { status: 401, signIn: "expired" });
  }
  const { key } = await activityApiKey(session, fetchImpl);
  const info = found.info ?? {};
  return {
    session,
    key,
    via,
    uid: String(info.id ?? ""),
    username: String(info.userName ?? ""),
    phone: String(info.mobilephoneNum ?? ""),
  };
}