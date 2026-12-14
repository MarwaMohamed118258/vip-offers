// صفحة المشرفين (/moderate): مراجعات المنتجات المعلّقة → موافقة (تظهر للجمهور) أو رفض،
// والطلبات: المشرف بيغيّر حالة الطلب (جديد / تم التأكيد / اتشحن / اتسلّم / ملغي)
// الصلاحية الحقيقية في firestore.rules: المشرف = إيميل مأكّد موجود في moderators/{email}
import { db, auth } from "./firebase.js";
import {
  collection, doc, updateDoc, query, where, limit, orderBy, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { STORE_STATUSES, STORE_DELIVERED } from "./store-shared.js";
import { setOrderStatus } from "./store-orders.js";
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification,
  sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { esc, toMillis, num } from "./core.js";

const $ = (s) => document.querySelector(s);
const LANG_KEY = "store_lang";

const STR = {
  en: {
    title: "Store moderation", signInFirst: "Sign in first", logout: "Sign out",
    email: "Email", password: "Password", signIn: "Sign in",
    firstTime: "First time? Create a password", forgot: "Forgot password",
    google: "Sign in with Google", or: "or with email",
    googleDomain: "Google sign-in isn't allowed on this site yet (authorized domains)",
    googleOff: "Google sign-in isn't turned on yet. Use email for now.",
    verifyTitle: "Confirm your email",
    verifyText: "We sent a link to your email. Open it, then come back and tap “I confirmed”.",
    verifiedBtn: "I confirmed", resend: "Send the link again",
    deniedTitle: "No access", deniedText: "This email is not a moderator. Ask the store owner to add it.",
    pending: "Pending reviews", none: "No pending reviews 🎉", loading: "Loading…",
    approve: "✓ Approve", reject: "✕ Reject", noComment: "(no comment)", anon: "Customer",
    approved: "Approved, it's now public ✅", rejected: "Rejected", failed: "That didn't work, try again",
    needEmail: "Enter your email", needBoth: "Enter your email and a password (6+ characters)",
    wrongLogin: "Wrong email or password", exists: "This email already has a password: sign in, or use “Forgot password”",
    weak: "The password must be at least 6 characters", tooMany: "Too many tries, wait a little and try again",
    resetSent: "If this email has an account, a reset link was sent to it",
    linkSent: "Link sent ✅", notYet: "Not confirmed yet. Open the link in your email first.",
    created: "Account created. Check your email to confirm it.",
    of5: "{n} of 5", kindOffer: "Offer", kindProduct: "Product",
    tabReviews: "Reviews", tabOrders: "Orders", all: "All", open: "Not delivered yet", noOrders: "No orders here",
    shipping: "Shipping", free: "Free", byCustomer: "✅ The customer confirmed receipt",
    statusSaved: "Status updated ✅", order: "Order #{code}"
  },
  ar: {
    title: "لوحة المشرفين", signInFirst: "سجّل دخول الأول", logout: "خروج",
    email: "الإيميل", password: "الباسورد", signIn: "دخول",
    firstTime: "أول مرة؟ اعمل باسورد", forgot: "نسيت الباسورد",
    google: "الدخول بحساب جوجل", or: "أو بالإيميل",
    googleDomain: "الدخول بجوجل لسه مش مسموح على الموقع ده (authorized domains)",
    googleOff: "الدخول بجوجل لسه مش متفعّل. ادخل بالإيميل دلوقتي.",
    verifyTitle: "أكّد إيميلك",
    verifyText: "بعتنالك لينك على الإيميل. افتحه، وبعدين ارجع هنا واضغط «أكّدت».",
    verifiedBtn: "أكّدت", resend: "ابعت اللينك تاني",
    deniedTitle: "مفيش صلاحية", deniedText: "الإيميل ده مش مشرف. اطلب من صاحبة المتجر تضيفه.",
    pending: "تقييمات مستنية المراجعة", none: "مفيش تقييمات مستنية 🎉", loading: "جاري التحميل…",
    approve: "✓ موافقة", reject: "✕ رفض", noComment: "(من غير تعليق)", anon: "عميل",
    approved: "اتوافق عليه وبقى ظاهر ✅", rejected: "اترفض", failed: "مانفعش، جرّب تاني",
    needEmail: "اكتب إيميلك", needBoth: "اكتب الإيميل وباسورد (6 حروف أو أكتر)",
    wrongLogin: "الإيميل أو الباسورد غلط", exists: "الإيميل ده ليه باسورد: سجّل دخول، أو استخدم «نسيت الباسورد»",
    weak: "الباسورد لازم يكون 6 حروف أو أكتر", tooMany: "محاولات كتير، استنى شوية وجرّب تاني",
    resetSent: "لو الإيميل ده ليه حساب، اتبعتله لينك تغيير الباسورد",
    linkSent: "اللينك اتبعت ✅", notYet: "لسه متأكدش. افتح اللينك اللي في الإيميل الأول.",
    created: "الحساب اتعمل. شوف إيميلك عشان تأكّده.",
    of5: "{n} من 5", kindOffer: "عرض", kindProduct: "منتج",
    tabReviews: "التقييمات", tabOrders: "الطلبات", all: "الكل", open: "لسه موصلش", noOrders: "مفيش طلبات هنا",
    shipping: "الشحن", free: "مجاني", byCustomer: "✅ العميل أكّد الاستلام",
    statusSaved: "الحالة اتغيّرت ✅", order: "طلب #{code}"
  }
};

let lang = "en";
try { if (localStorage.getItem(LANG_KEY) === "ar") lang = "ar"; } catch {}
const t = (k, v = {}) => (STR[lang][k] ?? STR.en[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = t(el.dataset.t); });
  $("#lang").textContent = lang === "ar" ? "EN" : "ع";
  $("#lang").setAttribute("aria-label", lang === "ar" ? "Switch to English" : "التحويل للعربي");
  if (auth.currentUser) $("#who").textContent = auth.currentUser.email;
  updateBadge();
  renderReviews();
  renderOrders();
}
$("#lang").addEventListener("click", () => {
  lang = lang === "ar" ? "en" : "ar";
  try { localStorage.setItem(LANG_KEY, lang); } catch {}
  applyLang();
});

