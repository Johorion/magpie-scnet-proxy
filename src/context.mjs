// 超算互联网（SCNet）的固定事实：域名、端点、UA、客户端同款 RSA 公钥。
// 这些值全部来自客户端 4.1.0（dist-electron/main/index.js）与实测，不要凭印象改。

export const PROVIDER = "scnet-proxy";
export const PROVIDER_NAME = "超算互联网（反代）";

export const WWW = "https://www.scnet.cn";
export const ACX = `${WWW}/acx`;
export const BASE = "https://api.scnet.cn/api/llm/v1";

export const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";

/** 客户端登录密码用这把公钥做 RSA/PKCS1 加密（客户端 Np.Yv 原值） */
export const SCNET_PUBLIC_KEY =
  "MFwwDQYJKoZIhvcNAQEBBQADSwAwSAJBALaXEnbjI6fjy+t9W9AiO/KS0q+b/OZFS+7ykinLbiriUx9P8BcuuHnVbXNiZp5jW70eVGBtX4DhGUPzJa1YT/8CAwEAAQ==";

export const AUTH = {
  sms: `${WWW}/ac/api/auth/sendDesktopClientPhoneCode.action`,
  smsLogin: `${WWW}/ac/api/auth/loginDesktopClientByPhoneCode.action`,
  passwordLogin: `${WWW}/ac/api/auth/loginDesktopClient.action`,
  tokenLogin: `${WWW}/ac/api/auth/loginDesktopClientByToken.action`,
};

export const ACX_PATH = {
  currentUser: "/user/users/current-user-info",
  activityApiKey: "/llm/api-key/createActivityApiKey",
  accountStatus: "/llm/account/config/status",
  clusterUser: "/user/users/cluster-user-detail",
  creditList: "/charge/account/llmapi/resource/list/statistics",
  activities: "/operation/market/activity/published/list",
  redeemStatus: "/market/coupon/redeem-status",
  claim: "/market/coupon/claim-and-redeem",
  redeemCoupon: "/market/coupon/activity/redeem",
};

/** 客户端 4.3.0 自动领的两张固定券（compat 渲染层 redeemCoupons 原样） */
export const FIXED_COUPONS = [
  { activityCode: "2kFHnfgb", needsSerial: true },
  { activityCode: "4BORvkfC", needsSerial: false },
];

/** couponCode = AES-128-ECB(BIOS 序列号, 这把 key) → hex */
export const COUPON_AES_KEY = String.fromCharCode(49, 50, 51, 52, 53, 54, 55, 56, 57, 48, 97, 98, 99, 100, 101, 102); // 客户端 bootstrap 的 If：16 位 AES key

/** 客户端「登录态」在磁盘上的位置：Electron userData/config.json 的 accessToken + userInfo */
export const CLIENT_DIR = "scnet-client";
export const CLIENT_CONFIG = "config.json";