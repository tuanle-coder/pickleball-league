import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign, createVerify } from "node:crypto";
import { handle, hourly } from "../src/index.js";
import { memoCode } from "../../v2/core.js";

const rsa = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const google = rsa(), tgKey = rsa();
const env = {
  DB_URL: "https://db.test", ALLOWED_ORIGINS: "https://site.test", TELEGRAM_CLIENT_ID: "555", TELEGRAM_SECRET: "tgsecret",
  BOT_TOKEN: "BOT", SITE_URL: "https://site.test/v2/", SEPAY_API_KEY: "sekret", ADMIN_IDS: "1, 2",
  FIREBASE_SA: JSON.stringify({ client_email: "sa@test", private_key: google.privateKey.export({ type: "pkcs8", format: "pem" }) }),
};
let store, sent;
const at = (path) => path.split("/").reduce((o, k) => (o == null ? null : o[k] ?? null), store);
const setAt = (path, v) => {
  const ks = path.split("/"), last = ks.pop(); let o = store;
  ks.forEach((k) => { o = o[k] ??= {}; });
  if (v === null) delete o[last]; else o[last] = v;
};
globalThis.fetch = async (url, o = {}) => {
  url = String(url);
  if (url.startsWith("https://oauth2.googleapis.com")) return Response.json({ access_token: "AT", expires_in: 3600 });
  if (url.endsWith("jwks.json")) return Response.json({ keys: [{ ...tgKey.publicKey.export({ format: "jwk" }), kid: "k1" }] });
  if (url.startsWith("https://api.telegram.org")) {
    const method = url.split("/").pop(), body = JSON.parse(o.body); sent.push({ method, body });
    return Response.json({ ok: true, result: { poll: { id: "P1" } } });
  }
  assert.equal(o.headers.Authorization, "Bearer AT");
  const path = decodeURIComponent(url.slice("https://db.test/".length, -5)), body = o.body && JSON.parse(o.body);
  if (o.method === "PUT") setAt(path, body);
  if (o.method === "PATCH") Object.entries(body).forEach(([k, v]) => setAt(path + "/" + k, v));
  return Response.json(o.method === "GET" ? at(path) : body);
};
beforeEach(() => {
  sent = [];
  store = {
    league_ab: {
      config: { startDate: "2026-10-05" },
      teams: { 1: { members: [{ name: "Anh Hoàn", rank: "A" }] }, 2: { members: [{ name: "Anh Tuấn", rank: "A" }] } },
      rounds: [{ matches: [] }, { matches: [] }],
    },
    club: { private: { chatId: -100 }, links: { tg7: "anh_hoàn" } },
  };
});
const call = (method, path, body, headers = {}) =>
  handle(new Request("https://w.test" + path, { method, headers, body: body && JSON.stringify(body) }), env);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const idToken = (claims, key = tgKey.privateKey) => {
  const h = b64({ alg: "RS256", kid: "k1" }) + "." + b64(claims);
  return h + "." + createSign("RSA-SHA256").update(h).sign(key).toString("base64url");
};
const nonce = async () => (await (await call("GET", "/nonce")).json()).nonce;
const claims = async (x = {}) => ({ iss: "https://oauth.telegram.org", aud: "555", exp: Date.now() / 1000 + 600, id: 7, name: "Hoàn", nonce: await nonce(), ...x });