let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 3000);
}
function msg(el, text, ok = false) {
  el.hidden = !text;
  el.textContent = text || "";
  el.style.color = ok ? "var(--green)" : "var(--red)";
}
function authErr(e) {
  const c = e?.code || "";
  if (c === "auth/email-already-in-use") return t("exists");
  if (c === "auth/weak-password") return t("weak");
  if (c === "auth/too-many-requests") return t("tooMany");
  if (c.startsWith("auth/")) return t("wrongLogin");
  return t("failed");
}

// ---------- الشاشات ----------
function show(view) {
  for (const v of ["login", "verify", "denied", "mod"]) $(`#${v}-view`).hidden = v !== view;
}

let unsub = null, unsubOrders = null;
let orders = null; // null = لسه بيحمّل
let orderFilter = "open";
let tab = "reviews";
let reviews = null; // null = لسه بيحمّل
const busy = new Set();

function stopListening() {
  if (unsub) { unsub(); unsub = null; }
  if (unsubOrders) { unsubOrders(); unsubOrders = null; }
  reviews = null;
  orders = null;
  updateBadge();
}

onAuthStateChanged(auth, async (user) => {
  stopListening();
  $("#logout").hidden = !user;
  $("#who").textContent = user ? user.email : t("signInFirst");
  if (!user) { show("login"); return; }
  if (!(await isVerified(user))) { show("verify"); return; }
  start();
});

// مأكّد = الإيميل اتأكّد، أو داخل بجوجل (نفس الشرط اللي في firestore.rules)
async function isVerified(user) {
  if (user.emailVerified) return true;
  try { return (await user.getIdTokenResult()).signInProvider === "google.com"; } catch { return false; }
}

