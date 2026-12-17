// 形状自查：包元数据 / 文件清单 / 图标同值 / CHANGELOG 与 version 对齐 / 入口导出干净。
// 用法：node scripts/check.mjs   退出码非 0 = 不合规
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fail = [];
const ok = [];

const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const pkg = JSON.parse(read("package.json"));

if (!pkg.name?.startsWith("@johorion/magpie-")) fail.push(`name 不合规：${pkg.name}`);
else ok.push("name");

if (!/^\d+\.\d+\.\d+$/.test(pkg.version ?? "")) fail.push(`version 不合规：${pkg.version}`);
else ok.push("version");

for (const field of ["main", "exports"]) {
  if (pkg[field] !== "./index.mjs") fail.push(`${field} 必须是 ./index.mjs，实际 ${pkg[field]}`);
}
if (pkg.type !== "module") fail.push("type 必须是 module");

for (const f of ["index.mjs", "README.md", "AGENTS.md", "ERROR-CODES.md", "CHANGELOG.md", "LICENSE", "registry-entry.json"]) {
  if (!fs.existsSync(path.join(root, f))) fail.push(`缺文件：${f}`);
}
for (const f of ["src/context.mjs", "src/http.mjs", "src/session.mjs", "src/login.mjs", "src/usage.mjs", "src/checkin.mjs", "src/catalog.mjs", "src/icon.mjs"]) {
  if (!fs.existsSync(path.join(root, f))) fail.push(`缺文件：${f}`);
}
if (!(pkg.files ?? []).includes("src")) fail.push("package.json files 必须包含 src");
else ok.push("files");

const iconMatch = read("src/icon.mjs").match(/export const ICON = ("[\s\S]*?");/)?.[1];
const iconSrc = iconMatch ? JSON.parse(iconMatch) : "";
if (!iconSrc) fail.push("src/icon.mjs 里没有 export const ICON");
else if (pkg.magpie?.icon !== iconSrc) fail.push("magpie.icon 与 src/icon.mjs 的 ICON 不同值（插件行会变灰方块）");
else ok.push("icon 同值");

const changelog = read("CHANGELOG.md");
if (!changelog.includes(`## ${pkg.version} —`)) fail.push(`CHANGELOG 第一条标题不是 ## ${pkg.version} —`);
else ok.push("CHANGELOG");

const index = read("index.mjs");
const exportLines = index.split(/\r?\n/).filter((l) => l.startsWith("export "));
const allowed = [/^export const ScnetProxyPlugin\b/, /^export const _internal\b/, /^export default ScnetProxyPlugin;?$/];
for (const line of exportLines) {
  if (!allowed.some((re) => re.test(line))) fail.push(`index.mjs 有多余导出（宿主会把每个导出函数当插件）：${line.slice(0, 60)}`);
}
if (!index.includes("export default ScnetProxyPlugin")) fail.push("index.mjs 缺 export default ScnetProxyPlugin");
if (/^const CATALOG =/m.test(index)) fail.push("CATALOG 不该还留在 index.mjs");

const registry = JSON.parse(read("registry-entry.json"));
if (registry.package !== pkg.name) fail.push("registry-entry.json 的 package 与 package.json name 不一致");
else ok.push("registry");

if (fail.length) {
  console.error("✗ check 失败：");
  for (const f of fail) console.error("  - " + f);
  process.exit(1);
}
console.log("✓ check 通过：" + ok.join(" / "));