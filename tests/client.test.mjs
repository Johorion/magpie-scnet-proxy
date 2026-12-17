import assert from "node:assert/strict";
import test from "node:test";
import {
  cookieHeaderOf,
  couponCodeForSerial,
  decryptClientSession,
  encryptClientSession,
  tokenExpiryMs,
} from "../src/client-session.mjs";
import { claimDaily } from "../src/checkin.mjs";

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (payload) => `h.${b64url(payload)}.s`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const route = (handlers) => async (url, init = {}) => {
  const u = String(url);
  for (const [key, handler] of Object.entries(handlers)) if (u.includes(key)) return handler(u, init);
  return json({ code: "404", msg: "no route" }, 404);
};

test("desktopActiveSession：AES-256-GCM 能按客户端格式解回来", () => {
  const ctx = { userData: "D:/tmp/scnet-client", baseUrl: "https://www.scnet.cn", userId: "11343081038" };
  const blob = encryptClientSession({ accessToken: fakeJwt({ userId: "11343081038" }), userInfo: { id: "11343081038" }, cookies: {} }, ctx);
  assert.match(blob, /^local:/);
  const back = decryptClientSession(blob, ctx);
  assert.equal(back.userInfo.id, "11343081038");
  assert.deepEqual(decryptClientSession("plain", ctx), null);
});

test("cookieHeaderOf：客户端 {0:['jsessionid','jsessionid=…']} → Cookie 头", () => {
  const header = cookieHeaderOf({ 0: ["jsessionid", "jsessionid=abc"], 1: ["Token", "Token=xyz"], 2: ["SKIP_SESSION_UPDATE", "SKIP_SESSION_UPDATE=1"] });
  assert.equal(header, "jsessionid=abc; Token=xyz; SKIP_SESSION_UPDATE=1");
  assert.equal(cookieHeaderOf(null), "");
});

test("tokenExpiryMs：新 token 读 expireTime，老 JWT 读 exp", () => {
  assert.equal(tokenExpiryMs(fakeJwt({ expireTime: "1798085029588" })), 1798085029588);
  assert.equal(tokenExpiryMs(fakeJwt({ exp: 1796713459717 })), 1796713459717);
  assert.equal(tokenExpiryMs("bad"), 0);
});

test("couponCodeForSerial：AES-128-ECB(序列号) → 32 位 hex，空序列号给空串", () => {
  const code = couponCodeForSerial("Default string");
  assert.match(code, /^[0-9a-f]{32}$/);
  assert.equal(couponCodeForSerial("Default string"), code);
  assert.notEqual(couponCodeForSerial("other serial"), code);
  assert.equal(couponCodeForSerial(""), "");
});

test("claimDaily：活动领取 + 固定券（1001 记成已领过，不算失败）", async () => {
  const handlers = {
    "/operation/market/activity/published/list": () =>
      json({ code: "0", data: { records: [{ marketActivityId: "8pL1aTrZ", activityName: "客户端每日领取Token活动" }] } }),
    "/market/coupon/redeem-status": () => json({ code: "0", data: { activityStatusList: [{ activityCode: "8pL1aTrZ", status: 0 }] } }),
    "/market/coupon/claim-and-redeem": () =>
      json({ code: "0", data: { giftConfig: JSON.stringify([{ modelName: "SCNet-Max", tokenAmount: 30000000, validTime: "2026-12-24" }]) } }),
    "/market/coupon/activity/redeem": (u, init) => {
      const body = JSON.parse(init.body);
      if (body.activityCode === "2kFHnfgb") return json({ code: "1001", msg: "" });
      return json({ code: "0", data: { ok: true } });
    },
  };
  const session = { jwt: fakeJwt({ userId: 1 }), cookie: "jsessionid=abc" };
  const out = await claimDaily(session, { serial: "Default string", fetchImpl: route(handlers) });
  assert.equal(out.claimed, 1);
  assert.match(out.message, /SCNet-Max 3000 万 tokens/);
  assert.equal(out.coupons.length, 2);
  assert.equal(out.coupons.find((c) => c.activityCode === "2kFHnfgb").ok, false);
  assert.equal(out.coupons.find((c) => c.activityCode === "4BORvkfC").ok, true);
});