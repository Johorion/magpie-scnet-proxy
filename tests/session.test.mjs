import assert from "node:assert/strict";
import test from "node:test";
import {
  credentialsOf,
  jwtExpiryMs,
  renewSession,
  rsaEncryptPassword,
  sessionFromLogin,
} from "../src/session.mjs";
import { loginByPasswordAccount } from "../src/login.mjs";
import { isSessionError } from "../src/http.mjs";

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (exp) => `h.${b64url({ sub: "u", exp })}.s`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const route = (handlers) => async (url, init = {}) => {
  const u = String(url);
  for (const [key, handler] of Object.entries(handlers)) {
    if (u.includes(key)) return handler(u, init);
  }
  return json({ code: "404", msg: "no route" }, 404);
};

test("jwtExpiryMs：毫秒 exp 原样、秒 exp ×1000、坏 token 给 0", () => {
  assert.equal(jwtExpiryMs(fakeJwt(1796713459717)), 1796713459717);
  assert.equal(jwtExpiryMs(fakeJwt(1900000000)), 1900000000000);
  assert.equal(jwtExpiryMs("not-a-jwt"), 0);
  assert.equal(jwtExpiryMs(""), 0);
});

test("rsaEncryptPassword：客户端同款 RSA/PKCS1，base64 且每次不同", () => {
  const a = rsaEncryptPassword("s3cret-pass");
  const b = rsaEncryptPassword("s3cret-pass");
  assert.match(a, /^[A-Za-z0-9+/=]+$/);
  assert.ok(a.length > 60);
  assert.notEqual(a, b);
});

test("sessionFromLogin：读 X-Jwt-Access-Token 与 set-cookie", () => {
  const res = { cookie: "jsessionid=abc" };
  const out = sessionFromLogin(res, { code: "0", data: { "X-Jwt-Access-Token": fakeJwt(1796713459717), id: 42 } });
  assert.equal(out.session.jwt, fakeJwt(1796713459717));
  assert.equal(out.session.cookie, "jsessionid=abc");
  assert.equal(out.uid, "42");
});

test("renewSession 第一档：current-user-info?refresh=true 滑一次", async () => {
  const fresh = fakeJwt(1796800000000);
  const fetchImpl = route({
    "/current-user-info": () => json({ code: "0", data: { token: fresh } }),
  });
  const out = await renewSession({ session: { jwt: fakeJwt(1), cookie: "c" } }, fetchImpl);
  assert.equal(out.via, "current-user");
  assert.equal(out.session.jwt, fresh);
  assert.equal(out.session.cookie, "c");
});

test("renewSession 第二档：current-user 401 → desktopToken 换新票", async () => {
  const fresh = fakeJwt(1796800000000);
  const fetchImpl = route({
    "/current-user-info": () => json({ code: "401", msg: "用户未登录!" }, 401),
    "/loginDesktopClientByToken.action": () => json({ code: "0", data: { "X-Jwt-Access-Token": fresh } }),
  });
  const out = await renewSession({ session: { jwt: fakeJwt(1) } }, fetchImpl);
  assert.equal(out.via, "desktop-token");
  assert.equal(out.session.jwt, fresh);
});

test("renewSession 第三档：换票 1015 → 账号 + RSA 密码密文重登", async () => {
  const fresh = fakeJwt(1796800000000);
  let sentBody = "";
  const fetchImpl = route({
    "/current-user-info": () => json({ code: "401" }, 401),
    "/loginDesktopClientByToken.action": () => json({ code: "1015", msg: "token is invalid or expired" }),
    "/loginDesktopClient.action": (_u, init) => {
      sentBody = String(init.body);
      return json({ code: "0", data: { "X-Jwt-Access-Token": fresh } });
    },
  });
  const out = await renewSession(
    { session: { jwt: fakeJwt(1) }, credentials: { username: "actdly63ba", passwordCipher: "CIPHER" } },
    fetchImpl,
  );
  assert.equal(out.via, "password");
  const params = new URLSearchParams(sentBody);
  assert.equal(params.get("username"), "actdly63ba");
  assert.equal(params.get("password"), "CIPHER");
  assert.equal(params.get("encrypted"), "true");
  assert.equal(params.get("isSevenDaysValidity"), "true");
});

test("renewSession 全失败且没有密码密文 → signIn expired", async () => {
  const fetchImpl = route({
    "/current-user-info": () => json({ code: "401" }, 401),
    "/loginDesktopClientByToken.action": () => json({ code: "1015" }),
  });
  await assert.rejects(
    () => renewSession({ session: { jwt: fakeJwt(1) } }, fetchImpl),
    (e) => e.signIn === "expired" && isSessionError(e),
  );
});

test("loginByPasswordAccount：登录后把 RSA 密码密文一起返回，供续期复用", async () => {
  const fresh = fakeJwt(1796800000000);
  const fetchImpl = route({
    "/loginDesktopClient.action": () => json({ code: "0", data: { "X-Jwt-Access-Token": fresh } }),
  });
  const out = await loginByPasswordAccount("actdly63ba", "pw", fetchImpl);
  assert.equal(out.session.jwt, fresh);
  assert.match(out.passwordCipher, /^[A-Za-z0-9+/=]+$/);
});

test("credentialsOf 只认 metadata 里的 username/passwordCipher", () => {
  assert.deepEqual(credentialsOf({ metadata: { username: "u", passwordCipher: "p" } }), { username: "u", passwordCipher: "p" });
  assert.deepEqual(credentialsOf({}), { username: "", passwordCipher: "" });
});

test("密码登录 1014：文案指出要填登录名而不是手机号", async () => {
  const fetchImpl = route({
    "/loginDesktopClient.action": () => json({ code: "1014", msg: "user not exits or password is not correct" }),
  });
  await assert.rejects(
    () => loginByPasswordAccount("13800000000", "pw", fetchImpl),
    (e) => e.code === "1014" && /登录名/.test(e.message) && /短信验证码/.test(e.message),
  );
});