function start() {
  // لو الإيميل مش في moderators (ومش الأدمن) القواعد بترفض الاستعلام ← شاشة «مفيش صلاحية»
  show("mod");
  renderReviews();
  unsub = onSnapshot(
    query(collection(db, "storeReviews"), where("status", "==", "pending"), limit(300)),
    (snap) => {
      reviews = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      updateBadge();
      renderReviews();
    },
    (e) => {
      console.warn(e);
      stopListening();
      show(e?.code === "permission-denied" ? "denied" : "mod");
      if (e?.code !== "permission-denied") $("#reviews").innerHTML = `<p class="error">${esc(t("failed"))}</p>`;
    }
  );
  unsubOrders = onSnapshot(
    query(collection(db, "consumerOrders"), orderBy("createdAt", "desc"), limit(300)),
    (snap) => {
      orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderOrders();
    },
    (e) => {
      console.warn(e);
      $("#orders").innerHTML = `<p class="error">${esc(t("failed"))}</p>`;
    }
  );
}

// ---------- التبويبات ----------
function showTab(name) {
  tab = name;
  document.querySelectorAll(".mod-tabs [data-tab]").forEach((b) => {
    const on = b.dataset.tab === name;
    b.classList.toggle("btn-purple", on);
    b.classList.toggle("btn-ghost", !on);
    b.setAttribute("aria-selected", String(on));
  });
  $("#tab-reviews").hidden = name !== "reviews";
  $("#tab-orders").hidden = name !== "orders";
  renderOrders();
}
document.querySelector(".mod-tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) showTab(b.dataset.tab);
});

// ---------- الطلبات ----------
// «open» = كل اللي لسه موصلش (جديد / تم التأكيد / اتشحن)
const OPEN = ["جديد", "تم التأكيد", "اتشحن"];
const statusClass = (s) => ({ "جديد": "st-new", "تم التأكيد": "st-contacted", "اتشحن": "st-shipped", [STORE_DELIVERED]: "st-done", "ملغي": "st-cancel" }[s] || "");
const orderBusy = new Set();

function renderOrders() {
  const box = $("#orders");
  if ($("#mod-view").hidden || tab !== "orders") return;
  if (!orders) { $("#order-filters").innerHTML = ""; box.innerHTML = `<p class="state-msg">${t("loading")}</p>`; return; }
  const filters = [["open", `⏳ ${t("open")}`], ...STORE_STATUSES.map((s) => [s, s]), ["all", t("all")]];
  const count = (f) => orders.filter((o) => f === "all" || (f === "open" ? OPEN.includes(o.status) : o.status === f)).length;
  $("#order-filters").innerHTML = filters.map(([f, label]) =>
    `<button type="button" class="chip${f === orderFilter ? " active" : ""}" data-ofilter="${esc(f)}">${esc(label)} <span class="meta">${count(f)}</span></button>`).join("");
  const list = orders.filter((o) => orderFilter === "all" || (orderFilter === "open" ? OPEN.includes(o.status) : o.status === orderFilter));
  if (!list.length) { box.innerHTML = `<p class="state-msg">${t("noOrders")}</p>`; return; }
  box.innerHTML = list.map((o) => {
    const busy = orderBusy.has(o.id);
    const items = (o.items || []).map((it) => `<li dir="auto">${esc(it.name)} <span class="meta">× ${num(it.qty)}</span></li>`).join("");
    return `
    <article class="order-card ${statusClass(o.status)}">
      <div class="order-head">
        <div class="grow"><b dir="auto">${esc(o.name)}</b> <span class="meta">${esc(t("order", { code: o.id.slice(0, 6).toUpperCase() }))}</span>
          <div class="meta">📍 ${esc(o.governorate)} · 🕒 ${esc(fmtDate(toMillis(o.createdAt)))}</div></div>
        <span class="status-pill">${esc(o.status)}</span>
      </div>
      <p class="addr" dir="auto">🏠 ${esc(o.address)}</p>
      ${o.notes ? `<p class="addr" dir="auto">📝 ${esc(o.notes)}</p>` : ""}
      <p class="addr" dir="ltr">📞 ${esc(o.phone)}</p>
      <ul class="order-items">${items}</ul>
      <div class="order-foot"><span class="meta">${t("shipping")}: ${num(o.shipping) > 0 ? num(o.shipping) : t("free")}</span><b class="price-new">${num(o.total)}</b></div>
      ${o.status === STORE_DELIVERED && o.receivedBy === "customer" ? `<p class="meta">${t("byCustomer")}</p>` : ""}
      <div class="status-btns">${STORE_STATUSES.map((s) =>
        `<button type="button" class="btn btn-sm ${s === o.status ? "btn-purple" : "btn-ghost"}" data-ostatus="${esc(s)}" data-oid="${esc(o.id)}"${s === o.status || busy ? " disabled" : ""}>${esc(s)}</button>`).join("")}
      </div>
    </article>`;
  }).join("");
}

