import { createCipheriv, createDecipheriv, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLIENT_CONFIG, CLIENT_DIR, COUPON_AES_KEY } from "./context.mjs";

/** 客户端 userData：%APPDATA%\scnet-client */
export function clientUserDataDir(env = process.env) {
  if (env.SCNET_CLIENT_DIR) return env.SCNET_CLIENT_DIR;
  const roaming = env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(roaming, CLIENT_DIR);
}

export function clientConfigPath(env = process.env) {
  return path.join(clientUserDataDir(env), CLIENT_CONFIG);
}

/** 客户端 4.3.0 的会话密钥：sha256(JSON.stringify(["desktop-account/local-v1", userData, baseUrl, userId])) */
export function sessionKey(userData, baseUrl, userId) {
  return createHash("sha256").update(JSON.stringify(["desktop-account/local-v1", userData, baseUrl, userId])).digest();
}

/** encrypted = "local:" + base64(nonce12 + tag16 + ciphertext)，AES-256-GCM */
export function decryptClientSession(encrypted, { userData, baseUrl, userId }) {
  const text = String(encrypted ?? "");
  if (!text.startsWith("local:")) return null;
  const buf = Buffer.from(text.slice(6), "base64");
  if (buf.length < 29) return null;
  const decipher = createDecipheriv("aes-256-gcm", sessionKey(userData, baseUrl, userId), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  const plain = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  return JSON.parse(plain);
}

/** 只给测试用：按客户端格式加密一份 */
export function encryptClientSession(payload, { userData, baseUrl, userId }) {
  const nonce = Buffer.from("0123456789ab", "utf8");
  const cipher = createCipheriv("aes-256-gcm", sessionKey(userData, baseUrl, userId), nonce);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return "local:" + Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64");
}

/** 客户端里的 Cookie 形状是 {0:["jsessionid","jsessionid=…"], …}，取每项的 name=value */
export function cookieHeaderOf(cookies) {
  return Object.values(cookies ?? {})
    .map((v) => (Array.isArray(v) ? v[1] : typeof v === "string" ? v : v?.value))
    .filter(Boolean)
    .join("; ");
}

/**
 * 读客户端磁盘登录态。
 * 4.3.0：desktopActiveSession.encrypted（AES-GCM，密钥只由 userData/域名/userId 推出）→ {accessToken, userInfo, cookies}
 * 4.1 及以前：顶层 accessToken + userInfo/cache_user_info
 */
export function readClientSession(env = process.env) {
  const userData = clientUserDataDir(env);
  const file = clientConfigPath(env);
  if (!fs.existsSync(file)) return null;
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }

  const active = cfg.desktopActiveSession;
  if (active?.encrypted) {
    try {
      const inner = decryptClientSession(active.encrypted, {
        userData,
        baseUrl: String(active.baseUrl ?? "https://www.scnet.cn"),
        userId: String(active.userId ?? ""),
      });
      const jwt = String(inner?.accessToken ?? "").trim();
      if (jwt) {
        return {
          jwt,
          cookie: cookieHeaderOf(inner.cookies),
          info: inner.userInfo ?? {},
          autoLogin: inner.autoLogin ?? null,
          source: "desktopActiveSession",
          file,
        };
      }
    } catch {
      /* 落到旧格式 */
    }
  }

  const legacy = String(cfg.accessToken ?? "").trim();
  if (!legacy) return null;
  return {
    jwt: legacy,
    cookie: cookieHeaderOf(cfg.cookies),
    info: cfg.userInfo ?? cfg.cache_user_info ?? {},
    autoLogin: null,
    source: "config.accessToken",
    file,
  };
}

/** 新 token 的过期时间写在载荷 expireTime（毫秒字符串）；老 JWT 用 exp */
export function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(
      Buffer.from(String(token ?? "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
    );
    const raw = Number(payload?.expireTime ?? payload?.exp ?? 0);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return raw > 1e11 ? raw : raw * 1000;
  } catch {
    return 0;
  }
}

/** 客户端 app.get-serial-number：Windows 走 wmic，取不到再走 PowerShell CIM */
export function serialNumber() {
  const run = (cmd, args) => {
    try {
      return execFileSync(cmd, args, { encoding: "utf8", timeout: 15000 }).trim();
    } catch {
      return "";
    }
  };
  const wmic = run("wmic", ["bios", "get", "serialnumber", "/value"]).replace(/SerialNumber=/i, "").trim();
  if (wmic) return wmic;
  return run("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_BIOS).SerialNumber"]);
}

/** 客户端 couponCode = AES-128-ECB(serialNumber, "1234567890abcdef")，输出 hex */
export function couponCodeForSerial(serial, key = COUPON_AES_KEY) {
  const value = String(serial ?? "").trim();
  if (!value) return "";
  const cipher = createCipheriv("aes-128-ecb", Buffer.from(key, "utf8"), null);
  return Buffer.concat([cipher.update(Buffer.from(value, "utf8")), cipher.final()]).toString("hex");
}