import {
  clubConfig, leagueMembers, matchMemo, roundKey, upcomingRound, daysBetween, vnNow, votesByMember,
  monthFeeLabel, feeKey, feeUpdates, fundSummary, totalIncome,
} from "../../v2/core.js";
import { hmac, sameSecret, signRS256, verifyRS256 } from "./jwt.js";

const ISS = "https://oauth.telegram.org";
const NONCE_TTL = 15 * 60;
const nowS = () => Math.floor(Date.now() / 1000);
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ─── Firebase ────────────────────────────────────────────────────────────────
let cached = { token: "", exp: 0, who: "" };
async function accessToken(env) {
  const sa = JSON.parse(env.FIREBASE_SA);
  if (cached.token && cached.who === sa.client_email && cached.exp > nowS() + 60) return cached.token;
  const iat = nowS();
  const assertion = await signRS256({
    iss: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600,
    scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",
  }, sa.private_key);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!r.ok) throw new Error("Google OAuth lỗi " + r.status);
  const j = await r.json();
  cached = { token: j.access_token, exp: iat + j.expires_in, who: sa.client_email };
  return cached.token;
}
async function db(env, method, path, body) {
  const url = env.DB_URL + "/" + path.split("/").map(encodeURIComponent).join("/") + ".json";
  const r = await fetch(url, {
    method, headers: { Authorization: "Bearer " + (await accessToken(env)) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Firebase ${method} ${path.split("/")[0]} lỗi ${r.status}`);
  return r.json();
}
const get = (env, p) => db(env, "GET", p);
const patch = (env, p, v) => db(env, "PATCH", p, v);
const put = (env, p, v) => db(env, "PUT", p, v);

// ─── Telegram ────────────────────────────────────────────────────────────────
async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
  return j.result;
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isRootAdmin = (env, id) => String(env.ADMIN_IDS || "").split(",").map((s) => s.trim()).filter(Boolean).includes(String(id));

// Ghi nhận tài khoản Telegram. Người mới ở trạng thái chờ duyệt (chưa có role).
async function upsertUser(env, id, name, username) {
  const uid = "tg" + id;
  const old = await get(env, "club/users/" + uid);
  const next = { name: String(name || "").slice(0, 80), username: String(username || "").slice(0, 40) };
  if (!old) next.createdAt = Date.now();
  if (isRootAdmin(env, id) && (!old || old.role !== "admin")) next.role = "admin";
  if (!old || next.role || old.name !== next.name || (old.username || "") !== next.username) await patch(env, "club/users/" + uid, next);
  return { uid, ...(old || {}), ...next };
}

// ─── Đăng nhập ───────────────────────────────────────────────────────────────
async function newNonce(env) {
  const t = nowS() + "." + crypto.randomUUID();
  return t + "." + (await hmac(env.TELEGRAM_SECRET, "nonce:" + t));
}
async function checkNonce(env, nonce) {
  const p = String(nonce || "").split(".");
  if (p.length !== 3 || !(await sameSecret(p[2], await hmac(env.TELEGRAM_SECRET, `nonce:${p[0]}.${p[1]}`)))) return false;
  const age = nowS() - Number(p[0]);
  return age >= 0 && age <= NONCE_TTL;
}
async function login(req, env) {
  if (!env.TELEGRAM_CLIENT_ID || !env.TELEGRAM_SECRET) throw new HttpError(500, "Máy chủ chưa cấu hình đăng nhập");
  const { id_token } = await req.json().catch(() => ({}));
  const jr = await fetch(ISS + "/.well-known/jwks.json", { cf: { cacheTtl: 3600 } });
  if (!jr.ok) throw new HttpError(502, "Không lấy được khoá Telegram");
  const jwks = await jr.json();
  let c;
  try { c = await verifyRS256(id_token, jwks); } catch (e) { throw new HttpError(401, e.message); }
  const aud = [].concat(c.aud).map(String);
  if (c.iss !== ISS || !aud.includes(String(env.TELEGRAM_CLIENT_ID)) || !(c.exp > nowS()) || !/^\d+$/.test(String(c.id)))
    throw new HttpError(401, "Phiên Telegram không hợp lệ");
  if (!(await checkNonce(env, c.nonce))) throw new HttpError(401, "Phiên đăng nhập đã hết hạn, thử lại");
  const u = await upsertUser(env, c.id, c.name, c.preferred_username);
  const sa = JSON.parse(env.FIREBASE_SA), iat = nowS();
  const token = await signRS256({
    iss: sa.client_email, sub: sa.client_email, uid: u.uid, iat, exp: iat + 3600,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
  }, sa.private_key);
  return { token };
}

// ─── Bot ─────────────────────────────────────────────────────────────────────
// Hai lựa chọn đầu là hai đội (đều tính là có tham gia), lựa chọn cuối là nghỉ. Người đầu danh sách là đội trưởng.
const POLL_VOTES = ["yes", "yes", "no"];
export function pollOptions(league) {
  const all = leagueMembers(league);
  return [...["1", "2"].map((t) => {
    const lead = all.find((m) => m.team === t), name = ((league.teams || {})[t] || {}).name || "Team " + t;
    return (lead ? `${name} - ${lead.name}` : name).slice(0, 100);
  }), "Ngủ"];
}

async function telegramUpdate(env, u) {
  if (u.poll_answer && u.poll_answer.user) {
    const a = u.poll_answer;
    const rk = await get(env, "club/polls/" + a.poll_id);
    if (!rk) return;
    const { uid } = await upsertUser(env, a.user.id, [a.user.first_name, a.user.last_name].filter(Boolean).join(" "), a.user.username);
    const o = a.option_ids.length ? POLL_VOTES[a.option_ids[0]] || null : null;
    await put(env, `club/attendance/${rk}/votes/${uid}`, o ? { o, at: Date.now() } : null); // rút phiếu → xoá
    return;
  }
  const m = u.message;
  if (!m || !m.text || !m.from) return;
  const cmd = m.text.trim().split(/[\s@]/)[0].toLowerCase();
  const say = (text) => tg(env, "sendMessage", { chat_id: m.chat.id, text });
  if (cmd === "/id") return say(`Telegram ID của bạn: ${m.from.id}`);
  if (cmd === "/nhom") {
    if (m.chat.type === "private") return say("Hãy gõ lệnh này trong nhóm của đội.");
    const role = await get(env, `club/users/tg${m.from.id}/role`);
    if (!isRootAdmin(env, m.from.id) && role !== "admin") return say("Chỉ admin mới đặt được nhóm điểm danh.");
    await put(env, "club/private/chatId", m.chat.id);
    return say("Đã chọn nhóm này để gửi điểm danh hàng tuần.");
  }
  if (cmd === "/start" && m.chat.type === "private") return say("Chào bạn! Bot gửi điểm danh hàng tuần của đội. Gõ /id để xem Telegram ID.");
}

// ─── Lịch hàng giờ ───────────────────────────────────────────────────────────
// Hai việc chạy độc lập: một việc lỗi không chặn việc kia, giờ sau tự thử lại
export async function hourly(env, now = Date.now()) {
  const [att, fee] = await Promise.all([attendanceTick, feeTick, syncIncome].map((f) => f(env, now).catch((e) => { console.error(e.message); return "error"; })));
  return { att, fee };
}

// Tổng thu để thành viên xem mà không cần đọc khoản của người khác. Luôn tính lại từ đầu nên không bị cộng trùng.
async function syncIncome(env) {
  const [payments, income] = await Promise.all([get(env, "club/fund/payments"), get(env, "club/fund/income")]);
  const total = totalIncome({ payments });
  if (total !== (income || 0)) await put(env, "club/fund/income", total);
}

const mentions = (members, links) => {
  const uidOf = Object.fromEntries(Object.entries(links || {}).map(([uid, mid]) => [mid, uid]));
  return members.map((m) => uidOf[m.id] ? `<a href="tg://user?id=${uidOf[m.id].slice(2)}">${esc(m.name)}</a>` : esc(m.name)).join(", ");
};

async function feeTick(env, now) {
  const t = vnNow(now), month = t.iso.slice(0, 7), day = Number(t.iso.slice(8));
  const cfg = clubConfig(await get(env, "club/config"));
  const label = monthFeeLabel(t.iso);

  // Ngày 1 tạo đợt thu, ngày 2–3 chỉ để bù nếu ngày 1 máy chủ lỗi. Dấu "đã tạo" ghi cùng lúc với các khoản,
  // nên khoản admin đã xoá không bị tạo lại.
  if (cfg.feeAuto && cfg.feeAmount > 0 && day <= 3 && !(await get(env, "club/private/feeCreated/" + month))) {
    const [league, charges] = await Promise.all([get(env, "league_ab"), get(env, "club/fund/charges")]);
    const members = leagueMembers(league).filter((m) => !((charges || {})[m.id] || {})[feeKey(label)]);
    await patch(env, "club", { ...feeUpdates(members, label, cfg.feeAmount, now), ["private/feeCreated/" + month]: now });
    return "fee-created";
  }
  if (cfg.feeRemindDay && day === cfg.feeRemindDay && t.hour >= cfg.feeRemindHour && !(await get(env, "club/private/feeReminded/" + month))) {
    const [chatId, league, fund] = await Promise.all(["club/private/chatId", "league_ab", "club/fund"].map((p) => get(env, p)));
    if (!chatId) return "no-chat";
    const owe = fundSummary(fund, leagueMembers(league)).rows.some((r) => r.owe > 0);
    // Nhắc chung, không nêu ai còn thiếu hay thiếu bao nhiêu
    if (owe) await tg(env, "sendMessage", {
      chat_id: chatId, link_preview_options: { is_disabled: true },
      text: `Đến hạn nộp quỹ tháng ${Number(month.slice(5))}. Mọi người vào tab Quỹ để xem khoản của mình và mã QR nhé: ${env.SITE_URL}\nAi đã nộp đủ thì bỏ qua tin này.`,
    });
    await put(env, "club/private/feeReminded/" + month, now);
    return owe ? "fee-reminded" : "all-paid";
  }
  return "idle";
}

async function attendanceTick(env, now) {
  const t = vnNow(now);
  const chatId = await get(env, "club/private/chatId");
  if (!chatId) return "no-chat";
  const [cfgRaw, league] = await Promise.all([get(env, "club/config"), get(env, "league_ab")]);
  const cfg = clubConfig(cfgRaw);
  const next = league && upcomingRound(league, t.iso);
  if (!next) return "no-round";
  const rk = roundKey(next.i);
  const att = (await get(env, "club/attendance/" + rk)) || {};

  // dùng >= để giờ sau tự gửi bù nếu lần trước lỗi; pollId chặn gửi trùng
  if (t.day === cfg.pollDay && t.hour >= cfg.pollHour && !att.pollId) {
    const msg = await tg(env, "sendPoll", {
      chat_id: chatId, is_anonymous: false, allows_multiple_answers: false,
      question: `Điểm danh | ${next.iso.slice(8)}.${next.iso.slice(5, 7)}`,
      options: pollOptions(league).map((text) => ({ text })),
    });
    await patch(env, "club", {
      ["polls/" + msg.poll.id]: rk,
      [`attendance/${rk}/pollId`]: msg.poll.id,
      [`attendance/${rk}/date`]: next.iso,
    });
    return "poll-sent";
  }
  if (att.pollId && !att.remindedAt && daysBetween(t.iso, next.iso) === 1 && t.hour >= cfg.remindHour) {
    const links = (await get(env, "club/links")) || {};
    const voted = votesByMember(att, links);
    const miss = leagueMembers(league).filter((m) => !voted[m.id]);
    if (miss.length) await tg(env, "sendMessage", {
      chat_id: chatId, parse_mode: "HTML",
      text: `Mai đánh Vòng ${next.i + 1}. Chưa điểm danh: ` + mentions(miss, links),
    });
    await put(env, `club/attendance/${rk}/remindedAt`, now);
    return "reminded";
  }
  return "idle";
}

// ─── SePay ───────────────────────────────────────────────────────────────────
async function sepay(req, env) {
  if (!(await sameSecret(req.headers.get("Authorization"), env.SEPAY_API_KEY && "Apikey " + env.SEPAY_API_KEY))) throw new HttpError(401, "Sai API key");
  const p = await req.json().catch(() => null);
  if (!p || !/^\d+$/.test(String(p.id))) throw new HttpError(400, "Dữ liệu không hợp lệ");
  const amount = Number(p.transferAmount);
  if (p.transferType !== "in" || !(amount > 0)) return { success: true }; // chỉ ghi tiền vào
  const id = "sepay_" + p.id;
  if (await get(env, "club/private/sepay/" + id)) return { success: true }; // SePay gửi lại giao dịch cũ
  const [league, cfg] = await Promise.all([get(env, "league_ab"), get(env, "club/config")]);
  const acc = String(clubConfig(cfg).bank.acc || "").replace(/\s/g, "");
  const rightAcc = !acc || [p.accountNumber, p.subAccount].map(String).includes(acc);
  const mid = rightAcc ? matchMemo(p.content, leagueMembers(league)) : null;
  const at = Date.parse(String(p.transactionDate).replace(" ", "T") + "+07:00") || Date.now();
  const seen = { ["private/sepay/" + id]: at };
  if (mid) {
    await patch(env, "club", { [`fund/payments/${mid}/${id}`]: { amount, at, source: "sepay" }, ...seen });
    await syncIncome(env);
  }
  // Nội dung chuyển khoản có thể chứa tên/số tài khoản nên chỉ admin đọc được
  else await patch(env, "club", { ["pending/" + id]: { amount, at, content: String(p.content || "").slice(0, 300) }, ...seen });
  return { success: true };
}

// ─── HTTP ────────────────────────────────────────────────────────────────────
export async function handle(req, env) {
  const url = new URL(req.url), origin = req.headers.get("Origin") || "";
  const cors = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" } : {};
  const json = (v, status = 200) => Response.json(v, { status, headers: { ...cors, "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    const route = req.method + " " + url.pathname;
    if (route === "GET /nonce") return json({ nonce: await newNonce(env) });
    if (route === "POST /login") return json(await login(req, env));
    if (route === "POST /sepay") return json(await sepay(req, env));
    if (route === "POST /telegram") {
      if (!(await sameSecret(req.headers.get("X-Telegram-Bot-Api-Secret-Token"), env.TELEGRAM_SECRET))) throw new HttpError(401, "Sai khoá");
      await telegramUpdate(env, await req.json());
      return json({ ok: true });
    }
    return json({ error: "Không có đường dẫn này" }, 404);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e.message);
    return json({ error: e instanceof HttpError ? e.message : "Máy chủ gặp lỗi" }, e.status || 500);
  }
}

export default {
  fetch: handle,
  scheduled: (_e, env, ctx) => ctx.waitUntil(hourly(env)),
};
