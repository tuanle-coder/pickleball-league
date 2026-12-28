// Tài khoản, quỹ, showmatch, điểm danh. Nạp trước phần chính trong index.html,
// các hook và icon (useState, IcX…) được khai báo ở đó.

const vnd = n => Number(n || 0).toLocaleString("vi-VN") + "đ";
const parseVnd = s => Number(String(s).replace(/\D/g, "")) || 0;
const fmtDay = ms => { const d = new Date(ms); return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0"); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const CLUB_PARTS = ["config", "links", "attendance", "showmatches"];

// Xem thử trên máy: http://localhost:PORT/v2/?demo=admin hoặc ?demo=member. Không đọc/ghi dữ liệu câu lạc bộ thật.
const CLUB_DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? new URLSearchParams(location.search).get("demo") : null;

function demoClub(league) {
  const C = window.CORE, ms = C.leagueMembers(league), links = {}, users = {};
  ms.forEach((m, i) => { if (i !== 5) { links["tg" + (100 + i)] = m.id; users["tg" + (100 + i)] = { name: m.name, role: i ? "member" : "admin" }; } });
  users.tg999 = { name: "Người mới", username: "nguoimoi", want: ms[5] ? ms[5].id : "" };
  const config = { feeAmount: 200000, lateFine: 20000, absentFine: 50000, showStake: 50000, pollDay: 4, pollHour: 9, bank: { code: "MBBank", acc: "0000000000", holder: "QUY DEMO" } };
  let club = { config, links, users, attendance: {}, showmatches: {}, fund: { charges: {}, payments: {}, expenses: {} }, pending: {} };
  const put = up => { club = applyPaths(club, up); };
  ms.forEach((m, i) => {
    put({ [`fund/charges/${m.id}/fee_demo`]: { type: "fee", amount: 200000, label: "Quỹ tháng 10/2026", at: Date.now() } });
    if (i % 3) put({ [`fund/payments/${m.id}/p${i}`]: { amount: 200000, at: Date.now(), source: "sepay" } });
  });
  const nx = league.rounds.findIndex(r => !hasScore(r));
  league.rounds.slice(0, nx < 0 ? undefined : nx).forEach((_, r) => {
    const marks = Object.fromEntries(ms.map((m, i) => [m.id, (i + r) % 7 === 0 ? "late" : (i * 3 + r) % 11 === 0 ? "absent" : (i + 2 * r) % 9 === 0 ? "excused" : "ok"]));
    const said = Object.fromEntries(Object.entries(links).filter(([, mid]) => marks[mid] !== "absent").map(([u, mid]) => [u, { o: marks[mid] === "excused" ? "no" : "yes" }]));
    put({ [`attendance/r${r + 1}`]: { marks, votes: said, pollId: "demo" + r }, ...C.closeRoundUpdates(r, config, marks, club.fund.charges, Date.now()) });
  });
  const votes = {}; Object.keys(links).slice(0, 11).forEach((u, i) => { votes[u] = { o: i % 5 === 4 ? "no" : i % 6 === 5 ? "late" : "yes" }; });
  if (nx >= 0) put({ [`attendance/r${nx + 1}/votes`]: votes, [`attendance/r${nx + 1}/pollId`]: "demo" });
  const t1 = ms.filter(m => m.team === "1"), t2 = ms.filter(m => m.team === "2");
  if (t1.length > 1 && t2.length > 1) put(C.showmatchUpdates("demo", { date: "2026-10-19", a: [t1[0].id, t1[1].id], b: [t2[0].id, t2[1].id], sa: "11", sb: "8", stake: 50000 }, club.fund.charges, Date.now()));
  put({ "fund/expenses/e1": { amount: 600000, label: "Tiền sân tuần 1", at: Date.now() }, "pending/x1": { amount: 200000, at: Date.now(), content: "NGUYEN VAN A chuyen tien" } });
  club.fund.income = C.totalIncome(club.fund);
  if (CLUB_DEMO !== "admin") { // giống web thật: thành viên chỉ nhận dữ liệu của mình
    const mid = links.tg103, own = x => (x[mid] ? { [mid]: x[mid] } : {});
    club = { ...club, users: { tg103: users.tg103 }, pending: {}, fund: { ...club.fund, charges: own(club.fund.charges), payments: own(club.fund.payments) } };
  }
  return club;
}

// Ghi nhiều đường dẫn "a/b/c" vào object, null = xoá (giống update của Firebase)
function applyPaths(obj, up) {
  const out = { ...obj };
  Object.entries(up).forEach(([p, v]) => {
    const ks = p.split("/"), last = ks.pop(); let o = out;
    ks.forEach(k => { o[k] = { ...(o[k] || {}) }; o = o[k]; });
    if (v == null) delete o[last]; else o[last] = v;
  });
  return out;
}

// ─── KẾT NỐI ─────────────────────────────────────────────────────────────────
function useClub(data, loaded) {
  const cfg = window.CLUB || {};
  const on = !!CLUB_DEMO || !!(cfg.api && cfg.telegramClientId);
  const [uid, setUid] = useState(CLUB_DEMO ? (CLUB_DEMO === "admin" ? "tg100" : "tg103") : null);
  const [ready, setReady] = useState(!on || !!CLUB_DEMO);
  const [user, setUser] = useState(null);
  const [club, setClub] = useState({});
  const nonce = useRef("");
  const [canLogin, setCanLogin] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { if (CLUB_DEMO && loaded && !club.config) setClub(demoClub(data)); }, [loaded]);

  useEffect(() => {
    if (!on || CLUB_DEMO) return;
    let off = null;
    const start = () => { if (!off) off = window.__fb.onAuth(u => { setUid(u ? u.uid : null); setReady(true); }); };
    if (window.__fb) start(); else window.addEventListener("fb-ready", start);
    return () => { window.removeEventListener("fb-ready", start); off && off(); };
  }, []);

  // Popup phải mở ngay khi bấm nên lấy sẵn nonce, làm mới trước khi hết hạn
  useEffect(() => {
    if (!on || CLUB_DEMO || !ready || uid) return;
    let dead = false;
    const load = () => fetch(cfg.api + "/nonce").then(r => r.json()).then(j => { if (!dead && j.nonce) { nonce.current = j.nonce; setCanLogin(true); } })
      .catch(() => !dead && setErr("Không kết nối được máy chủ đăng nhập"));
    load(); const t = setInterval(load, 8 * 60000);
    if (!document.getElementById("tg-login")) {
      const s = document.createElement("script"); s.id = "tg-login"; s.src = "https://oauth.telegram.org/js/telegram-login.js"; document.head.appendChild(s);
    }
    return () => { dead = true; clearInterval(t); };
  }, [ready, uid]);

  useEffect(() => {
    if (!uid || CLUB_DEMO) { if (!CLUB_DEMO) setUser(null); return; }
    const fb = window.__fb;
    return fb.onValue(fb.ref(fb.db, "club/users/" + uid), s => setUser(s.val() || {}), () => setUser({}));
  }, [uid]);

  const me = CLUB_DEMO ? (club.users || {})[uid] : user;
  const role = (me && me.role) || null;
  const mid = (club.links || {})[uid] || null;
  const listen = paths => {
    const fb = window.__fb;
    const offs = paths.map(k => fb.onValue(fb.ref(fb.db, "club/" + k), s => {
      setClub(c => applyPaths(c, { [k]: s.val() == null ? (k === "fund/income" ? 0 : {}) : s.val() }));
      setGot(g => ({ ...g, [k]: true }));
    }, e => console.error(k, e.message)));
    return () => offs.forEach(f => f());
  };
  const [got, setGot] = useState({});
  useEffect(() => {
    if (CLUB_DEMO) return;
    setClub({}); setGot({});
    if (role) return listen([...CLUB_PARTS, ...(role === "admin" ? ["fund", "users", "pending"] : ["fund/expenses", "fund/income"])]);
  }, [uid, role]);
  // Thành viên chỉ được đọc khoản của chính mình (luật Firebase chặn phần còn lại)
  const ownPaths = role === "member" && mid ? [`fund/charges/${mid}`, `fund/payments/${mid}`] : [];
  useEffect(() => {
    if (CLUB_DEMO || !ownPaths.length) return;
    const off = listen(ownPaths);
    return () => { off(); setClub(c => applyPaths(c, Object.fromEntries(ownPaths.map(p => [p, null])))); };
  }, [uid, role, mid]);
  const need = [...CLUB_PARTS, ...(role === "admin" ? ["fund"] : ["fund/expenses", "fund/income", ...ownPaths])];
  const clubReady = CLUB_DEMO ? !!club.config : need.every(k => got[k]);

  const latest = useRef(club); latest.current = club;
  const update = useCallback(up => {
    // Đổi tiền nộp thì ghi luôn tổng thu mới cho thành viên xem
    if (Object.keys(up).some(k => k.startsWith("fund/payments/"))) up = { ...up, "fund/income": window.CORE.totalIncome(applyPaths(latest.current, up).fund) };
    if (CLUB_DEMO) { setClub(c => applyPaths(c, up)); return Promise.resolve(true); }
    const fb = window.__fb;
    return fb.update(fb.ref(fb.db, "club"), up).then(() => true, e => { alert("Không lưu được: " + e.message); return false; });
  }, []);

  const login = () => {
    setErr("");
    if (!window.Telegram || !window.Telegram.Login || !nonce.current) { setErr("Đang tải, thử lại sau vài giây"); return; }
    window.Telegram.Login.auth({ client_id: cfg.telegramClientId, scope: ["profile"], lang: "vi", nonce: nonce.current }, async r => {
      if (r.error) { if (r.error !== "popup_closed") setErr("Telegram báo lỗi: " + r.error); return; }
      try {
        const res = await fetch(cfg.api + "/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id_token: r.id_token }) });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        await window.__fb.signIn(j.token);
      } catch (e) { setErr(e.message || "Đăng nhập không thành công"); }
    });
  };
  const logout = () => CLUB_DEMO ? alert("Đang xem thử") : window.__fb.signOut();

  const members = useMemo(() => window.CORE ? window.CORE.leagueMembers(data) : [], [data]);
  return {
    on, ready, clubReady, uid, me, role, club, update, login, logout, err, canLogin, members, mid,
    mine: members.find(m => m.id === mid) || null,
    isAdmin: role === "admin", isMember: !!role, canEdit: !on || role === "admin",
    config: window.CORE ? window.CORE.clubConfig(club.config) : {},
    nameOf: id => (members.find(m => m.id === id) || { name: id }).name,
  };
}

// ─── ĐĂNG NHẬP ───────────────────────────────────────────────────────────────
function LoginCard({ c }) {
  const [want, setWant] = useState("");
  if (!c.ready || (c.uid && !c.me)) return <div className="card empty">Đang tải…</div>;
  if (!c.uid) return (
    <div className="card" style={{ textAlign: "center", padding: "28px 18px" }}>
      <h2 className="cl-h">Đăng nhập thành viên</h2>
      <p className="cl-p">Xem quỹ, chuyên cần và phân tích cá nhân. Dùng tài khoản Telegram, không cần mật khẩu.</p>
      <button className="btn block" disabled={!c.canLogin} onClick={c.login}>Đăng nhập bằng Telegram</button>
      {c.err && <p className="cl-err">{c.err}</p>}
    </div>
  );
  const taken = c.me.want && c.members.find(m => m.id === c.me.want);
  return (
    <div className="card">
      <h2 className="cl-h">Chờ admin duyệt</h2>
      <p className="cl-p">{taken ? <>Bạn đã nhận là <b>{taken.name}</b>. Admin duyệt xong thì trang này tự mở.</> : "Chọn tên của bạn trong đội để admin duyệt."}</p>
      <div className="row">
        <select className="field" aria-label="Tên của bạn" value={want} onChange={e => setWant(e.target.value)}>
          <option value="">{taken ? "Đổi tên khác" : "Chọn tên"}</option>
          {c.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button className="btn" disabled={!want} onClick={() => c.update({ [`users/${c.uid}/want`]: want })}>Gửi</button>
      </div>
      <button className="btn ghost sm" style={{ marginTop: 14 }} onClick={c.logout}>Đăng xuất</button>
    </div>
  );
}

// ─── Ô NHẬP DÙNG CHUNG ───────────────────────────────────────────────────────
const MoneyField = ({ value, onChange, ...p }) => (
  <input className="field" inputMode="numeric" value={value ? Number(value).toLocaleString("vi-VN") : ""} placeholder="0" onChange={e => onChange(parseVnd(e.target.value))} {...p} />
);
const MemberSelect = ({ c, value, onChange, label = "Chọn thành viên" }) => (
  <select className="field" aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
    <option value="">{label}</option>
    {c.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
  </select>
);

// ─── QUỸ ─────────────────────────────────────────────────────────────────────
// Mã QR và thông tin chuyển khoản cho đúng số tiền còn thiếu
function PayBox({ c, row }) {
  const C = window.CORE, b = c.config.bank, memo = C.payMemo(row.id, c.config.memoNote, undefined, row.name);
  const [copied, setCopied] = useState("");
  if (!b.acc || !b.code) return <p className="hint" style={{ margin: 0 }}>Admin chưa khai tài khoản nhận quỹ.</p>;
  const line = (k, l, v, raw) => <div className="cl-row cl-item"><span className="n">{v}<small>{l}</small></span>
    <button className="btn ghost sm" aria-label={"Chép " + l.toLowerCase()} onClick={() => navigator.clipboard.writeText(raw || v).then(() => setCopied(k), () => {})}>{copied === k ? "Đã chép" : "Chép"}</button></div>;
  return (<>
    <div className="cl-pay">
      {CLUB_DEMO ? <div className="cl-qr">QR mẫu</div> : <img className="cl-qr" src={C.qrUrl(b, row.owe, memo)} alt={"Mã QR chuyển " + vnd(row.owe)} />}
      <div className="cl-info">
        {line("acc", [b.code, b.holder].filter(Boolean).join(" · "), b.acc)}
        {line("amt", "Số tiền", vnd(row.owe), String(row.owe))}
        {line("memo", "Nội dung, cần giữ nguyên", memo)}
      </div>
    </div>
    <p className="hint" style={{ margin: "10px 0 0" }}>Quét bằng app ngân hàng, hoặc nhấn giữ mã để lưu ảnh rồi chọn ảnh trong mục quét QR. Chuyển xong, quỹ tự cập nhật khi ngân hàng báo có.</p>
  </>);
}

// Phần quỹ của riêng người đang xem
function MyFund({ c, row }) {
  const { unpaid, settled } = window.CORE.splitCharges(row);
  const [all, setAll] = useState(false);
  const hist = [...row.payments].sort((a, b) => b.at - a.at);
  const kind = { fee: "Quỹ cố định", fine: "Phạt", show: "Kèo Showmatch" };
  return (<>
    <div className="card">
      <div className="cl-due">
        <span>{row.owe ? "Bạn cần nộp" : "Bạn đã đóng đủ quỹ"}</span>
        <b style={{ color: row.owe ? "var(--bad)" : "var(--good)" }}>{row.owe ? vnd(row.owe) : row.credit ? "Dư " + vnd(row.credit) : "0đ"}</b>
      </div>
      {unpaid.map(x => <div key={x.id} className="cl-row cl-item"><span className="n">{x.label}<small>{kind[x.type]}{x.left < x.amount ? ` · đã nộp ${vnd(x.amount - x.left)} trên ${vnd(x.amount)}` : ""}</small></span><b className="mono">{vnd(x.left)}</b></div>)}
    </div>
    {row.owe > 0 && <div className="card"><div className="ch"><h2>Chuyển khoản</h2></div><PayBox c={c} row={row} /></div>}
    <div className="card">
      <div className="ch"><h2>Bạn đã nộp</h2><b className="mono">{vnd(row.paid)}</b></div>
      {!hist.length && <p className="hint" style={{ margin: 0 }}>Chưa có lần nộp nào.</p>}
      {hist.map(p => <div key={p.id} className="cl-row cl-item"><span className="n">Nộp ngày {fmtDay(p.at)}<small>{p.source === "sepay" ? "Chuyển khoản" : "Admin ghi nhận"}</small></span><b className="mono" style={{ color: "var(--good)" }}>{vnd(p.amount)}</b></div>)}
      {settled.length > 0 && <button className="btn ghost block sm" style={{ marginTop: 10 }} aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Ẩn các khoản đã xong" : `Xem ${settled.length} khoản đã xong`}</button>}
      {all && settled.map(x => <div key={x.id} className="cl-row cl-item"><span className="n">{x.label}<small>{kind[x.type]}</small></span><b className="mono">{vnd(x.amount)}</b></div>)}
    </div>
  </>);
}

function FundView({ c }) {
  const C = window.CORE;
  const f = useMemo(() => C.fundSummary(c.club.fund, c.members, !c.isAdmin), [c.club.fund, c.members, c.isAdmin]);
  const [open, setOpen] = useState(null);
  const mine = f.rows.find(r => r.id === c.mid);
  const rows = [...f.rows].sort((a, b) => b.owe - a.owe || a.name.localeCompare(b.name, "vi"));
  // Thành viên chỉ thấy khoản chi, không thấy ai đã nộp gì
  const log = [
    ...(c.isAdmin ? f.payments : []).map(p => ({ id: "p" + p.id, at: p.at, amount: p.amount, label: c.nameOf(p.mid) + " đóng quỹ", sub: p.source === "sepay" ? "Tự ghi nhận" : "Admin ghi tay", del: `fund/payments/${p.mid}/${p.id}`, auto: p.source === "sepay" })),
    ...f.expenses.map(p => ({ id: "e" + p.id, at: p.at, amount: -p.amount, label: p.label, sub: "Chi", del: "fund/expenses/" + p.id })),
  ].sort((a, b) => b.at - a.at);
  const [all, setAll] = useState(false);
  const del = (path, name) => { if (confirm(`Xoá "${name}"?`)) c.update({ [path]: null }); };
  return (<>
    {mine ? <MyFund c={c} row={mine} /> : !c.isAdmin && <div className="card empty">Admin chưa gán tên của bạn trong đội.</div>}
    <div className="card">
      <div className="ch"><h2>Quỹ đội</h2></div>
      <div className="cl-3">
        <div><b>{vnd(f.balance)}</b><span>Còn trong quỹ</span></div>
        <div><b>{vnd(f.income)}</b><span>Đã thu</span></div>
        <div><b>{vnd(f.spent)}</b><span>Đã chi</span></div>
      </div>
    </div>
    {c.isAdmin && <FundAdmin c={c} />}
    {c.isAdmin && <div className="card">
      <div className="ch"><h2>Thành viên</h2><span className="hint">Tổng còn thiếu {vnd(f.owe)}</span></div>
      {rows.map(r => <div key={r.id} className="cl-item">
        <button className="cl-row" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
          <span className="n">{r.name}<small>Đã đóng {vnd(r.paid)} / {vnd(r.due)}</small></span>
          <b className="mono" style={{ color: r.owe ? "var(--bad)" : "var(--good)" }}>{r.owe ? "−" + vnd(r.owe) : r.credit ? "+" + vnd(r.credit) : "Đủ"}</b>
        </button>
        {open === r.id && <div className="cl-det">
          {!r.charges.length && <span className="hint">Chưa có khoản nào</span>}
          {r.charges.sort((a, b) => b.at - a.at).map(x => <div key={x.id}><span>{x.label}</span><b>{vnd(x.amount)}</b>
            {c.isAdmin && x.type !== "show" && <button className="iconbtn" aria-label={"Xoá " + x.label} onClick={() => del(`fund/charges/${r.id}/${x.id}`, x.label)}><IcTrash /></button>}</div>)}
        </div>}
      </div>)}
    </div>}
    <div className="card">
      <div className="ch"><h2>{c.isAdmin ? "Sổ thu chi" : "Quỹ đã chi"}</h2><span className="hint">{log.length} khoản</span></div>
      {!log.length && <div className="empty">{c.isAdmin ? "Chưa có thu chi" : "Chưa có khoản chi nào"}</div>}
      {(all ? log : log.slice(0, 8)).map(x => <div key={x.id} className="cl-row cl-item">
        <span className="n">{x.label}<small>{fmtDay(x.at)} · {x.sub}</small></span>
        <b className="mono" style={{ color: x.amount < 0 ? "var(--ink2)" : "var(--good)" }}>{x.amount < 0 ? "−" : "+"}{vnd(Math.abs(x.amount))}</b>
        {c.isAdmin && !x.auto && <button className="iconbtn" aria-label={"Xoá " + x.label} onClick={() => del(x.del, x.label)}><IcTrash /></button>}
      </div>)}
      {log.length > 8 && <button className="btn ghost block sm" style={{ marginTop: 10 }} onClick={() => setAll(!all)}>{all ? "Thu gọn" : "Xem tất cả"}</button>}
    </div>
  </>);
}

function FundAdmin({ c }) {
  const [kind, setKind] = useState("fee");
  const [amt, setAmt] = useState(0), [txt, setTxt] = useState(""), [who, setWho] = useState("");
  const monthLabel = window.CORE.monthFeeLabel(isoD(new Date()));
  const pick = k => { setKind(k); setTxt(""); setWho(""); setAmt(0); };
  const amount = amt || (kind === "fee" ? c.config.feeAmount : 0);
  const label = txt.trim() || (kind === "fee" ? monthLabel : "");
  const ok = amount > 0 && (kind === "pay" ? who : label);
  const submit = async () => {
    const at = Date.now(); let up = {};
    if (kind === "fee") {
      const key = window.CORE.feeKey(label), ch = (c.club.fund || {}).charges || {};
      const again = c.members.some(m => (ch[m.id] || {})[key]);
      if (!confirm(`${again ? "Đợt này đã có, số tiền sẽ được ghi đè. " : ""}Thu "${label}" ${vnd(amount)} mỗi người, ${c.members.length} người?`)) return;
      up = window.CORE.feeUpdates(c.members, label, amount, at);
    } else if (kind === "pay") up[`fund/payments/${who}/m_${newId()}`] = { amount, at, source: "manual" };
    else up["fund/expenses/" + newId()] = { amount, label, at };
    if (await c.update(up)) pick(kind);
  };
  const pend = Object.entries(c.club.pending || {}).filter(([, p]) => !p.ignored);
  return (<>
    {pend.length > 0 && <div className="card">
      <div className="ch"><h2>Tiền vào chưa rõ của ai</h2><span className="hint">{pend.length} khoản</span></div>
      {pend.map(([id, p]) => <div key={id} className="cl-item" style={{ padding: "10px 0" }}>
        <div className="row"><b className="mono">{vnd(p.amount)}</b><span className="hint" style={{ overflowWrap: "anywhere" }}>{fmtDay(p.at)} · {p.content || "Không có nội dung"}</span></div>
        <div className="row" style={{ marginTop: 8 }}>
          <MemberSelect c={c} value="" label="Gán cho" onChange={mid => mid && confirm(`Gán ${vnd(p.amount)} cho ${c.nameOf(mid)}?`) && c.update({ [`fund/payments/${mid}/${id}`]: { amount: p.amount, at: p.at, source: "sepay" }, ["pending/" + id]: null })} />
          <button className="btn ghost sm" onClick={() => confirm("Khoản này không phải tiền quỹ?") && c.update({ [`pending/${id}/ignored`]: true })}>Bỏ qua</button>
        </div>
      </div>)}
    </div>}
    <div className="card">
      <div className="ch"><h2>Ghi khoản mới</h2></div>
      <div className="seg cl-seg3">{[["fee", "Thu đợt mới"], ["pay", "Đã đóng"], ["exp", "Chi"]].map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => pick(k)}>{l}</button>)}</div>
      <div className="cl-form">
        {kind === "pay" ? <MemberSelect c={c} value={who} onChange={setWho} label="Ai đóng" />
          : <input className="field" aria-label="Nội dung" value={txt} onChange={e => setTxt(e.target.value)} placeholder={kind === "fee" ? monthLabel : "Chi cho việc gì"} />}
        <MoneyField value={amount} onChange={setAmt} aria-label="Số tiền" />
        <button className="btn block" disabled={!ok} onClick={submit}>{kind === "fee" ? "Tạo đợt thu cho cả đội" : kind === "pay" ? "Ghi đã đóng" : "Ghi khoản chi"}</button>
        {kind === "fee" && c.config.feeAuto && <p className="hint" style={{ margin: 0 }}>{c.config.feeAmount ? `Quỹ tháng ${vnd(c.config.feeAmount)} mỗi người tự tạo vào ngày 1. Chỉ cần tạo tay khi thu thêm khoản khác.` : "Nhập mức quỹ mỗi tháng trong tab Tôi để web tự tạo đợt thu vào ngày 1."}</p>}
      </div>
    </div>
  </>);
}

// ─── SHOWMATCH ───────────────────────────────────────────────────────────────
function ShowView({ c }) {
  const [edit, setEdit] = useState(null);
  const list = Object.entries(c.club.showmatches || {}).map(([id, s]) => ({ id, ...s, a: window.CORE.toArr(s.a), b: window.CORE.toArr(s.b) }))
    .sort((x, y) => String(y.date).localeCompare(x.date) || (x.id < y.id ? 1 : -1));
  const blank = () => ({ id: newId(), date: isoD(new Date()), a: [], b: [], sa: "", sb: "", stake: c.config.showStake });
  const charges = (c.club.fund || {}).charges;
  const save = async s => { const { id, ...v } = s; if (await c.update(window.CORE.showmatchUpdates(id, v, charges, Date.now()))) setEdit(null); };
  const del = s => { if (confirm("Xoá Showmatch này và khoản kèo của người thua?")) c.update(window.CORE.showmatchUpdates(s.id, null, charges, Date.now())); };
  return (<>
    {c.isAdmin && (edit ? <ShowForm key={edit.id} c={c} init={edit} onSave={save} onCancel={() => setEdit(null)} />
      : <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setEdit(blank())}>Thêm Showmatch</button>)}
    <div className="card">
      <div className="ch"><h2>Showmatch</h2><span className="hint">Người thua đóng kèo vào quỹ</span></div>
      {!list.length && <div className="empty">Chưa có trận kèo nào</div>}
      {list.map(s => {
        const w = window.CORE.winner(s), side = (ids, t) => <span className={"cl-side" + (w === t ? " won" : "")}>{ids.map(c.nameOf).join(" & ")}</span>;
        return <div key={s.id} className="cl-item" style={{ padding: "12px 0" }}>
          <div className="cl-vs">{side(s.a, "1")}<b className="mono">{w ? `${s.sa} : ${s.sb}` : "vs"}</b>{side(s.b, "2")}</div>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 6 }}>
            <span className="hint">{fmtShort(s.date)} · Kèo {vnd(s.stake)}/người{w ? "" : " · chưa có kết quả"}</span>
            {c.isAdmin && <span className="row" style={{ gap: 0 }}>
              <button className="iconbtn" aria-label="Sửa Showmatch" onClick={() => { setEdit(s); window.scrollTo({ top: 0 }); }}><IcPen /></button>
              <button className="iconbtn" aria-label="Xoá Showmatch" onClick={() => del(s)}><IcTrash /></button></span>}
          </div>
        </div>;
      })}
    </div>
  </>);
}
function ShowForm({ c, init, onSave, onCancel }) {
  const [s, setS] = useState(init);
  const set = (k, v) => setS(x => ({ ...x, [k]: v }));
  const tog = (k, id) => set(k, s[k].includes(id) ? s[k].filter(x => x !== id) : [...s[k], id]);
  const tie = s.sa !== "" && s.sb !== "" && Number(s.sa) === Number(s.sb);
  const losers = window.CORE.showLosers(s);
  const side = (k, other, title) => <div>
    <div className="lbl">{title} · {s[k].length} người</div>
    <div className="chips cl-chips">{c.members.filter(m => !s[other].includes(m.id)).map(m =>
      <button key={m.id} className={"chip" + (s[k].includes(m.id) ? " on" : "")} aria-pressed={s[k].includes(m.id)} style={{ "--tc": "var(--brown)" }} onClick={() => tog(k, m.id)}><span className={"rk " + m.rank}>{m.rank}</span><span className="cn">{m.name}</span></button>)}</div>
  </div>;
  return (
    <div className="card">
      <div className="ch"><h2>Showmatch</h2><button className="iconbtn" aria-label="Đóng" onClick={onCancel}><IcX /></button></div>
      <div className="cl-form">
        {side("a", "b", "Bên 1")}{side("b", "a", "Bên 2")}
        <div className="cl-2">
          <label>Ngày<input type="date" className="field" value={s.date} onChange={e => set("date", e.target.value)} /></label>
          <label>Kèo mỗi người thua<MoneyField value={s.stake} onChange={v => set("stake", v)} /></label>
          <label>Điểm bên 1<input className="field" type="number" min="0" inputMode="numeric" value={s.sa} onChange={e => set("sa", e.target.value)} /></label>
          <label>Điểm bên 2<input className="field" type="number" min="0" inputMode="numeric" value={s.sb} onChange={e => set("sb", e.target.value)} /></label>
        </div>
        <p className="hint" style={{ margin: 0 }}>{tie ? "Tỉ số đang hoà nên chưa tính kèo." : losers.length ? `${losers.map(c.nameOf).join(", ")} mỗi người đóng ${vnd(s.stake)}.` : "Có thể lưu trước cặp đấu, nhập điểm sau."}</p>
        <button className="btn block" disabled={!s.a.length || !s.b.length || !s.date} onClick={() => onSave(s)}>Lưu Showmatch</button>
      </div>
    </div>
  );
}

