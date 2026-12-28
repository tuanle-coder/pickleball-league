// Phần tính toán thuần (không đụng mạng/giao diện), dùng chung cho web và Cloudflare Worker.

export const DEFAULT_CLUB_CONFIG = {
  feeAmount: 0,        // quỹ cố định mỗi đợt
  feeAuto: true,       // tự tạo đợt thu vào ngày 1 hàng tháng
  feeRemindDay: 10,    // ngày nhắc nộp quỹ hàng tháng, 0 = không nhắc
  feeRemindHour: 9,
  lateFine: 0,         // phạt đi muộn
  absentFine: 0,       // phạt vắng không báo
  showStake: 0,        // tiền kèo Showmatch điền sẵn (mỗi người thua), sửa được từng trận
  pollDay: 4,          // 0 = Chủ nhật … 4 = Thứ 5
  pollHour: 9,         // giờ Việt Nam
  remindHour: 19,      // giờ nhắc, ngày trước buổi đánh
  memoNote: "{ten} T{thang}", // phần chữ sau mã chuyển khoản
  bank: { code: "", acc: "", holder: "" },
};
export function clubConfig(c) {
  c = c || {};
  const num = (k) => (Number.isFinite(Number(c[k])) && c[k] != null && c[k] !== "" ? Number(c[k]) : DEFAULT_CLUB_CONFIG[k]);
  return {
    ...DEFAULT_CLUB_CONFIG, ...c,
    feeAmount: num("feeAmount"), lateFine: num("lateFine"), absentFine: num("absentFine"), showStake: num("showStake"),
    pollDay: num("pollDay"), pollHour: num("pollHour"), remindHour: num("remindHour"),
    feeAuto: c.feeAuto !== false, feeRemindDay: num("feeRemindDay"), feeRemindHour: num("feeRemindHour"),
    // "THANG {thang}" là mặc định cũ đã lưu trong cài đặt, chuyển sang mẫu có tên người nộp
    memoNote: c.memoNote == null || c.memoNote === "THANG {thang}" ? DEFAULT_CLUB_CONFIG.memoNote : c.memoNote,
    bank: { ...DEFAULT_CLUB_CONFIG.bank, ...(c.bank || {}) },
  };
}

// Firebase trả mảng thành object {0:..,1:..} khi có phần tử trống
export function toArr(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  if (typeof v === "object") return Object.keys(v).sort((a, b) => a - b).map((k) => v[k]);
  return [];
}