$("#order-filters").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ofilter]");
  if (b) { orderFilter = b.dataset.ofilter; renderOrders(); }
});
$("#orders").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ostatus]");
  if (!b) return;
  const order = (orders || []).find((o) => o.id === b.dataset.oid);
  if (!order || orderBusy.has(order.id)) return;
  orderBusy.add(order.id);
  renderOrders();
  try {
    await setOrderStatus(db, order, b.dataset.ostatus, auth.currentUser.email);
    toast(t("statusSaved"));
  } catch (err) {
    console.warn(err);
    toast(t("failed"));
  } finally {
    orderBusy.delete(order.id);
    renderOrders();
  }
});

function updateBadge() {
  const n = reviews ? reviews.length : 0;
  const badge = $("#pending-badge");
  badge.hidden = !n;
  badge.textContent = n > 99 ? "99+" : String(n);
  const count = $("#pending-count");
  count.textContent = reviews ? String(n) : "…";
  count.classList.toggle("zero", !!reviews && !n);
  document.title = (n ? `(${n}) ` : "") + t("title");
  try { if ("setAppBadge" in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch {}
}

const stars = (n) => {
  const s = Math.min(5, Math.max(1, Math.round(Number(n) || 0)));
  return `<span class="stars" aria-label="${esc(t("of5", { n: s }))}">${"★".repeat(s)}<span class="off">${"★".repeat(5 - s)}</span></span>`;
};
const fmtDate = (ms) => ms ? new Date(ms).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

function renderReviews() {
  const box = $("#reviews");
  if ($("#mod-view").hidden) return;
  if (!reviews) { box.innerHTML = `<p class="state-msg">${t("loading")}</p>`; return; }
  if (!reviews.length) { box.innerHTML = `<p class="state-msg">${t("none")}</p>`; return; }
  box.innerHTML = reviews.map((r) => `
    <article class="panel mod-card">
      <h3 dir="auto"><span class="mod-kind">${t(String(r.productId).startsWith("offer:") ? "kindOffer" : "kindProduct")}</span> ${esc(r.productName || r.productId)}</h3>
      <div class="rev-meta">${stars(r.stars)}<b dir="auto">${esc(r.name || t("anon"))}</b><span class="meta">${esc(fmtDate(toMillis(r.createdAt)))}</span></div>
      <p class="comment${r.comment ? "" : " empty"}" dir="auto">${esc(r.comment || t("noComment"))}</p>
      <div class="mod-actions">
        <button type="button" class="btn btn-green" data-act="approved" data-id="${esc(r.id)}"${busy.has(r.id) ? " disabled" : ""}>${t("approve")}</button>
        <button type="button" class="btn btn-red" data-act="rejected" data-id="${esc(r.id)}"${busy.has(r.id) ? " disabled" : ""}>${t("reject")}</button>
      </div>
    </article>`).join("");
}

$("#reviews").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const { id, act } = btn.dataset;
  busy.add(id);
  btn.closest(".mod-actions").querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    await updateDoc(doc(db, "storeReviews", id), {
      status: act, moderatedBy: auth.currentUser.email, moderatedAt: serverTimestamp()
    });
    toast(act === "approved" ? t("approved") : t("rejected"));
  } catch (err) {
    console.warn(err);
    toast(t("failed"));
  } finally {
    busy.delete(id);
    renderReviews();
  }
});

