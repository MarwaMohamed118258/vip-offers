// لوحة الأدمن: الطلبات + برنامج المكافآت + الإحصائيات + مراجعة التقييمات
import { db } from "./firebase.js";
import {
  collection, getDocs, doc, getDoc, setDoc, writeBatch, query, orderBy, limit,
  serverTimestamp, increment, arrayUnion, arrayRemove, updateDoc, deleteField, FieldPath
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  esc, money, num, normTitle, toMillis, monthKey, countMonth, orderProducts, YEAR_LEVELS, yearKey, yearLevelInfo, topOffers,
  ORDER_STATUSES, SHIPPED, DELIVERED, PROGRAM_START_YEAR, SUGGESTION_TYPES, SUGGESTION_STATUSES
} from "./utils.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let ctx = null;            // { getOffers, getProducts }
let orders = [];
let ordersLoaded = false;
let statusFilter = "الكل";
let lvYear = "";           // السنة اللي معروضة في تبويب المستويات
let paidBy = new Map();     // customerId → loyalty.paid

function errText(e) {
  if (e?.code === "permission-denied") return "مفيش صلاحية. لازم تكوني داخلة بحساب الأدمن.";
  return "حصلت مشكلة، جرّبي تاني";
}
const fmtDate = (ms) => ms ? new Date(ms).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const statusClass = (s) => ({ "جديد": "st-new", "تم التواصل": "st-contacted", [SHIPPED]: "st-shipped", [DELIVERED]: "st-done", "ملغي": "st-cancel" }[s] || "");
const validCid = (cid) => /^[A-Za-z0-9]{24,64}$/.test(String(cid || ""));
// رقم موبايل مصري → صيغة واتساب الدولية
function waNumber(phone) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "20" + d.slice(1);
  return d;
}

// =====================================================================
// الطلبات
// =====================================================================
async function loadOrders() {
  const box = $("#orders-list");
  try {
    const snap = await getDocs(query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(1000)));
    orders = snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: toMillis(d.data().createdAt) }));
    ordersLoaded = true;
  } catch (e) {
    console.error(e);
    box.innerHTML = `<p class="error">${esc(errText(e))}</p>`;
    return false;
  }
  renderOrders();
  maybeRefreshBestsellers();
  syncCustomerReceipts();
  return true;
}

function renderOrders() {
  const q = normTitle($("#orders-search").value);
  const counts = Object.fromEntries(["الكل", ...ORDER_STATUSES].map((s) => [s, s === "الكل" ? orders.length : orders.filter((o) => o.status === s).length]));
  $("#orders-filters").innerHTML = ["الكل", ...ORDER_STATUSES].map((s) =>
    `<button type="button" class="chip${s === statusFilter ? " active" : ""}" data-ofilter="${esc(s)}">${esc(s)} <span class="meta">${counts[s]}</span></button>`).join("");
  const list = orders.filter((o) =>
    (statusFilter === "الكل" || o.status === statusFilter) &&
    (!q || normTitle(`${o.name} ${o.area} ${o.phone}`).includes(q)));
  $("#orders-list").innerHTML = list.length ? list.map(orderCard).join("") :
    `<p class="state-msg">${orders.length ? "مفيش طلبات بالفلتر ده" : "مفيش طلبات لسه. أول ما عميل يبعت طلب هيظهر هنا."}</p>`;
}