// ─── Thành viên ─────────────────────────────────────────────────────────────
// Mã cố định của thành viên. Người cũ chưa có mã thì suy ra từ tên; đổi tên thì mã được lưu kèm nên không mất liên kết.
export function memberId(m) {
  return m.id || String(m.name).trim().normalize("NFC").toLowerCase().replace(/[.#$/[\]\s]+/g, "_");
}
export function leagueMembers(league) {
  const out = [], teams = (league && league.teams) || {};
  ["1", "2"].forEach((t) => toArr((teams[t] || {}).members).forEach((m) => {
    if (m && m.name) out.push({ id: memberId(m), name: String(m.name), rank: m.rank === "B" ? "B" : "A", team: t });
  }));
  return out;
}

// ─── Trận & lịch ────────────────────────────────────────────────────────────
export function winner(m) {
  if (m.sa == null || m.sb == null || m.sa === "" || m.sb === "") return null;
  const a = Number(m.sa), b = Number(m.sb);
  if (isNaN(a) || isNaN(b) || a === b) return null;
  return a > b ? "1" : "2";
}
const DAY = 86400000;
const parseUTC = (s) => { const [y, m, d] = String(s || "").split("-").map(Number); return y && m && d ? Date.UTC(y, m - 1, d) : null; };
const isoUTC = (t) => new Date(t).toISOString().slice(0, 10);
export function roundDates(league) {
  let prev = null;
  return toArr(league.rounds).map((r, i) => {
    let iso = (r && r.date) || "";
    if (!iso && i === 0) iso = (league.config || {}).startDate || "";
    if (!iso && parseUTC(prev) != null) {
      const t = parseUTC(prev), wd = new Date(t).getUTCDay();
      iso = isoUTC(t + (((8 - wd) % 7) || 7) * DAY);
    }
    prev = iso;
    return iso;
  });
}
export const roundKey = (i) => "r" + (i + 1);
export function vnNow(now = Date.now()) {
  const d = new Date(now + 7 * 3600000);
  return { iso: d.toISOString().slice(0, 10), hour: d.getUTCHours(), day: d.getUTCDay() };
}
export function daysBetween(a, b) { return Math.round((parseUTC(b) - parseUTC(a)) / DAY); }
// Vòng gần nhất diễn ra trong 1..maxDays ngày tới
export function upcomingRound(league, todayIso, maxDays = 7) {
  const xs = roundDates(league).map((iso, i) => ({ i, iso, d: iso ? daysBetween(todayIso, iso) : -1 }))
    .filter((x) => x.d >= 1 && x.d <= maxDays).sort((a, b) => a.d - b.d);
  return xs[0] || null;
}
export const fmtDate = (iso) => { const [y, m, d] = String(iso).split("-"); return `${d}/${m}/${y}`; };

// ─── Chuyên cần ─────────────────────────────────────────────────────────────
export const MARKS = { ok: "Đúng giờ", late: "Đi muộn", excused: "Báo vắng", absent: "Vắng" };
// Phiếu của từng thành viên (votes lưu theo tài khoản Telegram, links nối tài khoản → thành viên)
export function votesByMember(att, links) {
  const out = {};
  Object.entries((att && att.votes) || {}).forEach(([uid, v]) => { const mid = (links || {})[uid]; if (mid) out[mid] = v.o; });
  return out;
}
// Gợi ý trước khi admin chấm: ai có tên trong trận là có mặt, còn lại dựa vào phiếu
export function suggestMarks(league, i, att, links) {
  const votes = votesByMember(att, links), played = new Set();
  toArr((toArr(league.rounds)[i] || {}).matches).forEach((m) => [...toArr(m.a), ...toArr(m.b)].forEach((n) => winner(m) && played.add(n)));
  const out = {};
  leagueMembers(league).forEach((m) => {
    const v = votes[m.id];
    out[m.id] = v === "late" ? "late" : played.has(m.name) || v === "yes" ? "ok" : v === "no" ? "excused" : "absent";
  });
  return out;
}
export function attendanceStats(attendance) {
  const out = {};
  Object.values(attendance || {}).forEach((r) => Object.entries((r && r.marks) || {}).forEach(([mid, k]) => {
    const x = out[mid] || (out[mid] = { ok: 0, late: 0, excused: 0, absent: 0, total: 0, rate: 0 });
    if (!(k in MARKS)) return;
    x[k]++; x.total++;
  }));
  Object.values(out).forEach((x) => { x.rate = x.total ? (x.ok + x.late) / x.total : 0; });
  return out;
}

// ─── Quỹ ────────────────────────────────────────────────────────────────────
// Đợt thu. Mã suy ra từ tên đợt, nên tạo tay và tạo tự động cùng một tháng không bị thu hai lần.
export const monthFeeLabel = (iso) => { const [y, m] = iso.split("-"); return `Quỹ tháng ${Number(m)}/${y}`; };
export const feeKey = (label) => "fee_" + memberId({ name: label });
export function feeUpdates(members, label, amount, at) {
  return Object.fromEntries(members.map((m) => [`fund/charges/${m.id}/${feeKey(label)}`, { type: "fee", amount, label, at }]));
}

// Tiền phạt phát sinh từ điểm danh một vòng. Chốt lại thì ghi đè, khoản không còn đúng bị xoá.
export function closeRoundUpdates(i, config, marks, charges, at) {
  const cfg = clubConfig(config), key = "fine_" + roundKey(i), up = {};
  new Set([...Object.keys(charges || {}), ...Object.keys(marks || {})]).forEach((mid) => {
    const v = (marks || {})[mid], path = `fund/charges/${mid}/${key}`;
    if (v === "late" && cfg.lateFine > 0) up[path] = { type: "fine", amount: cfg.lateFine, label: `Đi muộn vòng ${i + 1}`, at };
    else if (v === "absent" && cfg.absentFine > 0) up[path] = { type: "fine", amount: cfg.absentFine, label: `Vắng không báo vòng ${i + 1}`, at };
    else if (((charges || {})[mid] || {})[key]) up[path] = null;
  });
  return up;
}

// ─── Showmatch (trận kèo) ───────────────────────────────────────────────────
// {date, a:[mã], b:[mã], sa, sb, stake}: tách khỏi vòng đấu nên không tính vào điểm giải hay thống kê.
export function showLosers(s) {
  const w = winner(s || {});
  return w ? toArr(w === "1" ? s.b : s.a) : [];
}
export function showmatchUpdates(id, show, charges, at) {
  const key = "show_" + id, up = { ["showmatches/" + id]: show || null };
  const losers = show && Number(show.stake) > 0 ? showLosers(show) : [];
  Object.keys(charges || {}).forEach((mid) => { if (charges[mid][key]) up[`fund/charges/${mid}/${key}`] = null; });
  losers.forEach((mid) => {
    up[`fund/charges/${mid}/${key}`] = { type: "show", amount: Number(show.stake), label: `Thua Showmatch ${fmtDate(show.date)}`, at };
  });
  return up;
}

const sum = (xs) => xs.reduce((s, x) => s + (Number(x && x.amount) || 0), 0);
// Tiền nộp lưu theo người: payments/{mã}/{id}, để mỗi thành viên chỉ đọc được phần của mình.
const allPayments = (fund) => Object.entries((fund && fund.payments) || {}).flatMap(([mid, ps]) => Object.entries(ps || {}).map(([id, p]) => ({ id, mid, ...p })));
export const totalIncome = (fund) => sum(allPayments(fund));
// partial = người xem chỉ có dữ liệu của mình, nên tổng thu lấy từ số tổng fund/income
export function fundSummary(fund, members, partial = false) {
  fund = fund || {};
  const pays = allPayments(fund);
  const exps = Object.entries(fund.expenses || {}).map(([id, p]) => ({ id, ...p }));
  const rows = members.map((m) => {
    const charges = Object.entries((fund.charges || {})[m.id] || {}).map(([id, c]) => ({ id, ...c }));
    const payments = pays.filter((p) => p.mid === m.id);
    const due = sum(charges), paid = sum(payments);
    return { ...m, charges, payments, due, paid, owe: Math.max(0, due - paid), credit: Math.max(0, paid - due) };
  });
  const income = partial ? Number(fund.income) || 0 : sum(pays), spent = sum(exps);
  return { rows, income, spent, balance: income - spent, owe: rows.reduce((s, r) => s + r.owe, 0), expenses: exps, payments: pays };
}

// Trừ tiền đã đóng vào khoản cũ trước, để biết còn phải nộp những khoản nào. Tổng "left" luôn bằng row.owe.
export function splitCharges(row) {
  let money = row.paid;
  const unpaid = [], settled = [];
  [...row.charges].sort((a, b) => (a.at || 0) - (b.at || 0)).forEach((c) => {
    const use = Math.min(money, Number(c.amount) || 0), left = (Number(c.amount) || 0) - use;
    money -= use;
    (left > 0 ? unpaid : settled).push({ ...c, left });
  });
  return { unpaid, settled };
}

// Mã chuyển khoản cố định của từng người, ví dụ QUY042137
export function memoCode(mid) {
  let h = 2166136261;
  for (const ch of String(mid)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return "QUY" + String(h % 1000000).padStart(6, "0");
}
// Nội dung đầy đủ: mã + ghi chú do admin đặt. {ten} thay bằng tên người nộp, {thang} và {nam} theo ngày nộp.
// Ví dụ "QUY924655 ANH TUAN T1". Chỉ dùng chữ không dấu và số, tối đa 25 ký tự để ngân hàng không cắt hay đổi nội dung;
// tên dài thì rút gọn tên để không mất mã và tháng.
const ascii = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "D").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
export function payMemo(mid, note, now = Date.now(), name = "") {
  const [y, m] = vnNow(now).iso.split("-"), max = 25;
  const build = (ten) => {
    let n = ascii(String(note || "").replace(/\{thang\}/gi, String(Number(m))).replace(/\{nam\}/gi, y).replace(/\{ten\}/gi, ten));
    if (/^\d/.test(n)) n = "T" + n; // tránh dính số vào mã khi ngân hàng bỏ khoảng trắng
    return (memoCode(mid) + " " + n).trim();
  };
  let ten = ascii(name);
  if (build(ten).length > max) ten = ten.replace(/ /g, "");
  while (ten && build(ten).length > max) ten = ten.slice(0, -1);
  return build(ten).slice(0, max).trim();
}
// Tìm người đóng từ nội dung chuyển khoản, chỉ dựa vào mã. Không rõ hoặc khớp nhiều người thì trả null để admin gán tay.
export function matchMemo(content, members) {
  const codes = new Set([...String(content || "").toUpperCase().matchAll(/QUY[\s.\-]*(\d{6})(?!\d)/g)].map((x) => "QUY" + x[1]));
  const hit = members.filter((m) => codes.has(memoCode(m.id)));
  return hit.length === 1 ? hit[0].id : null;
}
export function qrUrl(bank, amount, memo) {
  if (!bank || !bank.acc || !bank.code) return "";
  const q = new URLSearchParams({ acc: bank.acc, bank: bank.code, amount: String(amount), des: memo });
  return "https://qr.sepay.vn/img?" + q;
}

// Ngân hàng nhận quỹ (tên ngắn theo danh sách của SePay)
export const BANKS = ["Vietcombank", "VietinBank", "BIDV", "Agribank", "MBBank", "Techcombank", "ACB", "VPBank", "TPBank", "Sacombank", "OCB",
  "VIB", "MSB", "HDBank", "SHB", "Eximbank", "LPBank", "SeABank", "KienLongBank", "ShinhanBank", "NamABank", "ABBANK"];
