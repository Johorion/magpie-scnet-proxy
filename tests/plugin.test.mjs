import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ScnetProxyPlugin } from "../index.mjs";

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (exp) => `h.${b64url({ sub: "u", exp })}.s`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const FUTURE = Date.now() + 3600_000;

const sessionAuth = () => ({
  type: "oauth",
  access: "sk-live",
  refresh: "",
  expires: Date.now() + 3600_000,
  accountId: "actdly63ba",
  session: JSON.stringify({ jwt: fakeJwt(1796800000000), cookie: "jsessionid=abc" }),
  metadata: {},
});

const baseRoutes = {
  "/llm/account/config/status": () => json({ code: "0", data: { accountId: "acc-1" } }),
  "/charge/account/llmapi/resource/list/statistics": () =>
    json({
      code: "0",
      data: {
        list: [
          { resourceId: "GLM-5.4", purchaseCount: 100000000, balance: 50000000, expireTime: "2027-01-07", status: "enable" },
          { resourceId: "SCNet-Max", purchaseCount: 30000000, balance: 30000000, expireTime: "2026-12-15", status: "enable" },
        ],
      },
    }),
  "/llm/api-key/createActivityApiKey": () => json({ code: "0", data: { apiKey: "sk-made", baseUrl: "https://api.scnet.cn/api/llm/v1" } }),
  "/user/users/current-user-info": () => json({ code: "0", data: { token: fakeJwt(FUTURE) } }),
};

const route = (handlers) => async (url, init = {}) => {
  const u = String(url);
  for (const [key, handler] of Object.entries(handlers)) {
    if (u.includes(key)) return handler(u, init);
  }
  return json({ code: "404", msg: `no route ${u}` }, 404);
};

test("usage：合计条在最前，used 是百分比，resetsAt 是 ISO", async () => {
  const plugin = await ScnetProxyPlugin({}, { fetch: route(baseRoutes) });
  const u = await plugin.auth.usage(async () => sessionAuth());
  assert.ok(u.windows.length >= 3);
  assert.equal(u.windows[0].name, "额度");
  assert.equal(u.windows[0].limit, 130000000);
  assert.equal(u.windows[0].amount, 80000000);
  assert.equal(u.windows[0].used, 38.46);
  assert.match(u.windows[0].resetsAt, /^2026-12-15T/);
  assert.match(u.balance, /可用 8000 万 \/ 1\.3 亿/);
});

test("usage：额度接口 401 时先续期再重试，并把新 session 写回账号", async () => {
  let creditCalls = 0;
  let saved = null;
  const handlers = {
    ...baseRoutes,
    "/charge/account/llmapi/resource/list/statistics": () => {
      creditCalls += 1;
      if (creditCalls === 1) return json({ code: "401", msg: "用户未登录!" }, 401);
      return baseRoutes["/charge/account/llmapi/resource/list/statistics"]();
    },
  };
  const client = { auth: { set: async (opts) => { saved = opts; return { data: true }; } } };
  const plugin = await ScnetProxyPlugin({ client }, { fetch: route(handlers) });
  const auth = sessionAuth();
  const u = await plugin.auth.usage(async () => auth);
  assert.equal(creditCalls, 2);
  assert.ok(u.windows.length >= 3);
  assert.equal(saved.path.id, "scnet-proxy");
  assert.ok(String(saved.body.session).includes(fakeJwt(FUTURE)));
  assert.ok(saved.body.expires > Date.now());
});

test("usage：纯 API Key 账号明确说看不到额度，不伪造数字", async () => {
  const plugin = await ScnetProxyPlugin({}, { fetch: route(baseRoutes) });
  const u = await plugin.auth.usage(async () => ({ type: "api", key: "sk-only" }));
  assert.deepEqual(u.windows, []);
  assert.match(u.error, /纯 API Key/);
});

test("checkin：列出活动 → 领取 → claimed，且带礼物摘要", async () => {
  const handlers = {
    ...baseRoutes,
    "/operation/market/activity/published/list": () =>
      json({ code: "0", data: { records: [{ marketActivityId: "A1", activityName: "每日领取Token活动" }] } }),
    "/market/coupon/redeem-status": () => json({ code: "0", data: { activityStatusList: [{ activityCode: "A1", status: 0 }] } }),
    "/market/coupon/claim-and-redeem": () =>
      json({
        code: "0",
        data: { giftConfig: JSON.stringify([{ modelName: "SCNet-Max", tokenAmount: 30000000, validTime: "2026-12-24" }]) },
      }),
  };
  const plugin = await ScnetProxyPlugin({}, { fetch: route(handlers) });
  const r = await plugin.auth.checkin(async () => sessionAuth());
  assert.equal(r.outcome, "claimed");
  assert.equal(r.credit, 1);
  assert.match(r.message, /SCNet-Max 3000 万 tokens/);
});

test("loader：access 是 sk- 直接透传 baseURL/apiKey", async () => {
  const plugin = await ScnetProxyPlugin({}, { fetch: route(baseRoutes) });
  const got = await plugin.auth.loader(async () => ({ type: "api", key: "sk-direct" }));
  assert.equal(got.baseURL, "https://api.scnet.cn/api/llm/v1");
  assert.equal(got.apiKey, "sk-direct");
});

test("从本机客户端导入：读 config.json → 滑一次 session → 换活动 API Key", async () => {
  process.env.SCNET_CLIENT_DIR = fileURLToPath(new URL("./fixtures/client", import.meta.url));
  const plugin = await ScnetProxyPlugin({}, { fetch: route(baseRoutes) });
  const importMethod = plugin.auth.methods.find((m) => m.label.includes("客户端导入"));
  const out = await importMethod.authorize();
  delete process.env.SCNET_CLIENT_DIR;
  assert.equal(out.type, "success");
  assert.equal(out.access, "sk-made");
  assert.equal(out.accountId, "180****2883");
  assert.ok(out.session.includes(fakeJwt(FUTURE)));
  assert.ok(out.expires > Date.now());
});