test("đăng nhập hợp lệ: tạo tài khoản chờ duyệt, trả token Firebase đúng người", async () => {
  const r = await call("POST", "/login", { id_token: idToken(await claims()) }, { Origin: "https://site.test" });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://site.test");
  const [h, p, s] = (await r.json()).token.split(".");
  assert.ok(createVerify("RSA-SHA256").update(h + "." + p).verify(google.publicKey, Buffer.from(s, "base64url")));
  assert.equal(JSON.parse(Buffer.from(p, "base64url")).uid, "tg7");
  assert.equal(store.club.users.tg7.role, undefined);
});
test("ID trong ADMIN_IDS thành admin", async () => {
  await call("POST", "/login", { id_token: idToken(await claims({ id: 1 })) });
  assert.equal(store.club.users.tg1.role, "admin");
});
test("từ chối token giả, sai bot, hết hạn, nonce sai", async () => {
  const bad = [
    idToken(await claims(), rsa().privateKey), idToken(await claims({ aud: "999" })), idToken(await claims({ exp: 1 })),
    idToken(await claims({ iss: "https://evil" })), idToken(await claims({ nonce: "1.2.3" })), idToken(await claims({ nonce: undefined })),
    idToken(await claims({ id: "7/role" })), "abc", undefined,
  ];
  for (const id_token of bad) assert.equal((await call("POST", "/login", { id_token })).status, 401);
  assert.equal(store.club.users, undefined);
});

const tx = (x) => ({ id: 9, transferType: "in", transferAmount: 200000, content: memoCode("anh_hoàn") + " ck", accountNumber: "123", transactionDate: "2026-10-05 10:00:00", ...x });
const auth = { Authorization: "Apikey sekret" };
test("SePay: đúng mã thì ghi cho người đó, gửi lại không nhân đôi", async () => {
  for (let i = 0; i < 2; i++) assert.deepEqual(await (await call("POST", "/sepay", tx(), auth)).json(), { success: true });
  assert.deepEqual(store.club.fund, { payments: { "anh_hoàn": { sepay_9: { amount: 200000, at: Date.UTC(2026, 9, 5, 3), source: "sepay" } } }, income: 200000 });
});
test("SePay: sai nội dung hoặc sai tài khoản thì vào mục chờ; tiền ra bỏ qua; sai khoá bị chặn", async () => {
  await call("POST", "/sepay", tx({ content: "gui quy" }), auth);
  store.club.config = { bank: { acc: "777" } };
  await call("POST", "/sepay", tx({ id: 10 }), auth);
  await call("POST", "/sepay", tx({ id: 11, transferType: "out" }), auth);
  assert.deepEqual(Object.keys(store.club.pending), ["sepay_9", "sepay_10"]);
  assert.equal(store.club.fund, undefined);
  delete store.club.pending.sepay_9; // admin đã gán xong, SePay gửi lại cũng không ghi thêm
  await call("POST", "/sepay", tx({ content: "gui quy" }), auth);
  assert.deepEqual(Object.keys(store.club.pending), ["sepay_10"]);
  assert.equal((await call("POST", "/sepay", tx(), { Authorization: "Apikey x" })).status, 401);
  assert.equal((await handle(new Request("https://w.test/sepay", { method: "POST", headers: { Authorization: "Apikey undefined" }, body: "{}" }), { ...env, SEPAY_API_KEY: undefined })).status, 401);
});

const thu = (h) => Date.UTC(2026, 9, 8, h - 7), sun = (h) => Date.UTC(2026, 9, 11, h - 7);
test("thứ 5 gửi poll đúng một lần, ghi phiếu, nhắc người thiếu", async () => {
  assert.equal((await hourly(env, thu(8))).att, "idle");
  assert.equal((await hourly(env, thu(9))).att, "poll-sent");
  assert.equal((await hourly(env, thu(10))).att, "idle");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.is_anonymous, false);
  assert.equal(sent[0].body.question, "Điểm danh | 12.10");
  assert.deepEqual(sent[0].body.options.map((o) => o.text), ["Team 1 - Anh Hoàn", "Team 2 - Anh Tuấn", "Ngủ"]);
  const H = { "X-Telegram-Bot-Api-Secret-Token": "tgsecret" };
  const vote = (ids) => call("POST", "/telegram", { poll_answer: { poll_id: "P1", user: { id: 7, first_name: "H" }, option_ids: ids } }, H);
  await vote([1]); assert.equal(store.club.attendance.r2.votes.tg7.o, "yes");
  await vote([2]); assert.equal(store.club.attendance.r2.votes.tg7.o, "no");
  await vote([]); assert.equal(store.club.attendance.r2.votes.tg7, undefined);
  await vote([0]);
  assert.equal((await hourly(env, sun(19))).att, "reminded");
  assert.equal((await hourly(env, sun(20))).att, "idle");
  assert.match(sent[1].body.text, /Anh Tuấn/); assert.doesNotMatch(sent[1].body.text, /Anh Hoàn/);
});
test("webhook Telegram: sai khoá bị chặn, /nhom chỉ admin", async () => {
  assert.equal((await call("POST", "/telegram", {})).status, 401);
  const H = { "X-Telegram-Bot-Api-Secret-Token": "tgsecret" };
  const msg = (id) => call("POST", "/telegram", { message: { text: "/nhom@bot", from: { id }, chat: { id: -5, type: "supergroup" } } }, H);
  await msg(7); assert.equal(store.club.private.chatId, -100);
  await msg(1); assert.equal(store.club.private.chatId, -5);
});