// ─── ĐIỂM DANH ───────────────────────────────────────────────────────────────
const VOTES = { yes: "Tham gia", late: "Tham gia, đến muộn", no: "Không đi" };
// Bản xem thử giả định hôm nay là 3 ngày trước buổi chưa đánh đầu tiên
function clubToday(data) {
  if (CLUB_DEMO) {
    const i = data.rounds.findIndex(r => !hasScore(r)), d = i >= 0 && parseD(roundDates(data)[i].iso);
    if (d) { d.setDate(d.getDate() - 3); return isoD(d); }
  }
  return isoD(new Date());
}

// Điểm danh của riêng người đang xem
function MyAttendance({ c, data }) {
  const C = window.CORE, me = c.mine, att = c.club.attendance || {}, dates = roundDates(data), today = clubToday(data);
  const ni = dates.findIndex((d, i) => d.iso >= today && !isDone(data.rounds[i]));
  const vote = i => C.votesByMember(att["r" + (i + 1)], c.club.links)[me.id];
  const s = C.attendanceStats(att)[me.id];
  const fines = ((c.club.fund || {}).charges || {})[me.id] || {};
  const hist = data.rounds.map((_, i) => ({ i, k: ((att["r" + (i + 1)] || {}).marks || {})[me.id], fine: fines["fine_r" + (i + 1)] })).filter(x => x.k).reverse();
  const next = ni >= 0 ? att["r" + (ni + 1)] || {} : null, mine = ni >= 0 ? vote(ni) : null;
  const days = ni >= 0 ? C.daysBetween(today, dates[ni].iso) : 0;
  const games = ni < 0 ? [] : data.rounds[ni].matches.map(m => {
    const t = m.a.includes(me.name) ? "a" : m.b.includes(me.name) ? "b" : null;
    return t && { m, mates: m[t].filter(n => n !== me.name), opps: m[t === "a" ? "b" : "a"] };
  }).filter(Boolean).sort((x, y) => timeOf(x.m.label).localeCompare(timeOf(y.m.label)));
  return (<>
    <div className="card">
      {ni < 0 ? <div className="empty">Chưa có lịch buổi tới</div> : <>
        <div className="cl-due">
          <span>{days === 0 ? "Hôm nay" : days === 1 ? "Ngày mai" : `Buổi tới, còn ${days} ngày`}</span>
          <b className="cl-date">{fmtLong(dates[ni].iso)}</b>
          <span>Vòng {ni + 1}{games.length ? ` · trận đầu của bạn lúc ${timeOf(games[0].m.label) || "chưa xếp giờ"}` : ""}</span>
        </div>
        <div className="cl-row cl-item"><span className="n">Bạn đã báo<small>{mine ? "Muốn đổi thì chọn lại trong poll Telegram" : next.pollId ? "Trả lời poll trong nhóm Telegram của đội" : `Poll mở vào ${WD[c.config.pollDay].toLowerCase()} trong nhóm Telegram`}</small></span>
          <span className={"badge " + (mine === "no" ? "b-idle" : mine === "late" ? "b-live" : mine ? "b-ok" : next.pollId ? "cl-bad" : "b-idle")}>{mine ? VOTES[mine] : next.pollId ? "Chưa trả lời" : "Chưa mở"}</span></div>
      </>}
    </div>
    {games.length > 0 && mine !== "no" && <div className="card">
      <div className="ch"><h2>Trận của bạn</h2><span className="hint">{games.length} trận</span></div>
      {games.map(({ m, mates, opps }, i) => <div key={i} className="cl-row cl-item">
        <b className="mono cl-time">{timeOf(m.label) || "–"}</b>
        <span className="n">{mates.length ? "Cùng " + mates.join(", ") : "Chưa xếp đồng đội"}<small>{opps.length ? "Gặp " + opps.join(" & ") : "Chưa xếp đối thủ"}</small></span>
        {courtOf(m.label) && <span className={"court c" + courtOf(m.label)}>Sân {courtOf(m.label)}</span>}
      </div>)}
    </div>}
    <div className="card">
      <div className="ch"><h2>Chuyên cần của bạn</h2>{s && <b className="mono" style={{ fontSize: 20 }}>{pctTxt(s.rate)}</b>}</div>
      {!s ? <p className="hint" style={{ margin: 0 }}>Admin chưa chấm buổi nào.</p> : <div className="cl-4">
        {[["ok", "Đúng giờ"], ["late", "Đi muộn"], ["excused", "Báo vắng"], ["absent", "Vắng"]].map(([k, l]) => <div key={k}><b>{s[k]}</b><span>{l}</span></div>)}
      </div>}
      {hist.length > 0 && <div style={{ marginTop: 12 }}>{hist.map(({ i, k, fine }) => <div key={i} className="cl-row cl-item cl-top">
        <span className="n">Vòng {i + 1} · {fmtShort(dates[i].iso)}<small>{[vote(i) ? "Đã báo: " + VOTES[vote(i)] : (att["r" + (i + 1)] || {}).pollId ? "Không trả lời poll" : "", fine ? "phạt " + vnd(fine.amount) : ""].filter(Boolean).join(" · ")}</small></span><Mark k={k} /></div>)}</div>}
    </div>
  </>);
}

