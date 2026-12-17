import { ACX_PATH, AUTH } from "./context.mjs";
import { readClientSession } from "./client-session.mjs";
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
    { username, password: passwordCipher, captcha: "", captchaKey: "", encrypted: "true", isSevenDaysValidity: "true" },
    "",
    fetchImpl,
  );
  const body = res.json ?? {};
  const biz = String(body.code ?? "");
  if (!res.ok || (biz && biz !== "0")) {
    const hint =
      biz === "1014"
        ? "账号或密码不对（1014）：用户名要填登录名（如 actdly63ba），不是手机号；忘记密码就用「手机号 + 短信验证码」或「从本机超算客户端导入」"
        : `账号密码登录失败：${body.msg ?? res.text.slice(0, 120)}`;
    throw new ScnetError(hint, { status: res.status === 200 ? 401 : res.status, code: biz });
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

/**
 * 「从本机客户端导入」：读客户端磁盘登录态（4.3.0 是加密的 desktopActiveSession，旧版是顶层 accessToken），
 * 先按客户端 M() 滑一次；客户端刚续过的话这里直接就是新的。
 */
export async function importFromClient(fetchImpl = globalThis.fetch) {
  const found = readClientSession();
  if (!found) {
    throw new ScnetError("没找到超算客户端登录态：先打开一次客户端并登录（%APPDATA%\\scnet-client\\config.json）", { status: 400 });
  }
  let session = sessionOf(found.jwt, found.cookie ?? "");
  let via = found.source;
  try {
    const next = await refreshByCurrentUser(session, fetchImpl);
    if (next) {
      session = next;
      via = `${found.source}+refresh`;
    }
  } catch (error) {
    if (!isSessionError(error)) throw error;
    // 客户端若「记住密码」，就用它存的账号密码重登一次（和客户端 T() 的兜底一样）
    const auto = found.autoLogin;
    if (auto?.username && auto?.password) {
      const relogin = await loginByPasswordAccount(String(auto.username), String(auto.password), fetchImpl);
      session = relogin.session;
      via = `${found.source}+autoLogin`;
    } else {
      throw new ScnetError("客户端里的登录态也过期了：打开客户端让它自动登录一次，再回来导入", { status: 401, signIn: "expired" });
    }
  }
  const { key } = await activityApiKey(session, fetchImpl);
  const info = found.info ?? {};
  return {
    session,
    key,
    via,
    uid: String(info.id ?? ""),
    userName: String(info.userName ?? ""),
    phone: String(info.mobilephoneNum ?? ""),
  };
}
