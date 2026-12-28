// Nạp mã bí mật lên Cloudflare và nối bot với máy chủ. Mã chỉ đi từ máy này tới Cloudflare và Telegram.
import { createInterface } from "node:readline/promises";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const URL_MAY_CHU = "https://pickleball-club.pickleball-club-worker.workers.dev";
const TG = process.env.TG_API || "https://api.telegram.org";
const LEAKED = "8b490c8eab19153f6ce28008247288eb8b4b4c250b3f78eadd8eb8464b050d32"; // dấu vân tay của token đã lộ
const stop = (m) => { console.error("\n❌ " + m); process.exit(1); };
const stty = (a) => process.stdin.isTTY && spawnSync("stty", [a], { stdio: ["inherit", "ignore", "ignore"] });
process.on("exit", () => stty("echo"));

const dir = process.env.KEY_DIR || join(homedir(), "Downloads");
const file = readdirSync(dir).filter((f) => /^pickleball-league-18624.*\.json$/.test(f))
  .map((f) => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!file) stop("Không thấy file khóa Firebase trong Downloads.");
const sa = readFileSync(file, "utf8");
try { if (!JSON.parse(sa).private_key) throw 0; } catch { stop("File khóa Firebase không đúng định dạng."); }

const rl = createInterface({ input: process.stdin, terminal: false }); // terminal:false để stty che được chữ
const lines = rl[Symbol.asyncIterator]();
const ask = async (q) => { process.stdout.write(q); return ((await lines.next()).value || "").trim(); };
stty("-echo");
let token = "";
for (let n = 0; !token; n++) {
  if (n === 5) stop("Chưa nhận được token. Chạy lại lệnh khi sẵn sàng.");
  const v = ((await ask("Dán token bot MỚI rồi Enter (chữ sẽ không hiện ra): ")).match(/\d{5,}:[\w-]{30,}/) || [])[0];
  console.log();
  if (!v) console.log("Chưa thấy token trong nội dung vừa dán. Token có dạng 123456:ABC... Dán lại nhé.");
  else if (createHash("sha256").update(v).digest("hex") === LEAKED) console.log("Đây là token cũ đã lộ. Gõ /revoke trong @BotFather để lấy token mới.");
  else token = v;
}
stty("echo");
const admins = (process.argv[2] || await ask("Telegram ID của admin, nhiều người thì cách nhau dấu phẩy: ")).replace(/\s/g, "");
rl.close();
if (!/^\d+(,\d+)*$/.test(admins)) stop("ID admin phải là dãy số.");

const tg = async (m, body) => (await fetch(`${TG}/bot${token}/${m}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })).json();
const me = await tg("getMe").catch(() => stop("Không kết nối được Telegram."));
if (!me.ok) stop("Telegram không nhận token này.");
console.log("✓ Bot @" + me.result.username);

const secret = randomBytes(24).toString("hex");
const r = spawnSync("npx", ["wrangler", "secret", "bulk"], {
  cwd: dirname(fileURLToPath(import.meta.url)), encoding: "utf8",
  input: JSON.stringify({ BOT_TOKEN: token, TELEGRAM_SECRET: secret, ADMIN_IDS: admins, FIREBASE_SA: sa }),
  env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
});
if (r.status !== 0) stop("Cloudflare chưa nhận mã:\n" + (r.stderr || r.stdout || "").slice(-600));
console.log("✓ Đã nạp mã lên Cloudflare");

let h;
for (let i = 0; i < 6; i++) {
  h = await tg("setWebhook", { url: URL_MAY_CHU + "/telegram", secret_token: secret, allowed_updates: ["message", "poll_answer"] }).catch(() => ({}));
  if (h.ok) break;
  await new Promise((d) => setTimeout(d, process.env.TG_API ? 10 : 5000));
}
if (!h.ok) stop("Mã đã nạp nhưng chưa nối được bot: " + (h.description || "lỗi mạng") + "\nChờ vài phút rồi chạy lại lệnh này.");
console.log("✓ Đã nối bot với máy chủ\n\nXong. Quay lại nhắn: đã chạy xong.");
