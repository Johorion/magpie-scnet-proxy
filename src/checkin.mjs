import { ACX_PATH } from "./context.mjs";
import { acx } from "./http.mjs";

const CLAIMED = new Set([20]);
export const CLAIM_COOLDOWN_MS = 30 * 60_000;
const claiming = new Map();

async function listActivities(session, fetchImpl) {
  const data = await acx(
    session,
    ACX_PATH.activities,
    {
      activityName: "",
      activityType: "clientActivity",
      createBy: "",
      endTime: "",
      page: 1,
      size: 20,
      startTime: "",
      status: "enable",
      timeType: "activityTime",
    },
    "POST",
    fetchImpl,
  );
  return Array.isArray(data?.records) ? data.records : [];
}

async function redeemStatus(session, codes, fetchImpl) {
  if (!codes.length) return new Map();
  const data = await acx(session, ACX_PATH.redeemStatus, { activityCodeList: codes, activityCode: codes[0] }, "POST", fetchImpl);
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

export async function claimBenefits(session, fetchImpl = globalThis.fetch) {
  const activities = await listActivities(session, fetchImpl);
  if (!activities.length) return { claimed: 0, already: 0, granted: [], failed: [], message: "当前没有可参与的活动" };
  const codes = activities.map((a) => String(a.marketActivityId ?? "")).filter(Boolean);
  const status = await redeemStatus(session, codes, fetchImpl);
  const pending = activities.filter((a) => !CLAIMED.has(status.get(String(a.marketActivityId)) ?? 0));
  if (!pending.length) return { claimed: 0, already: activities.length, granted: [], failed: [], message: `${activities.length} 项活动今天都已领取` };

  const granted = [];
  const failed = [];
  for (const a of pending) {
    try {
      const data = await acx(session, ACX_PATH.claim, { activityCode: String(a.marketActivityId) }, "POST", fetchImpl);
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
    ]
      .filter(Boolean)
      .join(" | "),
  };
}

export function claimMemo(key) {
  return claiming.get(key);
}

export function rememberClaim(key, result) {
  claiming.set(key, { at: Date.now(), result });
  return result;
}