function AttendanceView({ c, data }) {
  const C = window.CORE, att = c.club.attendance || {};
  const dates = roundDates(data), today = clubToday(data);
  const [ri, setRi] = useState(() => {
    // Ưu tiên buổi mới nhất đã có poll mà chưa chấm, không có thì vòng gần nhất đã đánh
    const last = f => data.rounds.reduce((k, r, i) => f(r, att["r" + (i + 1)] || {}) ? i : k, -1);
    const p = last((r, a) => a.pollId && !a.marks);
    return p >= 0 ? p : Math.max(0, last(hasScore));
  });
  const key = "r" + (ri + 1), cur = att[key] || {};
  const votes = C.votesByMember(cur, c.club.links);
  const [draft, setDraft] = useState(null);
  useEffect(() => setDraft(null), [ri]);
  const marks = draft || cur.marks || null;
  const stats = useMemo(() => C.attendanceStats(att), [c.club.attendance]);
  const unknown = Object.keys(cur.votes || {}).filter(u => !(c.club.links || {})[u]).length;
  const save = async () => {
    const ok = await c.update({ [`attendance/${key}/marks`]: marks, [`attendance/${key}/date`]: dates[ri].iso, ...C.closeRoundUpdates(ri, c.config, marks, (c.club.fund || {}).charges, Date.now()) });
    if (ok) setDraft(null);
  };
  const cnt = o => c.members.filter(m => votes[m.id] === o).length;
  return (<>
    <div className="card">
      <div className="rhead">
        <button className="iconbtn" aria-label="Vòng trước" disabled={ri === 0} onClick={() => setRi(ri - 1)}><IcLeft /></button>
        <h3 style={{ textAlign: "center" }}>Vòng {ri + 1}<small className="cl-sub">{dates[ri] && fmtLong(dates[ri].iso)}</small></h3>
        <button className="iconbtn" aria-label="Vòng sau" disabled={ri >= data.rounds.length - 1} onClick={() => setRi(ri + 1)}><IcRight /></button>
      </div>
      <div className="cl-3" style={{ margin: "12px 0" }}>
        <div><b>{cnt("yes") + cnt("late")}</b><span>Tham gia</span></div><div><b>{cnt("no")}</b><span>Không đi</span></div>
        <div><b>{c.members.filter(m => !votes[m.id]).length}</b><span>Chưa trả lời</span></div>
      </div>
      {unknown > 0 && <p className="hint">{unknown} phiếu từ tài khoản Telegram chưa gán tên. Vào tab Tôi để duyệt.</p>}
      {c.members.map(m => <div key={m.id} className="cl-item cl-att">
        <span className="n">{m.name}<small>{VOTES[votes[m.id]] || "Chưa trả lời"}</small></span>
        {marks && <div className="seg">{[["ok", "Đúng"], ["late", "Muộn"], ["excused", "Báo vắng"], ["absent", "Vắng"]].map(([k, l]) =>
            <button key={k} className={marks[m.id] === k ? "on" : ""} aria-pressed={marks[m.id] === k} onClick={() => setDraft({ ...marks, [m.id]: k })}>{l}</button>)}</div>}
      </div>)}
      {!marks
        ? <button className="btn ghost block" style={{ marginTop: 12 }} disabled={dates[ri].iso > today} onClick={() => setDraft(C.suggestMarks(data, ri, cur, c.club.links))}>{dates[ri].iso > today ? "Chấm sau khi buổi đánh diễn ra" : "Chấm điểm danh buổi này"}</button>
        : draft && <div style={{ marginTop: 12 }}>
          <button className="btn block" onClick={save}>Lưu điểm danh</button>
          <p className="hint">Lưu xong web tự cộng phạt: muộn {vnd(c.config.lateFine)}, vắng không báo {vnd(c.config.absentFine)}.</p>
        </div>}
    </div>
    <div className="card">
      <div className="ch"><h2>Chuyên cần cả giải</h2><span className="hint">Muộn · Báo vắng · Vắng</span></div>
      {[...c.members].sort((a, b) => ((stats[b.id] || {}).rate || 0) - ((stats[a.id] || {}).rate || 0) || ((stats[a.id] || {}).late || 0) - ((stats[b.id] || {}).late || 0)).map(m => {
        const s = stats[m.id];
        return <div key={m.id} className="cl-item cl-row"><span className="n">{m.name}<small>{s ? `${s.ok + s.late}/${s.total} buổi` : "Chưa chấm buổi nào"}</small></span>
          {s && <span className="hint mono">{s.late} · {s.excused} · {s.absent}</span>}<b className="mono" style={{ width: 48, textAlign: "right" }}>{s ? pctTxt(s.rate) : "–"}</b></div>;
      })}
    </div>
  </>);
}
const Mark = ({ k }) => k ? <span className={"badge " + ({ ok: "b-ok", late: "b-live", excused: "b-idle", absent: "cl-bad" })[k]}>{window.CORE.MARKS[k]}</span> : null;

