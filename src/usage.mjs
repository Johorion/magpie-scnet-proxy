import { ACX_PATH } from "./context.mjs";
import { acx } from "./http.mjs";

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const clampPct = (n) => Math.max(0, Math.min(100, round2(Number(n) || 0)));
const grouped = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

/** "2026-12-15" → ISO；magpie 的 runsOutAt 只认 ISO / 时间戳 */
export function expireIso(value) {
  const s = String(value ?? "").trim();
  if (!s) return "";
  const ms = Date.parse(s.includes("T") ? s : `${s}T23:59:59`);
  return Number.isNaN(ms) ? "" : new Date(ms).toISOString();
}

export function humanTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1e8) return `${(v / 1e8).toFixed(2).replace(/\.?0+$/, "")} 亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1).replace(/\.0$/, "")} 万`;
  return String(v);
}

/**
 * 一条额度进度条：used 是百分比（没有它画不出条），amount/limit 是剩余/总量。
 *
 * expire 是额度包的到期作废时间（上游 expireTime），不是周期重置：只写
 * runsOutAt / runsOut（到那时会作废多少），不写 resetsAt（magpie 会当成“重置于”）。
 * runsOut 默认取本窗口剩余；同一窗口里多批到期日不同时，由调用方传入在
 * runsOutAt 那一刻作废的余额。
 */
export function barOf(name, left, total, usedPct, expire, lapsOut) {
  const remaining = Math.max(0, Math.round(left));
  const ceiling = Math.max(1, Math.round(total));
  const iso = expireIso(expire);
  const lapsing = Math.min(remaining, Math.max(0, Math.round(Number(lapsOut ?? left) || 0)));
  return {
    name,
    used: usedPct,
    amount: remaining,
    limit: ceiling,
    unit: "tokens",
    display: `${grouped(remaining)} / ${grouped(ceiling)} tokens · 剩余 ${round2(100 - usedPct)}%`,
    ...(iso ? { runsOutAt: iso, runsOut: lapsing } : {}),
  };
}

/**
 * accountId：先 /llm/account/config/status（纯模型账号也有），再 /user/users/cluster-user-detail
 * （只对带算力集群的账号有数据）。顺序不能反。
 */
export async function accountIdOf(session, fetchImpl = globalThis.fetch) {
  try {
    const st = await acx(session, ACX_PATH.accountStatus, null, "GET", fetchImpl);
    const id = String(st?.accountId ?? "").trim();
    if (id) return id;
  } catch {
    /* 落到下一条 */
  }
  const rows = await acx(session, ACX_PATH.clusterUser, null, "GET", fetchImpl);
  const first = Array.isArray(rows) ? rows[0] : null;
  const id = String(first?.accountId ?? "").trim();
  if (!id) throw new Error("读不到 accountId（config/status 与 cluster-user-detail 都没有）");
  return id;
}

/** 免费额度：按模型合并多批发放，合计条放最前给路由打分用 */
export async function readUsage(session, user = "", fetchImpl = globalThis.fetch) {
  const accountId = await accountIdOf(session, fetchImpl);
  const data = await acx(session, ACX_PATH.creditList, { accountId }, "POST", fetchImpl);
  const rows = (Array.isArray(data?.list) ? data.list : []).filter((r) => String(r?.status ?? "") === "enable");
  const byModel = new Map();
  for (const row of rows) {
    const total = Number(row?.purchaseCount ?? 0);
    const left = Number(row?.balance ?? 0);
    if (!Number.isFinite(total) || total <= 0) continue;
    const name = String(row?.resourceId ?? "?");
    const cur = byModel.get(name) ?? { total: 0, left: 0, expire: "", lapsing: 0 };
    const leftValid = Number.isFinite(left) ? left : 0;
    cur.total += total;
    cur.left += leftValid;
    const exp = String(row?.expireTime ?? "").slice(0, 10);
    if (exp > cur.expire) cur.expire = exp;
    // 本模型窗口取最晚到期日：到那一天，有到期日的各批剩余都已作废。
    // 没写 expireTime 的批次不过期，不计入 runsOut。
    if (expireIso(exp)) cur.lapsing += leftValid;
    byModel.set(name, cur);
  }
  if (!byModel.size) return { error: "账号下没有生效中的免费额度", windows: [], signIn: "kept" };

  let totalAll = 0;
  let leftAll = 0;
  let earliest = "";
  let earliestLapsing = 0;
  const windows = [];
  for (const [name, v] of byModel) {
    totalAll += v.total;
    leftAll += v.left;
    if (v.expire && (!earliest || v.expire < earliest)) {
      earliest = v.expire;
      earliestLapsing = v.lapsing;
    } else if (v.expire && v.expire === earliest) {
      earliestLapsing += v.lapsing;
    }
    windows.push(barOf(name, v.left, v.total, clampPct((100 * (v.total - v.left)) / v.total), v.expire, v.lapsing));
  }
  // 合计条取最早到期的模型窗口；那一刻作废的是这些模型窗口的剩余（不是全部剩余）。
  windows.unshift(
    barOf("额度", leftAll, totalAll, clampPct((100 * (totalAll - leftAll)) / totalAll), earliest, earliestLapsing),
  );
  windows.sort((a, b) => (a.name === "额度" ? -1 : b.name === "额度" ? 1 : b.used - a.used));
  return {
    balance: `可用 ${humanTokens(leftAll)} / ${humanTokens(totalAll)}（已用 ${humanTokens(totalAll - leftAll)}）`,
    user,
    windows,
    signIn: "kept",
  };
}
