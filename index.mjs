// magpie-scnet-proxy —— 超算互联网（SCNet）反代插件，**不依赖桌面客户端**。
//
// 三条纯网络登录，任选其一：
//   ① 手机号 + 短信验证码   POST /ac/api/auth/sendDesktopClientPhoneCode.action
//                          POST /ac/api/auth/loginDesktopClientByPhoneCode.action
//   ② 账号 + 密码           POST /ac/api/auth/loginDesktopClient.action（带图形验证码时走 /sso/captcha.action）
//   ③ 粘贴 API Key          sk-…（控制台，或从网页会话里自动换出来的活动 Key）
//
// 登录后插件会自动用会话换一把 **活动 API Key**（/acx/llm/api-key/createActivityApiKey），
// 模型请求只认这把 sk- key —— 这一点是实测踩出来的：网页会话里的 X-Jwt-Access-Token
// 直接当 Bearer 用会被网关判 401 Authentication Failed。
//
// 每日福利（客户端「活动福利」两栏）也走同一条会话：
//   活动列表 /acx/operation/market/activity/published/list
//   领取状态 /acx/market/coupon/redeem-status   （status 0 = 未领，20 = 已领）
//   领取     /acx/market/coupon/claim-and-redeem
// 实测：客户端每日领取Token活动 → SCNet-Max 3000 万 tokens；双十一 → GLM-5.3-Flash 1 亿 tokens。

// 超算互联网官方图标：从本机客户端 exe 提取 32px 图标放大到 64px 转 PNG。
// 之前没有 icon，magpie 卡片和账号列表都只能显示默认占位图形。
const ICON = "data:image/png;base64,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";
const PROVIDER = "scnet-proxy";
const PROVIDER_NAME = "超算互联网（反代）";
const BASE = "https://api.scnet.cn/api/llm/v1";
const WWW = "https://www.scnet.cn";
const ACX = WWW + "/acx";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";