function ClubTab({ c, data }) {
  const [sub, setSub] = useState("fund");
  if (!c.isMember) return <LoginCard c={c} />;
  if (!c.clubReady) return <div className="card empty">Đang tải…</div>;
  return (<>
    <div className="seg cl-seg3" style={{ marginBottom: 12 }}>{[["fund", "Quỹ"], ["show", "Showmatch"], ["att", "Điểm danh"]].map(([k, l]) => <button key={k} className={sub === k ? "on" : ""} onClick={() => setSub(k)}>{l}</button>)}</div>
    {sub === "fund" ? <FundView c={c} /> : sub === "show" ? <ShowView c={c} /> : c.isAdmin ? <><AttendanceView c={c} data={data} />{c.mine && <><h2 className="cl-sec">Của bạn</h2><MyAttendance c={c} data={data} /></>}</>
      : c.mine ? <MyAttendance c={c} data={data} /> : <div className="card empty">Admin chưa gán tên của bạn trong đội.</div>}
  </>);
}

// ─── TÔI ─────────────────────────────────────────────────────────────────────
function MeTab({ c, an, openMember, go }) {
  if (!c.isMember) return <LoginCard c={c} />;
  if (!c.clubReady) return <div className="card empty">Đang tải…</div>;
  const m = c.mine, x = m && an.pl[m.name], s = m && window.CORE.attendanceStats(c.club.attendance)[m.id];
  const f = m && window.CORE.fundSummary(c.club.fund, c.members).rows.find(r => r.id === m.id);
  return (<>
    <div className="card">
      <div className="ch"><div><h2 style={{ fontSize: 20 }}>{m ? m.name : c.me.name}</h2><span className="hint">{c.isAdmin ? "Admin" : "Thành viên"}{m ? ` · Hạng ${m.rank}` : " · chưa gán tên trong đội"}</span></div>
        <button className="btn ghost sm" onClick={c.logout}>Đăng xuất</button></div>
      {m && <div className="cl-3">
        <div><b>{x ? pctTxt(x.pct) : "–"}</b><span>Tỉ lệ thắng</span></div>
        <div><b>{s ? pctTxt(s.rate) : "–"}</b><span>Chuyên cần</span></div>
        <div><b style={{ color: f.owe ? "var(--bad)" : "var(--good)" }}>{f.owe ? vnd(f.owe) : "Đủ"}</b><span>{f.owe ? "Quỹ còn thiếu" : "Quỹ"}</span></div>
      </div>}
      {f && f.owe > 0 && <button className="btn block" style={{ marginTop: 12 }} onClick={() => go("club")}>Nộp quỹ {vnd(f.owe)}</button>}
      {x && <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => openMember(m.name)}>Xem phân tích, đồng đội, đối thủ</button>}
    </div>
    {c.isAdmin && <>
      <Accounts c={c} />
      <ClubSettings key={JSON.stringify(c.club.config || {})} c={c} />
      <div className="card"><div className="ch"><h2>Quản lý giải</h2></div>
        <div className="cl-2"><button className="btn ghost" onClick={() => go("teams")}>Đội hình</button><button className="btn ghost" onClick={() => go("settings")}>Cài đặt giải</button></div></div>
    </>}
  </>);
}