const vn = (m, d, h) => Date.UTC(2026, m - 1, d, h - 7), fee = async (...a) => (await hourly(env, vn(...a))).fee;
test("ngày 1 tự tạo đợt thu một lần, không thu trùng khoản tạo tay, không tạo lại khoản đã xoá", async () => {
  const key = "fee_quỹ_tháng_11_2026";
  assert.equal(await fee(11, 1, 0), "idle"); // chưa đặt mức quỹ
  store.club.config = { feeAmount: 200000 };
  store.club.fund = { charges: { "anh_hoàn": { [key]: { amount: 150000 } } } };
  assert.equal(await fee(10, 31, 23), "idle");
  assert.equal(await fee(11, 1, 0), "fee-created");
  assert.equal(store.club.fund.charges["anh_hoàn"][key].amount, 150000);
  assert.deepEqual(store.club.fund.charges["anh_tuấn"][key], { type: "fee", amount: 200000, label: "Quỹ tháng 11/2026", at: vn(11, 1, 0) });
  delete store.club.fund.charges["anh_tuấn"][key];
  assert.equal(await fee(11, 2, 5), "idle");
  assert.equal(await fee(12, 1, 0), "fee-created");
  store.club.config.feeAuto = false;
  assert.equal(await fee(1, 1, 0), "idle");
  assert.equal(sent.length, 0);
});
test("ngày 10 nhắc chung đúng một lần, không nêu tên hay số tiền", async () => {
  store.club.fund = { charges: { "anh_hoàn": { x: { amount: 70000 } }, "anh_tuấn": { x: { amount: 50000 } } }, payments: { "anh_tuấn": { p: { amount: 50000 } } } };
  assert.equal(await fee(11, 9, 20), "idle");
  assert.equal(await fee(11, 10, 8), "idle");
  assert.equal(await fee(11, 10, 9), "fee-reminded");
  assert.equal(await fee(11, 10, 10), "idle");
  const text = sent.find((x) => /nộp quỹ tháng 11/.test(x.body.text)).body.text;
  assert.match(text, /https:\/\/site\.test\/v2\//); assert.doesNotMatch(text, /Hoàn|Tuấn|tg:|70/);
  assert.equal(store.club.fund.income, 50000); // tổng thu tự đồng bộ
  store.club.fund.payments["anh_hoàn"] = { q: { amount: 70000 } }; sent = [];
  assert.equal(await fee(12, 10, 9), "all-paid");
  assert.equal(sent.length, 0);
});
test("lỗi phần điểm danh không chặn phần quỹ", async () => {
  store.club.config = { feeAmount: 1000 }; store.league_ab.rounds = [{ date: "2026-11-02" }];
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => String(u).includes("attendance") ? Promise.resolve(new Response("", { status: 500 })) : real(u, o);
  try { assert.deepEqual(await hourly(env, vn(11, 1, 0)), { att: "error", fee: "fee-created" }); } finally { globalThis.fetch = real; }
});
