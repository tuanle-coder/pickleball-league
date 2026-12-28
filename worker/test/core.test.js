import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../../v2/core.js";

const mem = (name, rank = "A") => ({ name, rank });
const league = {
  config: { startDate: "2026-10-05" },
  teams: [null, { members: [mem("Anh Hoàn"), mem("Hải Vân", "B")] }, { members: [mem("Anh Tuấn"), mem("Anh Loan", "B")] }],
  rounds: [
    { matches: [{ label: "A", a: ["Anh Hoàn", "Hải Vân"], b: ["Anh Tuấn", "Anh Loan"], sa: "11", sb: "7" }] },
    { matches: [] }, { date: "2026-10-21", matches: [] }, { matches: [] },
  ],
};
const ms = C.leagueMembers(league);

test("mã thành viên giữ nguyên khi đổi tên có lưu mã", () => {
  assert.equal(C.memberId({ name: "Anh Hoàn" }), "anh_hoàn");
  assert.equal(C.memberId({ name: "Hoàn Mới", id: "anh_hoàn" }), "anh_hoàn");
  assert.equal(C.memberId({ name: "A.B/C" }), "a_b_c");
  assert.equal(ms.length, 4);
});
test("lịch: thứ 2 kế tiếp, tôn trọng ngày chỉnh tay", () => {
  assert.deepEqual(C.roundDates(league), ["2026-10-05", "2026-10-12", "2026-10-21", "2026-10-26"]);
  assert.equal(C.upcomingRound(league, "2026-10-08").i, 1);
  assert.equal(C.upcomingRound(league, "2026-11-30"), null);
});
test("giờ Việt Nam", () => assert.deepEqual(C.vnNow(Date.UTC(2026, 9, 7, 18)), { iso: "2026-10-08", hour: 1, day: 4 }));
test("showmatch: chỉ người thua bị tính, sửa kết quả thì chuyển sang bên kia", () => {
  const s = { date: "2026-10-05", a: ["x", "y"], b: ["z", "t"], sa: "11", sb: "5", stake: 50000 };
  const u = C.showmatchUpdates("1", s, {}, 1);
  assert.equal(u["fund/charges/z/show_1"].amount, 50000);
  assert.equal(u["fund/charges/t/show_1"].amount, 50000);
  assert.ok(!("fund/charges/x/show_1" in u));
  const ch = { z: { show_1: {} }, t: { show_1: {} } };
  const v = C.showmatchUpdates("1", { ...s, sa: "3" }, ch, 1);
  assert.equal(v["fund/charges/z/show_1"], null);
  assert.equal(v["fund/charges/x/show_1"].amount, 50000);
  const d = C.showmatchUpdates("1", null, ch, 1);
  assert.deepEqual(d, { "showmatches/1": null, "fund/charges/z/show_1": null, "fund/charges/t/show_1": null });
  assert.equal(Object.keys(C.showmatchUpdates("1", { ...s, sa: "", sb: "" }, {}, 1)).length, 1);
});
test("phạt theo điểm danh, chốt lại thì xoá khoản cũ", () => {
  const cfg = { lateFine: 20000, absentFine: 50000 };
  const u = C.closeRoundUpdates(0, cfg, { a: "late", b: "absent", c: "excused", d: "ok" }, { d: { fine_r1: {} } }, 1);
  assert.equal(u["fund/charges/a/fine_r1"].amount, 20000);
  assert.equal(u["fund/charges/b/fine_r1"].amount, 50000);
  assert.ok(!("fund/charges/c/fine_r1" in u));
  assert.equal(u["fund/charges/d/fine_r1"], null);
});
test("quỹ: thiếu, dư, số dư", () => {
  const f = C.fundSummary({
    charges: { "anh_hoàn": { fee: { amount: 200 }, show_1: { amount: 50 } } },
    payments: { "anh_hoàn": { 1: { amount: 100 } }, "anh_tuấn": { 2: { amount: 30 } } }, expenses: { e: { amount: 80 } },
  }, ms);
  assert.equal(C.fundSummary({ income: 900, expenses: { e: { amount: 80 } } }, ms, true).balance, 820);
  const h = f.rows.find((r) => r.id === "anh_hoàn"), t = f.rows.find((r) => r.id === "anh_tuấn");
  assert.deepEqual([h.due, h.paid, h.owe, t.credit, f.balance, f.owe], [250, 100, 150, 30, 50, 150]);
});
test("mã chuyển khoản", () => {
  const c = C.memoCode("anh_hoàn");
  assert.match(c, /^QUY\d{6}$/);
  assert.equal(new Set(ms.map((m) => C.memoCode(m.id))).size, 4);
  assert.equal(C.matchMemo(`MBVCB.123. ${c.toLowerCase()} chuyen tien`, ms), "anh_hoàn");
  assert.equal(C.matchMemo(c.replace("QUY", "QUY "), ms), "anh_hoàn");
  assert.equal(C.matchMemo(c + "1", ms), null);
  assert.equal(C.matchMemo(c + " " + C.memoCode("anh_tuấn"), ms), null);
  assert.equal(C.matchMemo("ung ho quy", ms), null);
});
test("gợi ý chấm và chuyên cần", () => {
  const att = { votes: { tg1: { o: "late" }, tg2: { o: "no" } } }, links = { tg1: "anh_tuấn", tg2: "hải_vân" };
  assert.equal(C.suggestMarks(league, 0, att, links)["anh_tuấn"], "late");
  assert.deepEqual(C.suggestMarks(league, 1, att, links), { "anh_hoàn": "absent", "hải_vân": "excused", "anh_tuấn": "late", "anh_loan": "absent" });
  const s = C.attendanceStats({ r1: { marks: { a: "ok" } }, r2: { marks: { a: "late" } }, r3: { marks: { a: "absent" } }, r4: { votes: {} } }).a;
  assert.deepEqual([s.ok, s.late, s.absent, s.total], [1, 1, 1, 3]);
});
test("nội dung theo tháng vẫn nhận đúng người", () => {
  const dec = Date.UTC(2026, 11, 28), code = C.memoCode("anh_hoàn");
  assert.equal(C.payMemo("anh_hoàn", "THANG {thang}", dec, ""), code + " THANG 12");
  assert.equal(C.payMemo("anh_hoàn", "Đóng quỹ {thang}/{nam}", dec, ""), (code + " DONG QUY 12 2026").slice(0, 25).trim());
  assert.equal(C.payMemo("anh_hoàn", "{thang}/{nam}", dec, ""), code + " T12 2026");
  assert.equal(C.payMemo("anh_hoàn", "", dec, ""), code);
  assert.equal(C.payMemo("anh_hoàn", "{ten} T{thang}", dec, "Anh Hoàn"), code + " ANH HOAN T12");
  assert.equal(C.payMemo("anh_hoàn", "{ten} T{thang}", dec, "Trang Nguyễn"), code + " TRANGNGUYEN T12"); // quá dài thì bỏ dấu cách, giữ đủ tháng
  assert.equal(C.payMemo("anh_hoàn", "{ten} T{thang}", dec, "Đặng Nguyễn Phương Trinh"), code + " DANGNGUYENP T12");
  assert.equal(C.matchMemo("CT DEN " + (code + " ANH HOAN T12").replace(/ /g, ""), ms), "anh_hoàn");
  assert.equal(C.clubConfig({ memoNote: "THANG {thang}" }).memoNote, "{ten} T{thang}"); // cài đặt mặc định cũ
  assert.match(C.payMemo("anh_hoàn", "THANG {thang}", Date.UTC(2026, 11, 31, 18), ""), /THANG 1$/);
  for (const n of ["THANG {thang}", "{thang}/{nam}", "QUY 122026", "quỹ đội tháng {thang} năm {nam}"]) {
    const memo = C.payMemo("anh_hoàn", n, dec, "");
    assert.ok(memo.length <= 25);
    for (const x of [memo, memo.replace(/ /g, ""), "MBVCB.99." + memo + ".CT tu 0123456789", memo.toLowerCase()]) assert.equal(C.matchMemo(x, ms), "anh_hoàn", x);
  }
});
test("tách khoản còn phải nộp: trừ khoản cũ trước, tổng khớp số còn thiếu", () => {
  const charges = [{ id: "c", amount: 50, at: 3 }, { id: "a", amount: 200, at: 1 }, { id: "b", amount: 20, at: 2 }];
  const f = (paid) => C.splitCharges({ charges, paid });
  assert.deepEqual(f(210).unpaid.map((x) => [x.id, x.left]), [["b", 10], ["c", 50]]);
  assert.deepEqual(f(210).settled.map((x) => x.id), ["a"]);
  assert.equal(f(0).unpaid.reduce((s, x) => s + x.left, 0), 270);
  assert.equal(f(999).unpaid.length, 0);
});
