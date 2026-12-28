// Tạo khoá cho webhook SePay, nạp lên Cloudflare và chép vào bộ nhớ tạm để dán sang SePay. Không in khoá ra màn hình.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const key = randomBytes(24).toString("hex");
const r = spawnSync("npx", ["wrangler", "secret", "put", "SEPAY_API_KEY"], {
  cwd: dirname(fileURLToPath(import.meta.url)), encoding: "utf8", input: key,
  env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
});
if (r.status !== 0) { console.error("❌ Cloudflare chưa nhận khoá:\n" + (r.stderr || r.stdout || "").slice(-500)); process.exit(1); }
if (spawnSync("pbcopy", { input: key }).status !== 0) { console.error("❌ Không chép được khoá. Chạy lại lệnh."); process.exit(1); }
console.log("✓ Đã nạp khoá lên Cloudflare\n✓ Đã chép khoá. Sang trang SePay, bấm vào ô API Key rồi Cmd+V.");