function orderCard(o) {
  const items = (o.items || []).map((it) =>
    `<li>${esc(it.name)} <span class="meta">× ${num(it.qty)} = ${money(num(it.qty) * num(it.unitPrice))}</span></li>`).join("");
  const wa = waNumber(o.phone);
  return `
  <div class="order-card ${statusClass(o.status)}">
    <div class="order-head">
      <div class="grow">
        <b>${esc(o.name)}</b>
        <div class="meta">📍 ${esc(o.area)} · 🕒 ${esc(fmtDate(o.createdAt))} · 🆔 ${esc(String(o.customerId || "").slice(0, 8))}</div>
      </div>
      <span class="status-pill">${esc(o.status)}</span>
    </div>
    ${o.status === DELIVERED && o.receivedBy === "customer" ? `<div class="meta" style="color:var(--green);font-weight:800">✅ العميل أكّد الاستلام من التطبيق</div>` : ""}
    <ul class="order-items">${items}</ul>
    <div class="order-foot">
      <b class="price-new" style="font-size:18px">${money(o.total)}</b>
      <span class="row-gap">
        <a class="btn btn-sm btn-ghost" href="tel:${esc(String(o.phone || "").replace(/[^+0-9]/g, ""))}" dir="ltr">📞 ${esc(o.phone)}</a>
        ${wa.length >= 10 ? `<a class="btn btn-sm btn-green" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">واتساب</a>` : ""}
      </span>
    </div>
    <div class="status-btns">${ORDER_STATUSES.map((s) =>
      `<button type="button" class="btn btn-sm ${s === o.status ? "btn-purple" : "btn-ghost"}" data-status="${esc(s)}" data-order="${esc(o.id)}"${s === o.status ? " disabled" : ""}>${esc(s)}</button>`).join("")}
    </div>
  </div>`;
}

// تغيير الحالة: لو بقى «اتسلّم» بنزوّد مجموع الشهر في loyalty ونفتح التقييم للمنتجات،
// ولو اترجع من «اتسلّم» بنعكس ده. كله في batch واحد.
// وكل تغيير حالة بيتنسخ في loyalty/{customerId}.orders.{orderId} = { s, t, at } عشان العميل يشوف حالة طلبه.
async function setStatus(order, status) {
  // نقرا الحالة من السيرفر الأول: يمكن العميل أكّد الاستلام من التطبيق والصفحة لسه قديمة
  const fresh = await getDoc(doc(db, "orders", order.id));
  if (fresh.exists()) Object.assign(order, fresh.data(), { createdAt: toMillis(fresh.data().createdAt) });
  if (order.status === status) { renderOrders(); return; }
  const was = order.status === DELIVERED, will = status === DELIVERED;
  const batch = writeBatch(db);
  const month = order.countedMonth || countMonth(order.createdAt || Date.now());
  const total = num(order.total);
  const patch = { status, statusAt: serverTimestamp() };
  if (!was && will) { patch.countedMonth = month; patch.receivedBy = "admin"; patch.rateSynced = true; }
  if (was && !will) { patch.receivedBy = deleteField(); patch.rateSynced = deleteField(); }
  batch.update(doc(db, "orders", order.id), patch);

  const cid = String(order.customerId || "");
  if (validCid(cid)) {
    const change = { orders: { [order.id]: { s: status, t: total, at: num(order.createdAt) } }, updatedAt: serverTimestamp() };
    if (was !== will) {
      const entries = orderProducts(order).map((p) => ({ orderId: order.id, key: p.key, name: p.name, productId: p.productId }));
      change.months = { [month]: increment(will ? total : -total) };
      if (entries.length) change.toRate = will ? arrayUnion(...entries) : arrayRemove(...entries);
      for (const e of entries) {
        const ref = doc(db, "rateable", `${order.id}_${e.key}`);
        if (will) batch.set(ref, { orderId: order.id, productKey: e.key, createdAt: serverTimestamp() });
        else batch.delete(ref);
      }
    }
    batch.set(doc(db, "loyalty", cid), change, { merge: true });
  }
  await batch.commit();
  order.status = status;
  if (patch.countedMonth) order.countedMonth = patch.countedMonth;
  if (will && !was) { order.receivedBy = "admin"; order.rateSynced = true; }
  if (was && !will) { delete order.receivedBy; delete order.rateSynced; }
  renderOrders();
  if (was !== will) await refreshBestsellers();
}

// الطلبات اللي العميل أكّد استلامها من التطبيق: اتحسبت في المستويات ساعتها،
// والأدمن بتفتح التقييم لمنتجاتها هنا (العميل مالوش صلاحية يكتب rateable).
async function syncCustomerReceipts() {
  const todo = orders.filter((o) => o.status === DELIVERED && o.receivedBy === "customer" && !o.rateSynced && validCid(o.customerId));
  for (const o of todo) {
    try {
      const batch = writeBatch(db);
      const entries = orderProducts(o).map((p) => ({ orderId: o.id, key: p.key, name: p.name, productId: p.productId }));
      for (const e of entries) batch.set(doc(db, "rateable", `${o.id}_${e.key}`), { orderId: o.id, productKey: e.key, createdAt: serverTimestamp() });
      if (entries.length) batch.set(doc(db, "loyalty", o.customerId), { toRate: arrayUnion(...entries) }, { merge: true });
      batch.update(doc(db, "orders", o.id), { rateSynced: true });
      await batch.commit();
      o.rateSynced = true;
    } catch (e) { console.warn("sync receipt", o.id, e); }
  }
  if (todo.length) await refreshBestsellers().catch(() => {});
}

// «الأكثر طلباً»: أكتر 5 عروض في الطلبات اللي اتسلّمت آخر 30 يوم → settings/bestsellers (العملاء بيقروه)
async function refreshBestsellers() {
  const ids = topOffers(orders);
  await setDoc(doc(db, "settings", "bestsellers"), { offerIds: ids, updatedAt: serverTimestamp() });
}
// بنحدّثها كمان كل ما الأدمن تفتح الطلبات لو آخر تحديث من أكتر من 12 ساعة (عشان نافذة الـ 30 يوم بتتحرّك)
async function maybeRefreshBestsellers() {
  try {
    const snap = await getDoc(doc(db, "settings", "bestsellers"));
    const last = snap.exists() ? toMillis(snap.data().updatedAt) : 0;
    if (Date.now() - last > 12 * 3600000) await refreshBestsellers();
  } catch (e) { console.warn("bestsellers", e); }
}

// =====================================================================
// برنامج المستويات السنوي (ثابت: YEAR_LEVELS في utils.js)
// مجموع السنة = الطلبات اللي «اتسلّمت» واتحسبت في السنة دي، والمكافآت تراكمية.
// الصرف بيتسجّل في loyalty/{customerId}.paid.{year}.{level} (العميل بيشوفه «اتصرفت»)
// =====================================================================
const orderYear = (o) => (o.countedMonth || countMonth(o.createdAt)).slice(0, 4);

function renderLevelsTable() {
  let cum = 0;
  $("#levels-table").innerHTML = `<table class="lv-table">
    <tr><th>المستوى</th><th>المجموع السنوي</th><th>المكافأة</th><th>إجمالي المكافآت لحد المستوى</th></tr>
    ${YEAR_LEVELS.map((l) => { cum += l.reward; return `<tr><td>${l.icon} ${l.n}. ${esc(l.ar)} <span class="meta">${esc(l.en)}</span></td><td>${money(l.target)}</td><td><b>${money(l.reward)}</b></td><td class="meta">${money(cum)}</td></tr>`; }).join("")}
  </table>`;
}

async function loadPaid() {
  try {
    const snap = await getDocs(collection(db, "loyalty"));
    paidBy = new Map(snap.docs.map((d) => [d.id, d.data().paid || {}]));
  } catch (e) { console.error(e); }
}

async function loadYearTab() {
  renderLevelsTable();
  const box = $("#year-customers");
  box.innerHTML = `<p class="state-msg">جاري التحميل…</p>`;
  if (!ordersLoaded && !(await loadOrders())) { box.innerHTML = `<p class="error">مقدرناش نحمّل الطلبات</p>`; return; }
  await loadPaid();
  renderYearCustomers();
}

function yearCustomers(year) {
  const by = new Map();
  for (const o of orders) {
    if (o.status !== DELIVERED || orderYear(o) !== year || year < PROGRAM_START_YEAR) continue;
    const k = o.customerId || o.phone;
    const e = by.get(k) || { cid: o.customerId || "", name: o.name, area: o.area, phone: o.phone, total: 0, count: 0 };
    e.total += num(o.total); e.count++; by.set(k, e);
  }
  return [...by.values()].map((r) => {
    const info = yearLevelInfo(r.total);
    const paid = (paidBy.get(r.cid) || {})[year] || {};
    const paidSum = YEAR_LEVELS.filter((l) => paid[l.n]).reduce((s, l) => s + l.reward, 0);
    const due = info.reached.filter((l) => !paid[l.n]).reduce((s, l) => s + l.reward, 0);
    return { ...r, info, paid, paidSum, due };
  });
}

function renderYearCustomers() {
  const box = $("#year-customers");
  const cur = yearKey() < PROGRAM_START_YEAR ? PROGRAM_START_YEAR : yearKey();
  // البرنامج بدأ 15 ديسمبر 2026 وأول فترة بتتحسب على 2027: السنين اللي قبل كده مش بتتعرض
  const years = [...new Set([cur, ...orders.filter((o) => o.status === DELIVERED).map(orderYear)])]
    .filter((y) => y >= PROGRAM_START_YEAR).sort().reverse();
  if (!lvYear) lvYear = cur;
  $("#lv-year").innerHTML = years.map((y) => `<option value="${esc(y)}"${y === lvYear ? " selected" : ""}>${esc(y)}</option>`).join("");
  const q = normTitle($("#lv-search").value);
  const all = yearCustomers(lvYear);
  const rows = all
    .filter((r) => !q || normTitle(`${r.name} ${r.area} ${r.phone}`).includes(q))
    .filter((r) => !$("#lv-due-only").checked || r.due > 0)
    .sort((a, b) => b.due - a.due || b.total - a.total);
  const totDue = all.reduce((s, r) => s + r.due, 0), totPaid = all.reduce((s, r) => s + r.paidSum, 0);
  $("#lv-summary").innerHTML = `
    <div class="stat-tile"><span>عملاء ليهم طلبات مؤكدة</span><b>${all.length}</b></div>
    <div class="stat-tile"><span>وصلوا لمستوى أو أكتر</span><b>${all.filter((r) => r.info.current).length}</b></div>
    <div class="stat-tile"><span>مكافآت لسه متصرفتش</span><b>${money(totDue)}</b></div>
    <div class="stat-tile"><span>مكافآت اتصرفت</span><b>${money(totPaid)}</b></div>`;
  box.innerHTML = rows.length ? rows.map((r) => {
    const { info } = r;
    const lost = YEAR_LEVELS.filter((l) => r.paid[l.n] && r.total < l.target);
    const canPay = validCid(r.cid);
    return `<div class="lv-admin-row">
      <div class="lv-admin-head">
        <div class="info"><b>${esc(r.name)}</b><div class="meta">${esc(r.area)} · <span dir="ltr">${esc(r.phone)}</span> · ${r.count} طلب</div></div>
        <span class="status-pill">${info.current ? `${info.current.icon} ${esc(info.current.ar)} (${info.reached.length}/10)` : "لسه موصلش"}</span>
      </div>
      <div class="meta">المجموع السنوي المؤكد: <b>${money(r.total)}</b>${info.next ? ` · فاضل ${money(info.remaining)} لـ «${esc(info.next.ar)}»` : ""}</div>
      <div>المكافآت المستحقة: <b>${money(info.earned)}</b> · اتصرف: <b style="color:var(--green)">${money(r.paidSum)}</b> · <b style="color:var(--red)">الباقي: ${money(r.due)}</b></div>
      ${info.reached.length ? `<div class="lv-pay">${info.reached.map((l) => r.paid[l.n]
        ? `<button type="button" class="btn btn-sm btn-green" data-unpay="${l.n}" data-cid="${esc(r.cid)}" title="اضغطي للتراجع">✅ ${l.icon} ${esc(l.ar)} اتصرف (${money(l.reward)})</button>`
        : `<button type="button" class="btn btn-sm btn-purple" data-pay="${l.n}" data-cid="${esc(r.cid)}"${canPay ? "" : " disabled"}>${l.icon} صرف «${esc(l.ar)}» ${money(l.reward)}</button>`).join("")}</div>` : ""}
      ${lost.length ? `<p class="error" style="margin:0">⚠️ اتصرف «${lost.map((l) => esc(l.ar)).join("، ")}» بس المجموع نزل تحت الهدف (طلب اترجع من «اتسلّم»).</p>` : ""}
      ${canPay ? "" : `<p class="meta" style="margin:0">الطلبات دي من غير كود عميل، مينفعش نسجّل الصرف.</p>`}
    </div>`;
  }).join("") : `<p class="meta">مفيش طلبات اتسلّمت في ${esc(lvYear)}${q || $("#lv-due-only").checked ? " بالفلتر ده" : ""}.</p>`;
}

async function setPaid(cid, n, paid) {
  const ref = doc(db, "loyalty", cid);
  if (paid) await setDoc(ref, { paid: { [lvYear]: { [String(n)]: serverTimestamp() } }, updatedAt: serverTimestamp() }, { merge: true });
  else await updateDoc(ref, new FieldPath("paid", lvYear, String(n)), deleteField(), "updatedAt", serverTimestamp());
  const p = paidBy.get(cid) || {};
  const y = { ...(p[lvYear] || {}) };
  if (paid) y[n] = Date.now(); else delete y[n];
  paidBy.set(cid, { ...p, [lvYear]: y });
  renderYearCustomers();
}

// =====================================================================
// الإحصائيات
// =====================================================================
async function loadStats() {
  const box = $("#stats-body");
  box.innerHTML = `<p class="state-msg">جاري التحميل…</p>`;
  if (!ordersLoaded && !(await loadOrders())) { box.innerHTML = `<p class="error">مقدرناش نحمّل الطلبات</p>`; return; }
  let views = [];
  try {
    const snap = await getDocs(collection(db, "views"));
    views = snap.docs.map((d) => ({ id: d.id, count: num(d.data().count) }));
  } catch (e) { console.error(e); }

  const offers = ctx.getOffers();
  const offerName = (id) => offers.find((o) => o.id === id)?.name || "(عرض اتمسح)";
  const active = orders.filter((o) => o.status !== "ملغي");
  const delivered = orders.filter((o) => o.status === DELIVERED);
  const cur = monthKey();

  // الأرقام السريعة
  const customers = new Set(orders.map((o) => o.customerId || o.phone)).size;
  const monthOrders = active.filter((o) => monthKey(o.createdAt) === cur);
  const monthSales = delivered.filter((o) => monthKey(o.createdAt) === cur).reduce((s, o) => s + num(o.total), 0);

  // الأكثر مشاهدة
  const topViewed = views.filter((v) => v.count > 0).sort((a, b) => b.count - a.count).slice(0, 10);
  // الأكثر طلباً (كل الطلبات غير الملغية، بالكمية)
  const qty = new Map();
  for (const o of active) for (const it of o.items || []) {
    const k = it.offerId || it.name;
    const e = qty.get(k) || { name: offerName(it.offerId) !== "(عرض اتمسح)" ? offerName(it.offerId) : it.name, qty: 0, total: 0 };
    e.qty += Math.max(1, num(it.qty)); e.total += num(it.qty) * num(it.unitPrice); qty.set(k, e);
  }
  const topOrdered = [...qty.values()].sort((a, b) => b.qty - a.qty).slice(0, 10);
  // الطلبات في الشهور (آخر 12 شهر)
  const months = new Map();
  for (const o of active) {
    const k = monthKey(o.createdAt);
    const e = months.get(k) || { count: 0, delivered: 0 };
    e.count++; if (o.status === DELIVERED) e.delivered += num(o.total);
    months.set(k, e);
  }
  const monthRows = [...months.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 12);
  const maxCount = Math.max(1, ...monthRows.map(([, e]) => e.count));
  // أفضل العملاء (بالمشتريات اللي اتسلّمت)
  const cust = new Map();
  for (const o of delivered) {
    const k = o.customerId || o.phone;
    const e = cust.get(k) || { name: o.name, area: o.area, total: 0, count: 0 };
    e.total += num(o.total); e.count++; cust.set(k, e);
  }
  const topCustomers = [...cust.values()].sort((a, b) => b.total - a.total).slice(0, 10);

  const list = (rows, render, empty) => rows.length ? `<ol class="stat-list">${rows.map(render).join("")}</ol>` : `<p class="meta">${empty}</p>`;
  const monthName = (k) => { const [y, m] = k.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("ar-EG", { month: "long", year: "numeric" }); };

  box.innerHTML = `
    <div class="stat-tiles">
      <div class="stat-tile"><span>عدد العملاء</span><b>${customers}</b></div>
      <div class="stat-tile"><span>طلبات الشهر ده</span><b>${monthOrders.length}</b></div>
      <div class="stat-tile"><span>مبيعات الشهر ده (اتسلّمت)</span><b>${money(monthSales)}</b></div>
      <div class="stat-tile"><span>كل الطلبات</span><b>${orders.length}</b></div>
    </div>
    <div class="panel"><h2 class="section-title">👀 الأكثر مشاهدة</h2>
      ${list(topViewed, (v) => `<li><span>${esc(offerName(v.id))}</span><b>${v.count} مشاهدة</b></li>`, "لسه مفيش مشاهدات متسجّلة.")}</div>
    <div class="panel"><h2 class="section-title">🛒 الأكثر طلباً</h2>
      ${list(topOrdered, (r) => `<li><span>${esc(r.name)}</span><b>${r.qty} كورس · ${money(r.total)}</b></li>`, "لسه مفيش طلبات.")}</div>
    <div class="panel"><h2 class="section-title">📅 الطلبات في الشهور</h2>
      ${monthRows.length ? `<div class="bars">${monthRows.map(([k, e]) => `
        <div class="bar-row"><span class="bar-label">${esc(monthName(k))}</span>
          <span class="bar"><span style="width:${Math.round((e.count / maxCount) * 100)}%"></span></span>
          <span class="bar-val">${e.count} طلب · ${money(e.delivered)}</span></div>`).join("")}</div>
        <p class="meta" style="margin:8px 0 0">العدد = كل الطلبات غير الملغية، والمبلغ = اللي اتسلّم بس.</p>` : `<p class="meta">لسه مفيش طلبات.</p>`}</div>
    <div class="panel"><h2 class="section-title">⭐ أفضل العملاء</h2>
      ${list(topCustomers, (c) => `<li><span>${esc(c.name)} <small class="meta">${esc(c.area)}</small></span><b>${money(c.total)} · ${c.count} طلب</b></li>`, "لسه مفيش طلبات اتسلّمت.")}</div>`;
}

// =====================================================================
// مراجعة التقييمات (إخفاء التعليق)
// =====================================================================
async function loadRatingsAdmin() {
  const box = $("#ratings-admin");
  try {
    const snap = await getDocs(query(collection(db, "ratings"), orderBy("createdAt", "desc"), limit(200)));
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    box.innerHTML = rows.length ? rows.map((r) => `
      <div class="admin-item${r.commentHidden ? " muted" : ""}">
        <div class="info">
          <b>${esc(r.productName || r.productKey)} <span class="stars">${"★".repeat(num(r.stars))}<span class="off">${"★".repeat(5 - num(r.stars))}</span></span></b>
          <small>${r.comment ? esc(r.comment) : "— من غير تعليق —"}${r.commentHidden ? " · (التعليق مخفي)" : ""}</small>
        </div>
        ${r.comment ? `<button class="btn btn-sm ${r.commentHidden ? "btn-ghost" : "btn-red"}" data-hide-rating="${esc(r.id)}" data-hidden="${r.commentHidden ? 1 : 0}">${r.commentHidden ? "اظهري التعليق" : "خبّي التعليق"}</button>` : ""}
      </div>`).join("") : `<p class="meta">لسه مفيش تقييمات. التقييم بيتفتح للعميل بس بعد ما الطلب يبقى «اتسلّم».</p>`;
  } catch (e) {
    box.innerHTML = `<p class="error">${esc(errText(e))}</p>`;
  }
}

// =====================================================================
// الاقتراحات
// =====================================================================
let suggestions = [];
let sgType = "الكل", sgStatus = "الكل";
const sgStatusClass = (s) => ({ "جديد": "st-new", "اتبعت للأونر": "st-contacted", "اتنفّذ": "st-done", "مؤجل": "st-cancel" }[s] || "");
const sgCopyText = (s) => `💡 ${s.type}${s.company ? " – " + s.company : ""}\n${s.text}`;

async function loadSuggestions() {
  const box = $("#sg-list");
  try {
    const snap = await getDocs(query(collection(db, "suggestions"), orderBy("createdAt", "desc"), limit(1000)));
    suggestions = snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: toMillis(d.data().createdAt) }));
  } catch (e) {
    console.error(e);
    box.innerHTML = `<p class="error">${esc(errText(e))}</p>`;
    return;
  }
  renderSuggestions();
}

function chipRow(values, current, attr, count) {
  return ["الكل", ...values].map((v) =>
    `<button type="button" class="chip${v === current ? " active" : ""}" ${attr}="${esc(v)}">${esc(v)} <span class="meta">${count(v)}</span></button>`).join("");
}

function renderSuggestions() {
  const byType = (s) => sgType === "الكل" || s.type === sgType;
  const byStatus = (s) => sgStatus === "الكل" || s.status === sgStatus;
  $("#sg-type-filters").innerHTML = chipRow(SUGGESTION_TYPES, sgType, "data-sgtype",
    (v) => suggestions.filter((s) => byStatus(s) && (v === "الكل" || s.type === v)).length);
  $("#sg-status-filters").innerHTML = chipRow(SUGGESTION_STATUSES, sgStatus, "data-sgstatus",
    (v) => suggestions.filter((s) => byType(s) && (v === "الكل" || s.status === v)).length);
  const list = suggestions.filter((s) => byType(s) && byStatus(s));
  $("#sg-list").innerHTML = list.length ? list.map(suggestionCard).join("") :
    `<p class="state-msg">${suggestions.length ? "مفيش اقتراحات بالفلتر ده" : "مفيش اقتراحات لسه. أول ما عميل يبعت اقتراح هيظهر هنا."}</p>`;
}

function suggestionCard(s) {
  const wa = waNumber(s.phone);
  const who = [s.name && `🏪 ${esc(s.name)}`, s.area && `📍 ${esc(s.area)}`, `🕒 ${esc(fmtDate(s.createdAt))}`,
    s.customerId && `🆔 ${esc(String(s.customerId).slice(0, 8))}`].filter(Boolean).join(" · ");
  return `
  <div class="order-card sg-card ${sgStatusClass(s.status)}">
    <div class="order-head">
      <div class="grow">
        <b>${esc(s.type)}</b>${s.company ? ` <span class="meta">– ${esc(s.company)}</span>` : ""}
        <div class="meta">${who}</div>
      </div>
      <span class="status-pill">${esc(s.status)}</span>
    </div>
    <p class="sg-text" dir="auto">${esc(s.text)}</p>
    <div class="order-foot">
      <button type="button" class="btn btn-sm btn-purple" data-sg-copy="${esc(s.id)}">📋 انسخي الاقتراح</button>
      <span class="row-gap">
        ${s.phone ? `<a class="btn btn-sm btn-ghost" href="tel:${esc(String(s.phone).replace(/[^+0-9]/g, ""))}" dir="ltr">📞 ${esc(s.phone)}</a>` : ""}
        ${wa.length >= 10 ? `<a class="btn btn-sm btn-green" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">واتساب</a>` : ""}
      </span>
    </div>
    <div class="status-btns sg-st">${SUGGESTION_STATUSES.map((st) =>
      `<button type="button" class="btn btn-sm ${st === s.status ? "btn-purple" : "btn-ghost"}" data-sg-status="${esc(st)}" data-sg="${esc(s.id)}"${st === s.status ? " disabled" : ""}>${esc(st)}</button>`).join("")}
    </div>
  </div>`;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement("textarea");
  ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  return ok;
}

function initSuggestions() {
  $("#sg-refresh").addEventListener("click", loadSuggestions);
  $("#sg-type-filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sgtype]");
    if (b) { sgType = b.dataset.sgtype; renderSuggestions(); }
  });
  $("#sg-status-filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sgstatus]");
    if (b) { sgStatus = b.dataset.sgstatus; renderSuggestions(); }
  });
  $("#sg-list").addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-sg-copy]");
    if (copy) {
      const s = suggestions.find((x) => x.id === copy.dataset.sgCopy);
      if (!s) return;
      const ok = await copyText(sgCopyText(s));
      copy.textContent = ok ? "✅ اتنسخ" : "مقدرتش أنسخ";
      setTimeout(() => { copy.textContent = "📋 انسخي الاقتراح"; }, 2000);
      return;
    }
    const b = e.target.closest("[data-sg-status]");
    if (!b) return;
    const s = suggestions.find((x) => x.id === b.dataset.sg);
    if (!s) return;
    $$("[data-sg]", b.closest(".sg-card")).forEach((x) => { x.disabled = true; });
    try {
      await updateDoc(doc(db, "suggestions", s.id), { status: b.dataset.sgStatus, statusAt: serverTimestamp() });
      s.status = b.dataset.sgStatus;
    } catch (err) { console.error(err); alert(errText(err)); }
    renderSuggestions();
  });
}

// =====================================================================
// التشغيل
// =====================================================================
export function initAdminExtras(context) {
  ctx = context;
  initSuggestions();

  $("#orders-filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ofilter]");
    if (b) { statusFilter = b.dataset.ofilter; renderOrders(); }
  });
  $("#orders-search").addEventListener("input", renderOrders);
  $("#orders-refresh").addEventListener("click", loadOrders);
  $("#orders-list").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-status]");
    if (!b) return;
    const order = orders.find((o) => o.id === b.dataset.order);
    if (!order) return;
    const to = b.dataset.status;
    if (order.status === DELIVERED && to !== DELIVERED &&
        !confirm("الطلب ده متحسوب في مستويات العميل السنوية. لو غيّرتي حالته هيتشال من مجموع السنة. تكمّلي؟")) return;
    $$("[data-order]", b.closest(".order-card")).forEach((x) => { x.disabled = true; });
    try { await setStatus(order, to); }
    catch (err) { console.error(err); alert(errText(err)); renderOrders(); }
  });

  $("#lv-year").addEventListener("change", (e) => { lvYear = e.target.value; renderYearCustomers(); });
  $("#lv-search").addEventListener("input", renderYearCustomers);
  $("#lv-due-only").addEventListener("change", renderYearCustomers);
  $("#lv-refresh").addEventListener("click", async () => { await loadOrders(); await loadPaid(); renderYearCustomers(); });
  $("#year-customers").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pay],[data-unpay]");
    if (!b) return;
    const pay = "pay" in b.dataset;
    const l = YEAR_LEVELS.find((x) => x.n === Number(pay ? b.dataset.pay : b.dataset.unpay));
    const name = b.closest(".lv-admin-row").querySelector("b").textContent;
    if (!confirm(pay ? `تأكيد: اتصرفت مكافأة «${l.ar}» (${money(l.reward)}) لـ ${name}؟` : `تراجع: مكافأة «${l.ar}» لـ ${name} متصرفتش؟`)) return;
    b.disabled = true;
    try { await setPaid(b.dataset.cid, l.n, pay); }
    catch (err) { console.error(err); alert(errText(err)); b.disabled = false; }
  });
  $("#stats-refresh").addEventListener("click", loadStats);

  $("#ratings-admin").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-hide-rating]");
    if (!b) return;
    b.disabled = true;
    try { await updateDoc(doc(db, "ratings", b.dataset.hideRating), { commentHidden: b.dataset.hidden !== "1" }); }
    catch (err) { alert(errText(err)); }
    loadRatingsAdmin();
  });
}

// بتتنادي لما التبويب يتفتح (تحميل كسول)
export function onAdminTab(tab) {
  if (tab === "orders") loadOrders();
  if (tab === "rewards") loadYearTab();
  if (tab === "stats") loadStats();
  if (tab === "suggestions") loadSuggestions();
  if (tab === "products") loadRatingsAdmin();
}