const CATALOG = {
  "GLM-5.4": {
    "id": "GLM-5.4",
    "name": "GLM-5.4",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    }
  },
  "DeepSeek-V4.1-Flash-1017": {
    "id": "DeepSeek-V4.1-Flash-1017",
    "name": "DeepSeek-V4.1-Flash-1017",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Qwen4-Max": {
    "id": "Qwen4-Max",
    "name": "Qwen4-Max",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "MiniMax-M4": {
    "id": "MiniMax-M4",
    "name": "MiniMax-M4",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    }
  },
  "Kimi-K3.1-Pro": {
    "id": "Kimi-K3.1-Pro",
    "name": "Kimi-K3.1-Pro",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Kimi-K3.1-Pro-Highspeed": {
    "id": "Kimi-K3.1-Pro-Highspeed",
    "name": "Kimi-K3.1-Pro-Highspeed",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "GLM-5.3-Flash": {
    "id": "GLM-5.3-Flash",
    "name": "GLM-5.3-Flash",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "MiniMax-M3.1-Flash": {
    "id": "MiniMax-M3.1-Flash",
    "name": "MiniMax-M3.1-Flash",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Qwen3.8-Flash": {
    "id": "Qwen3.8-Flash",
    "name": "Qwen3.8-Flash",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "GLM-5.3": {
    "id": "GLM-5.3",
    "name": "GLM-5.3",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "MiniMax-M3": {
    "id": "MiniMax-M3",
    "name": "MiniMax-M3",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "DeepSeek-V4.1-Flash": {
    "id": "DeepSeek-V4.1-Flash",
    "name": "DeepSeek-V4.1-Flash",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Kimi-K3": {
    "id": "Kimi-K3",
    "name": "Kimi-K3",
    "limit": {
      "context": 1024000,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "DeepSeek-V4-Pro-0813": {
    "id": "DeepSeek-V4-Pro-0813",
    "name": "DeepSeek-V4-Pro-0813",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "Qwen3.8-Max": {
    "id": "Qwen3.8-Max",
    "name": "Qwen3.8-Max",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "DeepSeek-V4-Flash-0731": {
    "id": "DeepSeek-V4-Flash-0731",
    "name": "DeepSeek-V4-Flash-0731",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "GLM-5.2": {
    "id": "GLM-5.2",
    "name": "GLM-5.2",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "Spark-X2.5": {
    "id": "Spark-X2.5",
    "name": "Spark-X2.5",
    "limit": {
      "context": 262144,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    }
  },
  "GLM-5.1": {
    "id": "GLM-5.1",
    "name": "GLM-5.1",
    "limit": {
      "context": 206848,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "Qwen3.7-Max": {
    "id": "Qwen3.7-Max",
    "name": "Qwen3.7-Max",
    "limit": {
      "context": 1014784,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "Kimi-K2.7-Code": {
    "id": "Kimi-K2.7-Code",
    "name": "Kimi-K2.7-Code",
    "limit": {
      "context": 262144,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Kimi-K2.6": {
    "id": "Kimi-K2.6",
    "name": "Kimi-K2.6",
    "limit": {
      "context": 262144,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Kimi-K2.5": {
    "id": "Kimi-K2.5",
    "name": "Kimi-K2.5",
    "limit": {
      "context": 262144,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "GLM-5": {
    "id": "GLM-5",
    "name": "GLM-5",
    "limit": {
      "context": 204800,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "SCNet-Max": {
    "id": "SCNet-Max",
    "name": "SCNet-Max",
    "limit": {
      "context": 1048576,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "MiniMax-M2.7": {
    "id": "MiniMax-M2.7",
    "name": "MiniMax-M2.7",
    "limit": {
      "context": 204800,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "MiniMax-M2.5": {
    "id": "MiniMax-M2.5",
    "name": "MiniMax-M2.5",
    "limit": {
      "context": 204800,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    },
    "reasoning": true
  },
  "Qwen3.7-Plus": {
    "id": "Qwen3.7-Plus",
    "name": "Qwen3.7-Plus",
    "limit": {
      "context": 1014784,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    },
    "reasoning": true
  },
  "Qwen3.6-27B": {
    "id": "Qwen3.6-27B",
    "name": "Qwen3.6-27B",
    "limit": {
      "context": 262144,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    }
  },
  "Qwen3.5-122B-A10B": {
    "id": "Qwen3.5-122B-A10B",
    "name": "Qwen3.5-122B-A10B",
    "limit": {
      "context": 102400,
      "output": 131072
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text",
        "image"
      ]
    }
  },
  "Qwen3-Embedding-8B": {
    "id": "Qwen3-Embedding-8B",
    "name": "Qwen3-Embedding-8B",
    "limit": {
      "context": 131072,
      "output": 16384
    },
    "tool_call": true,
    "modalities": {
      "input": [
        "text"
      ]
    }
  }
};

const CLAIMED = new Set([20]);
const CLAIM_COOLDOWN_MS = 30 * 60_000;
const claiming = new Map();

// ── 基础请求 ────────────────────────────────────────────────────────────────
function formHeaders(cookie = "") {
  return {
    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    "User-Agent": UA,
    Origin: WWW,
    Referer: WWW + "/",
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

async function postForm(url, params, cookie = "") {
  const res = await fetch(url, {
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
  const cookie2 = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  return { status: res.status, ok: res.ok, json, text, cookie: cookie2 };
}

function sessionOf(jwt, cookie) {
  return { jwt: String(jwt ?? ""), cookie: String(cookie ?? "") };
}

async function acx(session, path, body, method = "POST") {
  const res = await fetch(ACX + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      ...(session.jwt ? { Token: session.jwt } : {}),
      ...(session.cookie ? { Cookie: session.cookie } : {}),
      source: "Electron",
      version: "1.0.0",
      Origin: WWW,
      Referer: WWW + "/",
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
  if (!res.ok || (json?.code != null && !["0", "200"].includes(String(json.code)))) {
    throw Object.assign(new Error(`${path}：${json?.msg ?? text.slice(0, 120)}`), { status: res.status });
  }
  return json?.data ?? null;
}

// ── 三种登录 ────────────────────────────────────────────────────────────────
const SMS_URL = `${WWW}/ac/api/auth/sendDesktopClientPhoneCode.action`;
const CODE_LOGIN_URL = `${WWW}/ac/api/auth/loginDesktopClientByPhoneCode.action`;
const PASS_LOGIN_URL = `${WWW}/ac/api/auth/loginDesktopClient.action`;

async function sendSmsCode(phone) {
  const r = await postForm(SMS_URL, { phoneNum: phone });
  const code = String(r.json?.code ?? "");
  if (!r.ok || (code && code !== "0")) {
    throw Object.assign(new Error(`发送验证码失败：${r.json?.msg ?? r.text.slice(0, 80)}`), { status: 400 });
  }
  return { cookie: r.cookie };
}

async function loginBySmsCode(phone, code, cookie) {
  const r = await postForm(CODE_LOGIN_URL, { messageCode: code, isSevenDaysValidity: "true" }, cookie);
  const body = r.json ?? {};
  if (!r.ok || (body.code && String(body.code) !== "0")) {
    throw Object.assign(new Error(`验证码登录失败：${body.msg ?? r.text.slice(0, 120)}`), { status: 401 });
  }
  return sessionFromLogin(r, body);
}

async function loginByPassword(username, password, cookie) {
  const r = await postForm(PASS_LOGIN_URL, { username, password, encrypted: "true", isSevenDaysValidity: "true" }, cookie);
  const body = r.json ?? {};
  if (!r.ok || (body.code && String(body.code) !== "0")) {
    throw Object.assign(new Error(`账号密码登录失败：${body.msg ?? r.text.slice(0, 120)}`), { status: 401 });
  }
  return sessionFromLogin(r, body);
}

function sessionFromLogin(r, body) {
  const data = body?.data ?? {};
  const jwt = String(data["X-Jwt-Access-Token"] ?? data.token ?? data.desktopToken ?? "").trim();
  const cookie = r.cookie || (r.headers ?? "");
  if (!jwt) throw Object.assign(new Error(`登录成功但没拿到 X-Jwt-Access-Token：${JSON.stringify(body).slice(0, 160)}`), { status: 401 });
  const uid = String(data.id ?? data.userId ?? "");
  return { session: sessionOf(jwt, cookie), uid, raw: data };
}

// 用会话换活动 API Key（模型网关只认这把 sk-）
async function activityApiKey(session) {
  const data = await acx(session, "/llm/api-key/createActivityApiKey", {});
  const key = String(data?.apiKey ?? "").trim();
  if (!key) throw new Error("换活动 API Key 失败：响应里没有 apiKey");
  return { key, baseUrl: String(data?.baseUrl ?? BASE), model: String(data?.model ?? "") };
}

// ── 每日福利 ────────────────────────────────────────────────────────────────
/**
 * 当前账号的 accountId（额度、账单接口都要它）。
 *
 * 实测：/llm/account/config/status 不需要任何入参就返回 accountId，两个账号都能拿到；
 * /user/users/cluster-user-detail 只对「有算力集群归属」的账号返回数据，
 * 纯模型账号会返回空数组 —— 所以顺序必须是 config/status 优先。
 */
async function accountIdOf(session) {
  try {
    const st = await acx(session, "/llm/account/config/status", null, "GET");
    const id = String(st?.accountId ?? "").trim();
    if (id) return id;
  } catch {
    /* 落到下一条 */
  }
  const rows = await acx(session, "/user/users/cluster-user-detail", null, "GET");
  const first = Array.isArray(rows) ? rows[0] : null;
  const id = String(first?.accountId ?? "").trim();
  if (!id) throw new Error("读不到 accountId（config/status 与 cluster-user-detail 都没有）");
  return id;
}

const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** 千分位：卡片上 129,999,720 比 1.3 亿更好核对 */
function grouped(n) {
  return Math.round(Number(n) || 0).toLocaleString("en-US");
}

/** 占比夹到 0-100，并保留两位小数 —— magpie 直接拿它画条 */
const clampPct = (n) => Math.max(0, Math.min(100, round2(Number(n) || 0)));

/**
 * 一条额度进度条。字段契约（照 loomy / marvis 的 quota 写法）：
 *   used     已用百分比 —— 没有它这条就只是文字，画不出进度条
 *   amount   剩余量      limit 总量      unit 单位
 *   resetsAt ISO 到期时刻（只认 ISO / 时间戳，给厂商原样字符串整条会被丢掉）
 */
function barOf(name, left, total, usedPct, expire) {
  const remaining = Math.max(0, Math.round(left));
  const ceiling = Math.max(1, Math.round(total));
  const iso = expireIso(expire);
  return {
    name,
    used: usedPct,
    amount: remaining,
    limit: ceiling,
    unit: "tokens",
    display:
      grouped(remaining) +
      " / " +
      grouped(ceiling) +
      " tokens · 剩余 " +
      round2(100 - usedPct) +
      "%",
    ...(iso ? { resetsAt: iso } : {}),
  };
}

/** "2026-12-15" / "2026-12-15T23:59:59" → ISO；magpie 的 resetsAt 只认 ISO / 时间戳 */
function expireIso(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  const ms = Date.parse(s.includes("T") ? s : s + "T23:59:59");
  return Number.isNaN(ms) ? "" : new Date(ms).toISOString();
}

/** 1234567890 → "12.3 亿" / "2999 万" / "987" */
function humanTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e8) return `${(v / 1e8).toFixed(2).replace(/\.?0+$/, "")} 亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1).replace(/\.0$/, "")} 万`;
  return String(v);
}

async function listActivities(session) {
  const data = await acx(session, "/operation/market/activity/published/list", {
    activityName: "",
    activityType: "clientActivity",
    createBy: "",
    endTime: "",
    page: 1,
    size: 20,
    startTime: "",
    status: "enable",
    timeType: "activityTime",
  });
  return Array.isArray(data?.records) ? data.records : [];
}

async function redeemStatus(session, codes) {
  if (!codes.length) return new Map();
  const data = await acx(session, "/market/coupon/redeem-status", { activityCodeList: codes, activityCode: codes[0] });
  const out = new Map();
  for (const row of data?.activityStatusList ?? []) if (row?.activityCode) out.set(row.activityCode, Number(row.status));
  if (!out.size && data?.activityCode) out.set(data.activityCode, Number(data.status));
  return out;
}

function giftSummary(data) {
  let list = [];
  try {
    list = JSON.parse(data?.giftConfig ?? "[]");
  } catch {
    list = [];
  }
  return list
    .map((g) => {
      const n = Number(g?.tokenAmount ?? 0);
      const human = n >= 1e8 ? `${(n / 1e8).toFixed(n % 1e8 ? 1 : 0)} 亿` : n >= 1e4 ? `${Math.round(n / 1e4)} 万` : String(n);
      return `${g?.modelName ?? "?"} ${human} tokens（至 ${g?.validTime ?? "?"}）`;
    })
    .join("、");
}

async function claimBenefits(session) {
  const activities = await listActivities(session);
  if (!activities.length) return { claimed: 0, already: 0, granted: [], failed: [], message: "当前没有可参与的活动" };
  const codes = activities.map((a) => String(a.marketActivityId ?? "")).filter(Boolean);
  const status = await redeemStatus(session, codes);
  const pending = activities.filter((a) => !CLAIMED.has(status.get(String(a.marketActivityId)) ?? 0));
  if (!pending.length) return { claimed: 0, already: activities.length, granted: [], failed: [], message: `${activities.length} 项活动今天都已领取` };
  const granted = [];
  const failed = [];
  for (const a of pending) {
    try {
      const data = await acx(session, "/market/coupon/claim-and-redeem", { activityCode: String(a.marketActivityId) });
      granted.push(`${a.activityName ?? a.marketActivityId}：${giftSummary(data)}`);
    } catch (e) {
      failed.push(`${a.activityName ?? a.marketActivityId}：${e?.message ?? e}`);
    }
  }
  return {
    claimed: granted.length,
    already: activities.length - pending.length,
    granted,
    failed,
    message: [
      granted.length ? `已领取 ${granted.length} 项：${granted.join("；")}` : "",
      failed.length ? `未领到 ${failed.length} 项：${failed.join("；")}` : "",
    ].filter(Boolean).join(" | "),
  };
}

// ── 插件 ────────────────────────────────────────────────────────────────────
export const ScnetProxyPlugin = async ({ client } = {}) => {
  const log = (level, message) => {
    try {
      client?.app?.log?.({ body: { service: PROVIDER, level, message } });
    } catch {
      /* 日志失败不影响主流程 */
    }
  };

  /** 从存储的登录态里取出会话（session 字段是 JSON） */
  const sessionOfAuth = (auth) => {
    const raw = String(auth?.session ?? "");
    if (!raw) return null;
    try {
      const s = JSON.parse(raw);
      return s?.jwt ? sessionOf(s.jwt, s.cookie) : null;
    } catch {
      return null;
    }
  };

  /** 网页会话换 API Key，成功后把结果写回（access = sk- key） */
  const ensureKey = async ({ auth, save }) => {
    const current = String(auth?.access ?? "").trim();
    if (current.startsWith("sk-")) return current;
    const session = sessionOfAuth(auth);
    if (!session) throw Object.assign(new Error("没有可用的网页会话，请重新用手机号登录"), { signIn: "expired" });
    const { key } = await activityApiKey(session);
    await save?.({ ...auth, access: key, session: JSON.stringify(session) });
    return key;
  };

  const ok = (session, key, uid, extra = {}) => ({
    type: "success",
    access: key,
    refresh: "",
    expires: Date.now() + 30 * 24 * 3600_000,
    accountId: extra.accountId || uid || "scnet",
    uid: uid || "",
    session: JSON.stringify(session),
    ...extra,
  });

  return {
    config: async (cfg) => {
      cfg.provider ??= {};
      cfg.provider[PROVIDER] ??= {
        name: PROVIDER_NAME,
        npm: "@ai-sdk/openai-compatible",
        api: BASE,
        website: WWW,
        models: CATALOG,
      };
    },

    provider: {
      id: PROVIDER,
      async models(provider) {
        return provider.models;
      },
    },

    auth: {
      provider: PROVIDER,
      icon: ICON,
      maxConcurrency: 4,

      methods: [
        {
          type: "oauth",
          label: "手机号 + 短信验证码",
          prompts: [{ type: "text", key: "phone", message: "手机号（中国大陆 11 位）", placeholder: "13800000000" }],
          async authorize(inputs) {
            let phone;
            try {
              phone = String(inputs?.phone ?? "").replace(/[^\d]/g, "");
              if (!/^1\d{10}$/.test(phone)) throw new Error("请填写 11 位手机号");
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) };
            }
            let sent;
            try {
              sent = await sendSmsCode(phone);
              log("info", `验证码已发送（尾号 ${phone.slice(-4)}）`);
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) };
            }
            const cookie = sent.cookie;
            return {
              url: "",
              method: "code",
              instructions: `验证码已发送至 ${phone.slice(0, 3)}****${phone.slice(-4)}，输入 6 位数字完成登录。`,
              async callback(code) {
                const value = String(typeof code === "string" ? code : code?.code ?? code?.value ?? "").trim();
                if (!/^\d{6}$/.test(value)) return { type: "failed", error: "验证码是 6 位数字" };
                try {
                  const { session, uid } = await loginBySmsCode(phone, value, cookie);
                  const { key } = await activityApiKey(session);
                  return ok(session, key, uid, { accountId: phone, metadata: { phone } });
                } catch (e) {
                  return { type: "failed", error: String(e?.message ?? e) };
                }
              },
            };
          },
        },
        {
          type: "oauth",
          label: "账号 + 密码",
          prompts: [
            { type: "text", key: "username", message: "超算互联网账号", placeholder: "手机号或用户名" },
            { type: "password", key: "password", message: "密码", placeholder: "登录密码" },
          ],
          async authorize(inputs) {
            const username = String(inputs?.username ?? "").trim();
            const password = String(inputs?.password ?? "");
            if (!username || !password) return { type: "failed", error: "账号和密码都要填" };
            try {
              const { session, uid } = await loginByPassword(username, password, "");
              const { key } = await activityApiKey(session);
              return ok(session, key, uid, { accountId: username });
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) };
            }
          },
        },
        {
          type: "api",
          label: "API Key（控制台 Token Plan 页）",
          placeholder: "sk-…",
        },
      ],

      async loader(getAuth) {
        const auth = typeof getAuth === "function" ? await getAuth() : getAuth;
        let key = String(auth?.access ?? auth?.key ?? "").trim();

        // access 是 sk- 就直接用；不是（旧版存的是网页 JWT）或者为空，就用会话换一把
        if (!key.startsWith("sk-")) {
          const session = sessionOfAuth(auth);
          if (!session) return {};
          try {
            key = (await activityApiKey(session)).key;
            log("info", "已用网页会话换到活动 API Key");
          } catch (e) {
            log("warn", `换活动 API Key 失败：${e?.message ?? e}`);
            return {};
          }
        }
        return { baseURL: BASE, apiKey: key };
      },


      /**
       * 额度卡片 —— 真实的免费额度。
       *
       * 实测（2026-12-08，真实账号）：额度在
       *   POST /acx/charge/account/llmapi/resource/list/statistics  {accountId}
       * 每条资源：
       *   resourceId   GLM-5.3-Flash / SCNet-Max / LLMAPI（通用池）
       *   purchaseCount 总量（MTOKENS）
       *   balance       剩余
       *   expireTime    到期
       *   status        enable / disable
       * 与客户端「免费额度」卡片一致（1.29 亿 / 1.3 亿 / 已用 280）。
       *
       * accountId 走 cluster-user-detail 拿，不缓存 —— 换账号时它才会变。
       */
      async usage(getAuth) {
        let auth;
        try {
          auth = typeof getAuth === "function" ? await getAuth() : getAuth;
        } catch (e) {
          return { error: `读取登录态失败：${e?.message ?? e}`, windows: [] };
        }
        const session = sessionOfAuth(auth);
        if (!session) {
          return {
            error: "纯 API Key 看不到额度明细；额度需要网页会话（手机号/账号密码登录）",
            windows: [],
            signIn: "kept",
          };
        }
        try {
          const accountId = await accountIdOf(session);
          const data = await acx(session, "/charge/account/llmapi/resource/list/statistics", { accountId });
          const rows = (Array.isArray(data?.list) ? data.list : []).filter((r) => String(r?.status ?? "") === "enable");
          // 同一个模型可能有多条额度（分批发放），按模型名合并
          const byModel = new Map();
          for (const row of rows) {
            const total = Number(row?.purchaseCount ?? 0);
            const left = Number(row?.balance ?? 0);
            if (!Number.isFinite(total) || total <= 0) continue;
            const name = String(row?.resourceId ?? "?");
            const cur = byModel.get(name) ?? { total: 0, left: 0, expire: "" };
            cur.total += total;
            cur.left += Number.isFinite(left) ? left : 0;
            const exp = String(row?.expireTime ?? "").slice(0, 10);
            if (exp > cur.expire) cur.expire = exp;
            byModel.set(name, cur);
          }
          if (!byModel.size) {
            return { error: "账号下没有生效中的免费额度", windows: [], signIn: "kept" };
          }
          // 窗口契约（照 loomy / marvis 的 quota 写法，magpie 靠这些字段画进度条）：
          //   used     已用百分比 —— 没有它这条就只是文字，画不出条
          //   amount   剩余量      limit 总量     unit 单位
          //   resetsAt ISO 到期时刻（只认 ISO / 时间戳，给厂商原样字符串会被整条丢掉）
          // 名字统一叫「额度」，不叫别家的「智点」。
          let totalAll = 0;
          let leftAll = 0;
          let earliest = "";
          const windows = [];
          for (const [name, v] of byModel) {
            totalAll += v.total;
            leftAll += v.left;
            if (v.expire && (!earliest || v.expire < earliest)) earliest = v.expire;
            const usedPct = clampPct((100 * (v.total - v.left)) / v.total);
            windows.push(barOf(name, v.left, v.total, usedPct, v.expire));
          }
          // 合计条排最前：路由打分读第一条非 aside 窗口
          windows.unshift(
            barOf("额度", leftAll, totalAll, clampPct((100 * (totalAll - leftAll)) / totalAll), earliest),
          );
          windows.sort((a, b) => (a.name === "额度" ? -1 : b.name === "额度" ? 1 : b.used - a.used));
          return {
            balance: `可用 ${humanTokens(leftAll)} / ${humanTokens(totalAll)}（已用 ${humanTokens(totalAll - leftAll)}）`,
            user: String(auth?.accountId ?? auth?.uid ?? ""),
            windows,
            signIn: "kept",
          };
        } catch (e) {
          return { error: `读取额度失败：${e?.message ?? e}`, windows: [], signIn: "kept" };
        }
      },

      /** 每日福利自动领取（magpie 打开「每日自动签到」后每天跑） */
      async checkin(getAuth) {
        let auth;
        try {
          auth = typeof getAuth === "function" ? await getAuth() : getAuth;
        } catch (e) {
          return { outcome: "failed", message: `读取登录态失败：${e?.message ?? e}` };
        }
        const session = sessionOfAuth(auth);
        if (!session) {
          return { outcome: "ineligible", message: "福利领取需要网页会话（手机号/账号密码登录），纯 API Key 拿不到活动接口" };
        }

        const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
        const memoKey = `scnet|${auth?.accountId ?? auth?.uid ?? "?"}|${day}`;
        const memo = claiming.get(memoKey);
        if (memo && Date.now() - memo.at < CLAIM_COOLDOWN_MS) return memo.result;

        const result = await (async () => {
          try {
            const r = await claimBenefits(session);
            if (r.claimed) return { outcome: "claimed", credit: r.claimed, message: r.message };
            if (r.already) return { outcome: "done", message: r.message };
            return { outcome: "failed", message: `福利未领取：${r.message}` };
          } catch (e) {
            if (e?.status === 401) return { outcome: "failed", message: `超算互联网登录已失效：${e.message}` };
            return { outcome: "failed", message: `福利领取失败：${e?.message ?? e}` };
          }
        })();

        claiming.set(memoKey, { at: Date.now(), result });
        log("info", `每日福利：${result.outcome} ${result.message ?? ""}`);
        return result;
      },
    },
  };
};

export default ScnetProxyPlugin;
