import { CATALOG } from "./src/catalog.mjs";
import { CLAIM_COOLDOWN_MS, claimDaily, claimMemo, rememberClaim } from "./src/checkin.mjs";
import { BASE, PROVIDER, PROVIDER_NAME, WWW } from "./src/context.mjs";
import { isSessionError } from "./src/http.mjs";
import { ICON } from "./src/icon.mjs";
import { activityApiKey, importFromClient, loginByPasswordAccount, loginBySmsCode, sendSmsCode } from "./src/login.mjs";
import { tokenExpiryMs } from "./src/client-session.mjs";
import { credentialsOf, jwtExpiryMs, renewSession } from "./src/session.mjs";
import { readUsage } from "./src/usage.mjs";

const REFRESH_LEAD_MS = 5 * 60_000;
const SESSION_TTL_MS = 25 * 60_000;

export const ScnetProxyPlugin = async ({ client } = {}, options = {}) => {
  const fetchImpl = typeof options?.fetch === "function" ? options.fetch : globalThis.fetch;
  const log = (level, message) => {
    try {
      client?.app?.log?.({ body: { service: PROVIDER, level, message } });
    } catch {
      /* 日志失败不影响主流程 */
    }
  };

  /** 记录里的 session 字段是 JSON：{jwt, cookie} */
  const sessionOfAuth = (auth) => {
    const raw = String(auth?.session ?? "");
    if (!raw) return null;
    try {
      const s = JSON.parse(raw);
      return s?.jwt ? { jwt: String(s.jwt), cookie: String(s.cookie ?? "") } : null;
    } catch {
      return null;
    }
  };

  const expiresOf = (jwt) => tokenExpiryMs(jwt) || jwtExpiryMs(jwt) || Date.now() + SESSION_TTL_MS;

  const persist = async (auth) => {
    try {
      await client?.auth?.set?.({ path: { id: PROVIDER }, body: auth });
    } catch (e) {
      log("warn", `续期结果写回失败：${e?.message ?? e}`);
    }
  };

  /**
   * 用会话跑一次操作；撞到 401/1015 就地续一次（客户端那套链）再重试一次。
   * 宿主自己会按 refreshLead 调 auth.refresh，这里是「刚好过期」时的兜底。
   */
  const withSession = async (auth, run) => {
    const session = sessionOfAuth(auth);
    if (!session) {
      throw Object.assign(new Error("这个账号只有 API Key，没有网页会话：额度与福利需要网页登录"), {
        noSession: true,
      });
    }
    try {
      return await run(session);
    } catch (error) {
      if (!isSessionError(error)) throw error;
      const renewed = await renewSession({ session, credentials: credentialsOf(auth) }, fetchImpl);
      const next = { ...auth, session: JSON.stringify(renewed.session), expires: expiresOf(renewed.session.jwt) };
      await persist(next);
      log("info", `登录续期成功（${renewed.via}）`);
      return await run(renewed.session);
    }
  };

  const loginResult = ({ session, key, uid, accountId, metadata }) => ({
    type: "success",
    access: key,
    refresh: "",
    expires: expiresOf(session.jwt),
    accountId: accountId || uid || "scnet",
    uid: uid || "",
    session: JSON.stringify(session),
    metadata: metadata || {},
  });

  const finishLogin = async (session, uid, metadata, accountId) => {
    const { key } = await activityApiKey(session, fetchImpl);
    return loginResult({ session, key, uid, accountId, metadata });
  };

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
      // 客户端每 30 小时续一次；JWT 本身只有 30 分钟，所以这里提前 5 分钟滑一次，
      // 让 session 一直活着（magpie 到点会自己调 refresh，不需要发请求来触发）。
      refreshLead: REFRESH_LEAD_MS,
      keepAlive: true,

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
              sent = await sendSmsCode(phone, fetchImpl);
              log("info", `验证码已发送（尾号 ${phone.slice(-4)}）`);
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) };
            }
            return {
              url: "",
              method: "code",
              instructions: `验证码已发送至 ${phone.slice(0, 3)}****${phone.slice(-4)}，输入 6 位数字完成登录。短信登录不能静默续期，长期用建议改用账号密码。`,
              async callback(code) {
                const value = String(typeof code === "string" ? code : (code?.code ?? code?.value ?? "")).trim();
                if (!/^\d{6}$/.test(value)) return { type: "failed", error: "验证码是 6 位数字" };
                try {
                  const { session, uid } = await loginBySmsCode(value, sent.cookie, fetchImpl);
                  return await finishLogin(session, uid, { phone }, phone);
                } catch (e) {
                  return { type: "failed", error: String(e?.message ?? e) };
                }
              },
            };
          },
        },
        {
          type: "oauth",
          label: "账号 + 密码（可自动续期）",
          prompts: [
            { type: "text", key: "username", message: "超算互联网账号", placeholder: "手机号或用户名" },
            { type: "password", key: "password", message: "密码", placeholder: "登录密码" },
          ],
          async authorize(inputs) {
            const username = String(inputs?.username ?? "").trim();
            const password = String(inputs?.password ?? "");
            if (!username || !password) return { type: "failed", error: "账号和密码都要填" };
            try {
              const { session, uid, passwordCipher } = await loginByPasswordAccount(username, password, fetchImpl);
              // 存 RSA 密文而不是明文：和客户端「记住密码」等价，续期时直接复用
              return await finishLogin(session, uid, { username, passwordCipher }, username);
            } catch (e) {
              return { type: "failed", error: String(e?.message ?? e) };
            }
          },
        },
        {
          type: "api",
          keyless: true,
          label: "从本机超算客户端导入",
          labels: { en: "Import from SCNet desktop client" },
          async authorize() {
            try {
              const got = await importFromClient(fetchImpl);
              return await finishLogin(
                got.session,
                got.uid,
                { username: got.userName, phone: got.phone, source: `client:${got.via}` },
                got.phone || got.username || got.uid,
              );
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

      /** 宿主在 expires - refreshLead 时自动调这里；续期链见 src/session.mjs */
      async refresh(auth) {
        const session = sessionOfAuth(auth);
        if (!session) return undefined;
        const renewed = await renewSession({ session, credentials: credentialsOf(auth) }, fetchImpl);
        const fields = { session: JSON.stringify(renewed.session), expires: expiresOf(renewed.session.jwt) };
        if (!String(auth?.access ?? "").startsWith("sk-")) {
          fields.access = (await activityApiKey(renewed.session, fetchImpl)).key;
        }
        log("info", `登录续期成功（${renewed.via}）`);
        return fields;
      },

      async loader(getAuth) {
        const auth = typeof getAuth === "function" ? await getAuth() : getAuth;
        let key = String(auth?.access ?? auth?.key ?? "").trim();
        if (!key.startsWith("sk-")) {
          try {
            key = await withSession(auth, async (session) => (await activityApiKey(session, fetchImpl)).key);
            log("info", "已用网页会话换到活动 API Key");
          } catch (e) {
            log("warn", `换活动 API Key 失败：${e?.message ?? e}`);
            return {};
          }
        }
        return { baseURL: BASE, apiKey: key };
      },

      async usage(getAuth) {
        let auth;
        try {
          auth = typeof getAuth === "function" ? await getAuth() : getAuth;
        } catch (e) {
          return { error: `读取登录态失败：${e?.message ?? e}`, windows: [] };
        }
        try {
          return await withSession(auth, (session) =>
            readUsage(session, String(auth?.accountId ?? auth?.uid ?? ""), fetchImpl),
          );
        } catch (e) {
          if (e?.noSession) {
            return { error: "纯 API Key 看不到额度明细；额度需要网页会话（手机号/账号密码/客户端导入）", windows: [], signIn: "kept" };
          }
          if (isSessionError(e)) return { error: "超算互联网登录已过期，请重新登录", windows: [], signIn: "expired" };
          return { error: `读取额度失败：${e?.message ?? e}`, windows: [], signIn: "kept" };
        }
      },

      async checkin(getAuth) {
        let auth;
        try {
          auth = typeof getAuth === "function" ? await getAuth() : getAuth;
        } catch (e) {
          return { outcome: "failed", message: `读取登录态失败：${e?.message ?? e}` };
        }
        const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
        const memoKey = `scnet|${auth?.accountId ?? auth?.uid ?? "?"}|${day}`;
        const memo = claimMemo(memoKey);
        if (memo && Date.now() - memo.at < CLAIM_COOLDOWN_MS) return memo.result;

        const result = await (async () => {
          try {
            const r = await withSession(auth, (session) => claimDaily(session, { fetchImpl }));
            if (r.claimed) return { outcome: "claimed", credit: r.claimed, message: r.message };
            if (r.already) return { outcome: "done", message: r.message };
            return { outcome: "failed", message: `福利未领取：${r.message}` };
          } catch (e) {
            if (e?.noSession) return { outcome: "ineligible", message: "福利领取需要网页会话（手机号/账号密码/客户端导入）" };
            if (isSessionError(e)) return { outcome: "failed", message: "超算互联网登录已过期，请重新登录" };
            return { outcome: "failed", message: `福利领取失败：${e?.message ?? e}` };
          }
        })();
        log("info", `每日福利：${result.outcome} ${result.message ?? ""}`);
        return rememberClaim(memoKey, result);
      },
    },
  };
};

export const _internal = {
  jwtExpiryMs,
  readUsage,
  claimDaily,
};

export default ScnetProxyPlugin;