// ---------- تسجيل الدخول ----------
const creds = () => ({ email: $("#email").value.trim(), password: $("#password").value });

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { email, password } = creds();
  if (!email || !password) { msg($("#login-msg"), t("needBoth")); return; }
  const btn = e.submitter || $("#login-form [type=submit]");
  btn.disabled = true; msg($("#login-msg"), "");
  try { await signInWithEmailAndPassword(auth, email, password); }
  catch (err) { msg($("#login-msg"), authErr(err)); }
  finally { btn.disabled = false; }
});

$("#signup").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const { email, password } = creds();
  if (!email || password.length < 6) { msg($("#login-msg"), t("needBoth")); return; }
  btn.disabled = true; msg($("#login-msg"), "");
  try {
    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    await sendEmailVerification(user, { url: location.origin + "/moderate" }).catch(() => sendEmailVerification(user));
    toast(t("created"));
  } catch (err) { msg($("#login-msg"), authErr(err)); }
  finally { btn.disabled = false; }
});

// ---------- الدخول بجوجل ----------
function googleErr(e) {
  const c = e?.code || "";
  if (c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request" || c === "auth/user-cancelled") return "";
  if (c === "auth/unauthorized-domain") return t("googleDomain");
  if (c === "auth/operation-not-allowed") return t("googleOff");
  if (c === "auth/too-many-requests") return t("tooMany");
  return t("failed");
}
$("#google").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  btn.disabled = true; msg($("#google-msg"), "");
  try { await signInWithPopup(auth, provider); }
  catch (err) {
    // المتصفح منع النافذة ← نروح لصفحة جوجل ونرجع
    if (err?.code === "auth/popup-blocked") { try { await signInWithRedirect(auth, provider); return; } catch (e2) { err = e2; } }
    console.warn(err);
    msg($("#google-msg"), googleErr(err));
  } finally { btn.disabled = false; }
});
getRedirectResult(auth).catch((err) => { console.warn(err); msg($("#google-msg"), googleErr(err)); });

$("#reset").addEventListener("click", async () => {
  const { email } = creds();
  if (!email) { msg($("#login-msg"), t("needEmail")); return; }
  try { await sendPasswordResetEmail(auth, email); } catch (err) { if (err?.code === "auth/too-many-requests") { msg($("#login-msg"), t("tooMany")); return; } }
  msg($("#login-msg"), t("resetSent"), true);
});

$("#verified").addEventListener("click", async (e) => {
  const user = auth.currentUser;
  const btn = e.currentTarget;
  if (!user) return;
  btn.disabled = true;
  try {
    await user.reload();
    if (auth.currentUser.emailVerified) {
      await auth.currentUser.getIdToken(true); // التوكن الجديد فيه email_verified = true (القواعد بتشوفه)
      msg($("#verify-msg"), "");
      start();
    } else msg($("#verify-msg"), t("notYet"));
  } catch (err) { msg($("#verify-msg"), authErr(err)); }
  finally { btn.disabled = false; }
});

$("#resend").addEventListener("click", async () => {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await sendEmailVerification(user, { url: location.origin + "/moderate" }).catch(() => sendEmailVerification(user));
    msg($("#verify-msg"), t("linkSent"), true);
  } catch (err) { msg($("#verify-msg"), authErr(err)); }
});

$("#logout").addEventListener("click", () => signOut(auth));

applyLang();
