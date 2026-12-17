import { ACX, UA, WWW } from "./context.mjs";

export class ScnetError extends Error {
  constructor(message, { status = 0, code = "", signIn = "" } = {}) {
    super(message);
    this.name = "ScnetError";
    this.status = status;
    this.code = String(code ?? "");
    if (signIn) this.signIn = signIn;
  }
}

/** 登录态被判死的三种表现：HTTP 401、业务 code 401、客户端 token 失效 1015 */
export function isSessionError(error) {
  if (!error) return false;
  if (error.signIn === "expired") return true;
  const code = String(error.code ?? "");
  return error.status === 401 || code === "401" || code === "1015";
}

export function sessionOf(jwt, cookie = "") {
  return { jwt: String(jwt ?? ""), cookie: String(cookie ?? "") };
}

export function formHeaders(cookie = "") {
  return {
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "User-Agent": UA,
    Origin: WWW,
    Referer: `${WWW}/`,
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

/** 网页端表单接口（登录/发验证码）：返回 body 与 set-cookie */
export async function postForm(url, params, cookie = "", fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: formHeaders(cookie),
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON 交给调用方 */
  }
  const cookies = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  return { status: res.status, ok: res.ok, json, text, cookie: cookies };
}

/**
 * 客户端同款 /acx 调用：Token 头带网页 JWT，Cookie 带上 jsessionid。
 * 客户端在 webRequest 里注入的正是 `token: <accessToken>`，这里写成 `Token` 等价。
 */
export async function acx(session, path, body, method = "POST", fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(ACX + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      source: "Electron",
      version: "1.0.0",
      Origin: WWW,
      Referer: `${WWW}/`,
      ...(session?.jwt ? { Token: session.jwt } : {}),
      ...(session?.cookie ? { Cookie: session.cookie } : {}),
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 非 JSON */
  }
  const code = String(json?.code ?? "");
  const okCode = !code || code === "0" || code === "200";
  if (res.status === 401 || code === "401" || code === "1015") {
    throw new ScnetError(json?.msg ?? "超算互联网登录已失效", { status: 401, code: code || "401", signIn: "expired" });
  }
  if (!res.ok || !okCode) {
    throw new ScnetError(`${path}：${json?.msg ?? text.slice(0, 120)}`, { status: res.status, code });
  }
  return json?.data ?? null;
}