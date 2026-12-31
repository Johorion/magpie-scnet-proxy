import assert from "node:assert/strict";
import test from "node:test";
import { barOf, expireIso } from "../src/usage.mjs";

test("expireIso：到期日补本地 23:59:59 转 ISO；空值 / 坏值给空串", () => {
  // 上游 expireTime 是不带时区的日期，沿用现有语义按本机时区补 23:59:59。
  assert.equal(expireIso("2027-01-07"), new Date(2027, 0, 7, 23, 59, 59).toISOString());
  assert.equal(expireIso("2027-01-07T08:00:00+08:00"), "2027-01-07T00:00:00.000Z");
  assert.equal(expireIso(""), "");
  assert.equal(expireIso(null), "");
  assert.equal(expireIso("not-a-date"), "");
});

test("barOf：到期写 runsOutAt + runsOut，不写 resetsAt", () => {
  const iso = new Date(2027, 0, 7, 23, 59, 59).toISOString();
  const w = barOf("SCNet-Max", 40000000, 100000000, 60, "2027-01-07");
  assert.deepEqual(w, {
    name: "SCNet-Max",
    used: 60,
    amount: 40000000,
    limit: 100000000,
    unit: "tokens",
    display: "40,000,000 / 100,000,000 tokens · 剩余 40%",
    runsOutAt: iso,
    runsOut: 40000000,
  });
  assert.equal("resetsAt" in w, false);
});

test("barOf：runsOut 可由调用方按同刻作废的余额指定，并夹在 [0, 剩余] 内", () => {
  const iso = new Date(2027, 0, 7, 23, 59, 59).toISOString();
  assert.equal(barOf("X", 100, 200, 50, "2027-01-07", 20).runsOut, 20);
  assert.equal(barOf("X", 100, 200, 50, "2027-01-07", 999).runsOut, 100);
  assert.equal(barOf("X", 100, 200, 50, "2027-01-07", -5).runsOut, 0);
  assert.equal(barOf("X", 100, 200, 50, "2027-01-07", 20).runsOutAt, iso);
});

test("barOf：没有可解析的到期时间时不写 runsOutAt / runsOut", () => {
  const w = barOf("X", 100, 200, 50, "");
  assert.equal("runsOutAt" in w, false);
  assert.equal("runsOut" in w, false);
  assert.equal("resetsAt" in w, false);
  assert.equal(w.used, 50);
  assert.equal(w.amount, 100);
  assert.equal(w.limit, 200);
});