function Accounts({ c }) {
  const links = c.club.links || {}, users = Object.entries(c.club.users || {}).map(([uid, u]) => ({ uid, ...u })).sort((a, b) => (a.role ? 1 : 0) - (b.role ? 1 : 0) || String(a.name).localeCompare(b.name, "vi"));
  const usedBy = mid => Object.keys(links).find(u => links[u] === mid);
  const assign = (u, mid) => {
    const old = mid && usedBy(mid);
    if (old && old !== u.uid) { alert(`${c.nameOf(mid)} đã gán cho tài khoản khác. Bỏ gán tài khoản đó trước.`); return; }
    if (mid && !confirm(`Duyệt "${u.name}" là ${c.nameOf(mid)}?`)) return;
    c.update(mid ? { ["links/" + u.uid]: mid, [`users/${u.uid}/role`]: u.role || "member", [`users/${u.uid}/want`]: null }
      : { ["links/" + u.uid]: null, ...(u.role === "member" ? { [`users/${u.uid}/role`]: null } : {}) });
  };
  const setAdmin = (u, on) => confirm(on ? `Cho ${u.name} quyền admin (sửa quỹ, tỉ số, cài đặt)?` : `Bỏ quyền admin của ${u.name}?`) && c.update({ [`users/${u.uid}/role`]: on ? "admin" : links[u.uid] ? "member" : null });
  return (
    <div className="card">
      <div className="ch"><h2>Tài khoản</h2><span className="hint">{users.filter(u => !u.role).length} chờ duyệt</span></div>
      {users.map(u => <div key={u.uid} className="cl-item" style={{ padding: "10px 0" }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="n">{u.name || u.uid}<small>{u.username ? "@" + u.username : "Telegram"}{!u.role ? " · chờ duyệt" : u.role === "admin" ? " · admin" : ""}{!u.role && u.want ? " · nhận là " + c.nameOf(u.want) : ""}</small></span>
          {!u.role && u.want ? <button className="btn sm" onClick={() => assign(u, u.want)}>Duyệt</button>
            : u.role && u.uid !== c.uid && <button className="btn ghost sm" onClick={() => setAdmin(u, u.role !== "admin")}>{u.role === "admin" ? "Bỏ admin" : "Cho làm admin"}</button>}
        </div>
        <select className="field" style={{ marginTop: 8 }} aria-label={"Tên trong đội của " + u.name} value={links[u.uid] || ""} onChange={e => assign(u, e.target.value)}>
          <option value="">Chưa gán tên trong đội</option>
          {c.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </div>)}
    </div>
  );
}

function ClubSettings({ c }) {
  const [v, setV] = useState(c.config);
  const set = (k, x) => setV(o => ({ ...o, [k]: x })), bank = (k, x) => setV(o => ({ ...o, bank: { ...o.bank, [k]: x } }));
  const dirty = JSON.stringify(v) !== JSON.stringify(c.config);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const money = (k, l) => <label>{l}<MoneyField value={v[k]} onChange={x => set(k, x)} /></label>;
  return (
    <div className="card">
      <div className="ch"><h2>Cài đặt quỹ và điểm danh</h2></div>
      <div className="cl-2">
        {money("feeAmount", "Quỹ mỗi tháng")}
        <label>Tự tạo đợt thu<select className="field" value={v.feeAuto ? "1" : ""} onChange={e => set("feeAuto", !!e.target.value)}><option value="1">Ngày 1</option><option value="">Tắt</option></select></label>
        <label>Nhắc nộp quỹ<select className="field" value={v.feeRemindDay} onChange={e => set("feeRemindDay", Number(e.target.value))}><option value={0}>Không nhắc</option>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>Ngày {i + 1}</option>)}</select></label>
        <label>Giờ nhắc quỹ<select className="field" value={v.feeRemindHour} onChange={e => set("feeRemindHour", Number(e.target.value))}>{hours.map(h => <option key={h} value={h}>{h}:00</option>)}</select></label>
        {money("showStake", "Kèo Showmatch")}{money("lateFine", "Phạt đi muộn")}{money("absentFine", "Phạt vắng không báo")}
        <label>Gửi poll điểm danh<select className="field" value={v.pollDay} onChange={e => set("pollDay", Number(e.target.value))}>{WD.map((d, i) => <option key={i} value={i}>{d}</option>)}</select></label>
        <label>Giờ gửi poll<select className="field" value={v.pollHour} onChange={e => set("pollHour", Number(e.target.value))}>{hours.map(h => <option key={h} value={h}>{h}:00</option>)}</select></label>
        <label>Giờ nhắc điểm danh<select className="field" value={v.remindHour} onChange={e => set("remindHour", Number(e.target.value))}>{hours.map(h => <option key={h} value={h}>{h}:00</option>)}</select></label>
        <label>Ngân hàng<select className="field" value={v.bank.code} onChange={e => bank("code", e.target.value)}><option value="">Chọn</option>{window.CORE.BANKS.map(n => <option key={n}>{n}</option>)}</select></label>
        <label>Số tài khoản<input className="field" value={v.bank.acc} inputMode="numeric" onChange={e => bank("acc", e.target.value.replace(/\s/g, ""))} /></label>
        <label>Chủ tài khoản<input className="field" value={v.bank.holder} onChange={e => bank("holder", e.target.value)} /></label>
        <label style={{ gridColumn: "1 / -1" }}>Ghi chú sau mã nộp quỹ<input className="field" value={v.memoNote} maxLength={40} onChange={e => set("memoNote", e.target.value)} /></label>
      </div>
      <p className="hint" style={{ margin: "8px 0 0" }}>Nội dung sẽ là <b>{window.CORE.payMemo(c.mid || "mau", v.memoNote, undefined, c.mine ? c.mine.name : "Ten")}</b>. Gõ {"{ten}"} để thay bằng tên người nộp, {"{thang}"} hoặc {"{nam}"} theo ngày nộp. Phần mã QUY giữ cố định để nhận ra người nộp.</p>
      <button className="btn block" style={{ marginTop: 14 }} disabled={!dirty} onClick={() => c.update({ config: v })}>Lưu cài đặt</button>
    </div>
  );
}
