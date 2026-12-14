// متجر العروض (Offers Store): تطبيق العملاء (الجمهور)
import { isFirebaseConfigured, STORE_URL } from "./firebase-config.js";
import {
  esc, safeUrl, safeImage, num, calcTotals, isHotDeal, offerStatus, normTitle, mergeItems,
  lineQty, lineOffer, linePublic, randomId, toMillis, sortByDiscount, cleanVideos, openVideoPlayer
} from "./core.js";
import {
  GOVERNORATES, GOVERNORATES_EN, storeSettings, DEFAULT_STORE_SETTINGS, waNumber, cleanEgPhone, EG_PHONE_RE,
  companyIndex, companyDoc, companyVisible, offerInStore, calcShipping, buildStoreMessage,
  askAssistant, fillAnswer, STARTER_FAQ, PRODUCT_INFO, FOLLOWUP_DAYS, normAr, arTokens,
  PRODUCT_DEAL_MIN, PRODUCT_DEAL_PCT, productDealPrice
} from "./store-shared.js";
import { PRODUCT_DETAILS } from "./product-details.js";
import { customerStage, customerReceived, pushIdFor, PRODUCT_KEY, cartKeyOf } from "./store-orders.js";
import {
  initNotifications, enableNotifications, getStatus, onNotifChange, needsIOSInstall,
  registerAppServiceWorker, reloadOnNewServiceWorker
} from "./notifications.js";
import { t, isEn, fmtMoney as money, applyStatic, toggleLang } from "./i18n.js";
import { setupVoiceSearch } from "./voice.js";
import { multiCompany, SINGLE_ABOUT_TEXT, OLD_SINGLE_ABOUT, OLD_SINGLE_ABOUT_EN, SINGLE_ORIGINAL_ANSWER } from "./store-config.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const ALL = "__all";
const K = {
  welcome: "store_welcomed", cache: "store_cache_v1", cart: "store_cart",
  customer: "store_customer", last: "store_last_order", followSeen: "store_followup_seen",
  reviewed: "store_reviewed", orders: "store_orders"
};
const DAY = 86400000;

const state = {
  offers: [], loaded: false, error: "",
  products: [], productsLoaded: false, productById: new Map(), productByName: new Map(),
  companies: [], cidx: companyIndex([]),
  names: { categories: {}, companies: {} },
  settings: brandSettings(null),
  faqs: null,
  company: "", category: ALL, search: "", productSearch: "",
  installPrompt: null, followup: null,
  chat: [], chatSuggestions: [], pendingAsk: "",
  reviews: new Map(), reviewStars: 0,
  myOrders: null, myOrdersBusy: new Set(), pendingReorder: null
};

// إعدادات المتجر + نص «من نحن» الافتراضي لوضع الشركة الواحدة (لو الأدمن ما كتبتش نص بنفسها)
function brandSettings(raw) {
  const s = storeSettings(raw);
  if (multiCompany) return s;
  // النصوص الافتراضية القديمة (متعدد الشركات أو باريشيا القديم) بتتعامل كأنها مش مكتوبة، حتى لو جاية من نسخة محفوظة
  const custom = (v, ...defs) => typeof v === "string" && v.trim() && !defs.some((d) => v.trim() === d.trim());
  // نص about-store.txt عربي بس، فبيظهر زي ما هو في الإنجليزي كمان (من غير ترجمة)
  if (!custom(raw?.about, DEFAULT_STORE_SETTINGS.about, OLD_SINGLE_ABOUT)) s.about = SINGLE_ABOUT_TEXT;
  if (!custom(raw?.aboutEn, DEFAULT_STORE_SETTINGS.aboutEn, OLD_SINGLE_ABOUT_EN)) s.aboutEn = SINGLE_ABOUT_TEXT;
  return s;
}

// ---------- تخزين محلي آمن ----------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
const readJSON = (k, fb) => { try { return JSON.parse(store.get(k)) ?? fb; } catch { return fb; } };
const writeJSON = (k, v) => store.set(k, JSON.stringify(v));
const str = (v) => (typeof v === "string" ? v.trim() : "");

// ---------- Firebase (تحميل كسول) ----------
let fb = null;
async function firestore() {
  if (!isFirebaseConfigured()) throw new Error("not-configured");
  if (!fb) {
    const [{ db }, fs] = await Promise.all([
      import("./firebase.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")
    ]);
    fb = { db, ...fs };
  }
  return fb;
}

// ---------- الأسماء حسب اللغة ----------
const offerTitle = (o) => (isEn() && str(o.titleEn)) || o.name || "";
const companyName = (c) => {
  const d = companyDoc(state.cidx, c);
  return (isEn() && (str(d?.nameEn) || str(state.names.companies[c]))) || str(d?.name) || c || "";
};
// اسم الشركة اللي بيظهر للعميل (فاضي في وضع الشركة الواحدة: باريشيا فارما بس)
const shownCompany = (c) => (multiCompany ? companyName(c) : "");
const companyLogo = (c) => safeImage(companyDoc(state.cidx, c)?.logo);
const categoryName = (c) => (isEn() && str(state.names.categories[c])) || c || "";
const productFor = (it) => state.productById.get(it.productId) || state.productByName.get(normTitle(it.name));
const productName = (p) => (isEn() && str(p.nameEn)) || p.name || "";
const itemName = (it) => (isEn() && (str(it.nameEn) || str(productFor(it)?.nameEn))) || it.name || "";
const itemImage = (it) => safeImage(it.image) || safeImage(productFor(it)?.image);
const govName = (g) => (isEn() && GOVERNORATES_EN[g]) || g;

function companyBadge(c, cls = "company") {
  if (!multiCompany) return "";
  const logo = companyLogo(c);
  return `<div class="${cls}">${logo ? `<img class="co-logo" src="${esc(logo)}" alt="" loading="lazy">` : `<svg><use href="#i-check"/></svg>`}${esc(companyName(c))}</div>`;
}

// ---------- البيانات ----------
const visibleOffers = () => state.offers.filter((o) => !offerStatus(o).expired && offerInStore(o, state.cidx));
const visibleProducts = () => state.products.filter((p) => companyVisible(state.cidx, p.company, "showStore"));
const findAvailable = (id) => visibleOffers().find((o) => o.id === id) || null;
// منتج بالقطعة: لازم يكون ظاهر في المتجر وليه سعر
const productKey = (pid) => PRODUCT_KEY + pid;
const isProductKey = (key) => String(key).startsWith(PRODUCT_KEY);
function findBuyableProduct(pid) {
  const p = state.productById.get(pid);
  return p && num(p.publicPrice) > 0 && companyVisible(state.cidx, p.company, "showStore") ? p : null;
}
const findCartable = (key) => (isProductKey(key) ? findBuyableProduct(String(key).slice(PRODUCT_KEY.length)) : findAvailable(key));
const normalizeOffer = (o) => ({ ...o, products: mergeItems(o.products) });

function setProducts(list) {
  state.products = list;
  state.productById = new Map(list.map((p) => [p.id, p]));
  state.productByName = new Map(list.map((p) => [normTitle(p.name), p]));
}
function setCompanies(list) {
  state.companies = list;
  state.cidx = companyIndex(list);
}

function applyCache() {
  const c = readJSON(K.cache, null);
  if (!c || !Array.isArray(c.offers)) return;
  state.offers = sortByDiscount(c.offers.map(normalizeOffer));
  setProducts(Array.isArray(c.products) ? c.products : []);
  setCompanies(Array.isArray(c.companies) ? c.companies : []);
  state.names = { categories: {}, companies: {}, ...(c.names || {}) };
  state.settings = brandSettings(c.settings);
  if (Array.isArray(c.faqs)) state.faqs = c.faqs;
  state.loaded = state.productsLoaded = true;
}

function mapProduct(id, p) {
  return {
    id, name: str(p.name), nameEn: str(p.nameEn), company: str(p.company), category: str(p.category),
    publicPrice: num(p.publicPrice), image: safeImage(p.image), videos: cleanVideos(p.videos),
    // التحذيرات و«مين ميستخدموش» مش بتتعرض في المتجر (فيه سطر صحي عام واحد بس في صفحة المنتج)
    usage: str(p.usage), warnings: "", notFor: "", dietTips: str(p.dietTips)
  };
}

function mapOfferDoc(d) {
  const x = d.data();
  return normalizeOffer({
    id: d.id, name: str(x.name), titleEn: str(x.titleEn), company: str(x.company), category: str(x.category),
    imageUrl: safeUrl(x.imageUrl), videos: cleanVideos(x.videos), products: Array.isArray(x.products) ? x.products : [], endDate: str(x.endDate),
    showStore: x.showStore !== false, freeShipping: x.freeShipping === true,
    createdAt: x.createdAt?.toMillis?.() || 0
  });
}

// أحدث العروض من Firestore دلوقتي (للمساعد)؛ لو مفيش نت بيفضل على النسخة اللي عندنا
async function refreshOffers() {
  const { db, collection, getDocs, query, orderBy } = await firestore();
  const snap = await Promise.race([
    getDocs(query(collection(db, "offers"), orderBy("createdAt", "desc"))),
    new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 6000))
  ]);
  if (snap.metadata.fromCache) return;
  state.offers = sortByDiscount(snap.docs.map(mapOfferDoc));
  state.loaded = true;
  saveCache();
}

async function loadAll() {
  applyCache();
  rerender();
  try {
    const { db, collection, getDocs, getDoc, doc, query, orderBy } = await firestore();
    const [offers, products, companies, settings, names, faqs] = await Promise.all([
      getDocs(query(collection(db, "offers"), orderBy("createdAt", "desc"))),
      getDocs(query(collection(db, "products"), orderBy("name"))),
      getDocs(collection(db, "companies")),
      getDoc(doc(db, "settings", "store")),
      getDoc(doc(db, "settings", "names")),
      getDocs(collection(db, "faq")).catch(() => null)
    ]);
    // من غير نت Firestore بيرجّع نتيجة فاضية من الكاش: منعتبرهاش
    if ([offers, products, companies, settings, names].some((s) => s.metadata.fromCache)) throw new Error("offline");
    state.offers = sortByDiscount(offers.docs.map(mapOfferDoc));
    setProducts(products.docs.map((d) => mapProduct(d.id, d.data())));
    setCompanies(companies.docs.map((d) => {
      const c = d.data();
      return { id: d.id, name: str(c.name), nameEn: str(c.nameEn), logo: safeImage(c.logo), showVip: c.showVip !== false, showStore: c.showStore !== false, order: num(c.order) };
    }));
    state.settings = brandSettings(settings.exists() ? settings.data() : null);
    const n = names.exists() ? names.data() : {};
    state.names = {
      categories: n.categories && typeof n.categories === "object" ? n.categories : {},
      companies: n.companies && typeof n.companies === "object" ? n.companies : {}
    };
    if (faqs && !faqs.metadata.fromCache) {
      state.faqs = faqs.docs.map((d) => ({ id: d.id, ...d.data() }))
        .filter((f) => f.active !== false)
        .map((f) => ({ id: f.id, company: str(f.company), product: str(f.product), question: str(f.question), keywords: f.keywords, answer: str(f.answer), order: num(f.order) }))
        .sort((a, b) => a.order - b.order);
    }
    state.loaded = state.productsLoaded = true;
    state.error = "";
    saveCache();
    pruneCart();
  } catch (e) {
    if (e.message === "offline") console.warn("offline, showing saved copy"); else console.error(e);
    if (!state.loaded) state.error = e.message === "not-configured" ? "notConfigured" : "loadError";
  }
  rerender();
  checkFollowup();
  applyReorder();
}

function saveCache() {
  const slim = (p) => (p.image && p.image.startsWith("data:") ? { ...p, image: "" } : p);
  let data = { offers: state.offers, products: state.products, companies: state.companies, names: state.names, settings: state.settings, faqs: state.faqs };
  let json = JSON.stringify(data);
  if (json.length > 2_500_000) json = JSON.stringify({ ...data, products: state.products.map(slim), companies: state.companies.map(slim) });
  if (json.length < 4_000_000) store.set(K.cache, json);
}

// ---------- السلة: [{ id, qty }] ----------
const clampQty = (q) => Math.min(99, Math.max(1, Math.round(Number(q) || 1)));
function getCart() {
  const c = readJSON(K.cart, []);
  return Array.isArray(c) ? c.filter((x) => x && typeof x.id === "string" && x.id).map((x) => ({ id: x.id, qty: clampQty(x.qty) })) : [];
}
function saveCart(c) { writeJSON(K.cart, c); updateCartBadge(); }
function addToCart(id, qty = 1) {
  const c = getCart();
  const it = c.find((x) => x.id === id);
  if (it) it.qty = clampQty(it.qty + qty); else c.push({ id, qty: clampQty(qty) });
  saveCart(c);
}
const setQty = (id, qty) => saveCart(getCart().map((x) => (x.id === id ? { ...x, qty: clampQty(qty) } : x)));
const removeFromCart = (...ids) => saveCart(getCart().filter((x) => !ids.includes(x.id)));
const cartCount = () => getCart().reduce((s, x) => s + x.qty, 0);

function pruneCart() {
  const gone = getCart().filter((x) => !findCartable(x.id)).map((x) => x.id);
  if (gone.length) { removeFromCart(...gone); toast(t("pruned")); }
}

// كل سطر: عرض (kind: "offer") أو منتج بالقطعة بسعر الجمهور (kind: "product")
function cartLines(items = getCart()) {
  return items.map((x) => {
    if (isProductKey(x.id)) {
      const p = findCartable(x.id);
      if (!p) return null;
      const price = num(p.publicPrice);
      return { id: x.id, kind: "product", qty: x.qty, product: p, unitPrice: price, unitPublic: price, freeShipping: false,
        title: productName(p), name: p.name, company: p.company, image: safeImage(p.image) };
    }
    const o = findAvailable(x.id);
    if (!o) return null;
    const tt = calcTotals(o.products);
    return { id: o.id, kind: "offer", qty: x.qty, offer: o, unitPrice: tt.totalOffer, unitPublic: tt.totalPublic, freeShipping: o.freeShipping === true,
      title: offerTitle(o), name: o.name, company: o.company, image: (o.products || []).map(itemImage).find(Boolean) || "" };
  }).filter(Boolean);
}

// ---------- بيانات العميل ----------
function getCustomer() {
  const c = readJSON(K.customer, null) || {};
  if (!c.id || !/^[A-Za-z0-9]{24,64}$/.test(c.id)) { c.id = randomId(32); writeJSON(K.customer, c); }
  return { id: c.id, name: str(c.name), phone: str(c.phone), governorate: str(c.governorate), address: str(c.address) };
}
function saveCustomer(c) {
  const old = getCustomer();
  writeJSON(K.customer, { id: old.id, name: c.name, phone: c.phone, governorate: c.governorate, address: c.address });
}

// ---------- أجزاء مشتركة ----------
function lazyImg(src, cls = "", alt = "", size = 200) {
  return `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" width="${size}" height="${size}">`;
}

function badges(o) {
  const s = offerStatus(o);
  const out = [];
  if (isHotDeal(calcTotals(o.products))) out.push(`<span class="badge badge-hot">${esc(t("hotDeal"))}</span>`);
  if (o.freeShipping) out.push(`<span class="badge badge-free">🚚 ${t("freeShipping")}</span>`);
  if (s.isNew) out.push(`<span class="badge badge-new">${t("badgeNew")}</span>`);
  if (s.endingSoon) out.push(`<span class="badge badge-ending">⏳ ${esc(s.daysLeft === 0 ? t("lastDay") : t("endsIn", { n: s.daysLeft }))}</span>`);
  return out.length ? `<div class="badges">${out.join("")}</div>` : "";
}

function thumbs(o) {
  const imgs = (o.products || []).map(itemImage).filter(Boolean);
  if (!imgs.length) return "";
  return `<div class="thumbs">${imgs.slice(0, 4).map((src) => lazyImg(src, "", "", 58)).join("")}${imgs.length > 4 ? `<span class="more">+${imgs.length - 4}</span>` : ""}</div>`;
}

function haystack(o) {
  return normTitle([
    o.name, o.titleEn, o.company, companyName(o.company), o.category, state.names.categories[o.category],
    ...(o.products || []).flatMap((it) => [it.name, it.nameEn, productFor(it)?.nameEn])
  ].filter(Boolean).join(" | "));
}
function matches(h, q) {
  const words = normTitle(q).split(" ").filter(Boolean);
  return !words.length || words.every((w) => h.includes(w));
}

function companyChips(companies, current, attr) {
  if (companies.length < 1) return "";
  return [["", t("allCompanies")], ...companies.map((c) => [c, companyName(c)])].map(([c, label]) => {
    const logo = c ? companyLogo(c) : "";
    return `<button type="button" class="chip co-chip${c === current ? " active" : ""}" ${attr}="${esc(c)}" role="tab" aria-selected="${c === current}">${logo ? `<img src="${esc(logo)}" alt="" loading="lazy">` : ""}${esc(label)}</button>`;
  }).join("");
}
const sortCompanies = (list) => [...new Set(list.filter(Boolean))].sort((a, b) =>
  (num(companyDoc(state.cidx, a)?.order) - num(companyDoc(state.cidx, b)?.order)) || companyName(a).localeCompare(companyName(b), isEn() ? "en" : "ar"));

// زرار «شوف الفيديو» (الفيديوهات من موقع الشركة وبتشتغل جوّه الموقع)
function videoButton(list, kind, id) {
  const n = cleanVideos(list).length;
  if (!n) return "";
  return `<button type="button" class="btn btn-ghost btn-block video-btn" style="margin-top:12px" data-videos="${kind}" data-id="${esc(id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>${esc(n > 1 ? t("watchVideos", { n }) : t("watchVideo"))}</button>`;
}
function playVideos(btn) {
  const src = btn.dataset.videos === "offer" ? findAvailable(btn.dataset.id) : state.productById.get(btn.dataset.id);
  openVideoPlayer(src?.videos, { close: t("vpClose"), prev: t("vpPrev"), next: t("vpNext"), of: t("vpOf", { i: "{i}", n: "{n}" }) });
}

// ---------- الرئيسية ----------
function offerCard(o) {
  const tt = calcTotals(o.products);
  const names = (o.products || []).map(itemName).filter(Boolean);
  const short = names.slice(0, 3).join(isEn() ? ", " : "، ") + (names.length > 3 ? t("more", { n: names.length - 3 }) : "");
  const img = safeUrl(o.imageUrl);
  return `
  <article class="offer-card">
    ${img ? `<img class="img" src="${esc(img)}" alt="" loading="lazy">` : ""}
    ${tt.discount > 0 && !img ? `<span class="discount-badge">${t("discount", { n: tt.discount })}</span>` : ""}
    <div class="body">
      ${badges(o)}
      ${companyBadge(o.company)}
      <div class="meta">${esc(categoryName(o.category))}${o.category ? " · " : ""}${t("items", { n: tt.items })}</div>
      <h2 class="offer-name">${esc(offerTitle(o))}</h2>
      <p class="products-short">${esc(short)}</p>
      ${img ? "" : thumbs(o)}
      <div class="price-row">
        <span class="price-new">${money(tt.totalOffer)}</span>
        ${tt.totalPublic > tt.totalOffer ? `<span class="price-old">${money(tt.totalPublic)}</span>` : ""}
      </div>
      <div class="card-actions">
        <a class="btn btn-purple" href="#/offer/${encodeURIComponent(o.id)}">${t("details")}</a>
        <button type="button" class="btn btn-yellow" data-add="${esc(o.id)}" aria-label="${esc(t("addToCart"))}"><svg><use href="#i-cart"/></svg>${t("add")}</button>
        <button type="button" class="btn btn-ghost icon-only" data-share="${esc(o.id)}" aria-label="${esc(t("share"))}" title="${esc(t("share"))}"><svg><use href="#i-share"/></svg></button>
      </div>
    </div>
  </article>`;
}

function renderHome() {
  const offers = visibleOffers();
  const companies = sortCompanies(offers.map((o) => o.company));
  if (state.company && (!multiCompany || !companies.includes(state.company))) state.company = "";
  $("#company-chips").innerHTML = multiCompany && companies.length > 1 ? companyChips(companies, state.company, "data-company") : "";
  $("#company-chips").hidden = !multiCompany || companies.length <= 1;

  const byCompany = offers.filter((o) => !state.company || o.company === state.company);
  const cats = [...new Set(byCompany.map((o) => o.category).filter(Boolean))].sort((a, b) => categoryName(a).localeCompare(categoryName(b), isEn() ? "en" : "ar"));
  if (state.category !== ALL && !cats.includes(state.category)) state.category = ALL;
  $("#category-chips").innerHTML = cats.length > 1 ? [ALL, ...cats].map((c) =>
    `<button type="button" class="chip${c === state.category ? " active" : ""}" data-cat="${esc(c)}" role="tab" aria-selected="${c === state.category}">${esc(c === ALL ? t("all") : categoryName(c))}</button>`).join("") : "";
  $("#category-chips").hidden = cats.length <= 1;

  const filtered = byCompany.filter((o) => (state.category === ALL || o.category === state.category) && matches(haystack(o), state.search));

  const list = $("#offers-list");
  if (!state.loaded) {
    if (state.error) list.innerHTML = `<p class="state-msg">${esc(t(state.error))}</p>`;
    return;
  }
  list.innerHTML = filtered.length ? filtered.map(offerCard).join("")
    : `<p class="state-msg">${esc(state.search.trim() ? t("noResults") : t("noOffers"))}</p>`;
}

// ---------- تفاصيل العرض ----------
function renderOffer(id) {
  const body = $("#d-body");
  const o = findAvailable(id);
  if (!o) {
    $("#d-name").textContent = t("offerDetails");
    $("#d-company").textContent = "";
    body.innerHTML = state.loaded
      ? `<p class="state-msg">${t("offerGone")}</p><a class="btn btn-purple btn-block" href="#/">${t("backToOffers")}</a>`
      : `<div class="skeleton" style="margin-top:16px"></div>`;
    return;
  }
  const tt = calcTotals(o.products);
  const img = safeUrl(o.imageUrl);
  $("#d-name").textContent = offerTitle(o) || t("offerDetails");
  $("#d-company").textContent = [shownCompany(o.company), categoryName(o.category)].filter(Boolean).join(" · ");
  const rows = (o.products || []).map((p) => {
    const q = lineQty(p);
    const pr = productFor(p);
    const name = pr && companyVisible(state.cidx, pr.company, "showStore")
      ? `<a href="#/product/${encodeURIComponent(pr.id)}">${esc(itemName(p))}</a>` : esc(itemName(p));
    return `<tr>
      <td><div class="item-cell">${itemImage(p) ? lazyImg(itemImage(p), "", "", 44) : ""}<span>${name}</span></div></td>
      <td class="num">${q}</td>
      <td class="num old">${money(linePublic(p))}</td>
      <td class="num new">${money(lineOffer(p))}</td>
    </tr>`;
  }).join("");
  const prevQty = body.dataset.offerId === o.id ? Number(body.dataset.qty) || 1 : 1;
  if (body.dataset.offerId !== o.id) state.reviewStars = 0;
  body.dataset.offerId = o.id;
  body.innerHTML = `
    ${img ? `<img src="${esc(img)}" alt="" class="offer-hero">` : ""}
    ${videoButton(o.videos, "offer", o.id)}
    <div class="panel">
      ${badges(o)}
      <div class="price-row" style="justify-content:space-between">
        ${companyBadge(o.company)}
        ${tt.discount > 0 ? `<span class="discount-badge" style="position:static">${t("discount", { n: tt.discount })}</span>` : ""}
      </div>
      ${isHotDeal(tt) ? `<p class="hot-line">${esc(t("hotDealLine"))}</p>` : ""}
      <div class="table-wrap">
        <table class="items">
          <thead><tr><th>${t("thProduct")}</th><th>${t("thQty")}</th><th>${t("thPublic")}</th><th>${t("thOffer")}</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><td>${t("total")}</td><td class="num">${tt.items}</td><td class="num old">${money(tt.totalPublic)}</td><td class="num new">${money(tt.totalOffer)}</td></tr></tfoot>
        </table>
      </div>
    </div>
    <div class="panel">
      <div class="stepper-row">
        <b>${t("qtyLabel")}</b>
        <div class="stepper">
          <button type="button" data-step="1" aria-label="${esc(t("increase"))}">+</button>
          <output id="qty" aria-live="polite">1</output>
          <button type="button" data-step="-1" aria-label="${esc(t("decrease"))}">−</button>
        </div>
      </div>
      <div class="summary">
        <div><span>${t("publicPrice")}</span><span class="price-old" id="s-public"></span></div>
        <div class="total"><span>${t("offerPrice")}</span><span id="s-total"></span></div>
      </div>
      ${o.freeShipping ? `<p class="ship-note free">🚚 ${t("offerFreeShip")}</p>` : `<p class="ship-note">🚚 ${esc(t("shipRule", { fee: money(state.settings.shippingFee), min: money(state.settings.freeThreshold) }))}</p>`}
    </div>
    <div class="form-grid" style="margin-top:16px">
      <button type="button" id="add-cart-btn" class="btn btn-yellow btn-block"><svg><use href="#i-cart"/></svg>${t("addToCart")}</button>
      <button type="button" id="buy-btn" class="btn btn-green btn-block"><svg><use href="#i-wa"/></svg>${t("orderNow")}</button>
      <button type="button" class="btn btn-ghost btn-block" data-share="${esc(o.id)}"><svg><use href="#i-share"/></svg>${t("share")}</button>
    </div>
    <div class="reviews-box" data-pid="${esc(offerReviewKey(o.id))}"></div>`;
  renderReviews(offerReviewKey(o.id));
  let qty = prevQty;
  const update = () => {
    body.dataset.qty = qty;
    $("#qty").textContent = qty;
    $("#s-public").textContent = money(tt.totalPublic * qty);
    $("#s-total").textContent = money(tt.totalOffer * qty);
  };
  $$("[data-step]", body).forEach((b) => b.addEventListener("click", () => { qty = clampQty(qty + Number(b.dataset.step)); update(); }));
  $("#add-cart-btn").addEventListener("click", () => { addToCart(o.id, qty); toast(t("addedQty", { n: qty })); });
  $("#buy-btn").addEventListener("click", () => { addToCart(o.id, qty); location.hash = "#/cart"; });
  update();
}

// ---------- المنتجات ----------
function productCard(p) {
  const img = safeImage(p.image);
  const href = `#/product/${encodeURIComponent(p.id)}`;
  return `
  <div class="product-card">
    <a class="plink" href="${href}">
      <div class="pimg">${img ? lazyImg(img, "", productName(p), 200) : `<svg width="40" height="40"><use href="#i-box"/></svg>`}</div>
      <div class="pbody">
        <b>${esc(productName(p))}</b>
        ${multiCompany ? `<span class="meta">${esc(companyName(p.company))}</span>` : ""}
        ${num(p.publicPrice) ? `<span class="pprice">${money(p.publicPrice)}</span>` : ""}
        ${offersWithProduct(p).length ? `<span class="badge badge-free" style="align-self:flex-start">${t("hasOffer")}</span>` : ""}
      </div>
    </a>
    ${findBuyableProduct(p.id) ? `<button type="button" class="btn btn-yellow btn-sm padd" data-add="${esc(productKey(p.id))}"><svg><use href="#i-cart"/></svg>${t("addToCart")}</button>` : ""}
  </div>`;
}

const dealNote = () => `<p class="deal-note" role="note">🎁 ${esc(t("productDeal"))}</p>`;

function renderCatalog() {
  const body = $("#catalog-body");
  if (!state.productsLoaded) { body.innerHTML = `<div class="skeleton" style="margin-top:16px"></div>`; return; }
  const all = visibleProducts();
  const companies = sortCompanies(all.map((p) => p.company));
  if (state.company && (!multiCompany || !companies.includes(state.company))) state.company = "";
  $("#products-company-chips").innerHTML = multiCompany && companies.length > 1 ? companyChips(companies, state.company, "data-company") : "";
  $("#products-company-chips").hidden = !multiCompany || companies.length <= 1;
  const list = all.filter((p) => (!state.company || p.company === state.company) &&
    matches(normTitle([p.name, p.nameEn, p.company, companyName(p.company), p.category, state.names.categories[p.category]].filter(Boolean).join(" | ")), state.productSearch));
  if (!list.length) {
    body.innerHTML = `${all.length ? dealNote() : ""}<p class="state-msg">${state.productSearch.trim() ? t("noResults") : t("noProducts")}</p>`;
    return;
  }
  const groups = new Map();
  for (const p of list) { const c = p.category || ""; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(p); }
  const sections = [...groups.entries()].sort((a, b) => (!a[0]) - (!b[0]) || categoryName(a[0]).localeCompare(categoryName(b[0]), isEn() ? "en" : "ar"));
  body.innerHTML = dealNote() + sections.map(([c, ps]) => `
    <section class="cat-section">
      <h2 class="section-title">${esc(c ? categoryName(c) : t("otherProducts"))} <span class="meta">(${ps.length})</span></h2>
      <div class="product-grid">${ps.map(productCard).join("")}</div>
    </section>`).join("");
}

function offersWithProduct(p) {
  const key = normTitle(p.name);
  return visibleOffers().filter((o) => (o.products || []).some((it) => it.productId === p.id || normTitle(it.name) === key));
}

const INFO_ORDER = ["usage", "dietTips"];

// ---------- معلومات المنتج من موقع الشركة (product-details.js) ----------
const DETAIL_BY_ID = new Map(PRODUCT_DETAILS.flatMap((d) => d.ids.map((id) => [id, d])));
const DETAIL_ALIASES = PRODUCT_DETAILS
  .flatMap((d) => d.names.map((n) => ({ d, norm: normAr(n), toks: arTokens(n) })))
  .filter((a) => a.norm);
const DETAIL_SECTIONS = [
  { key: "what", label: "pdWhat" },
  { key: "ingredients", label: "pdIngredients" },
  { key: "benefits", label: "pdBenefits" },
  { key: "usage", label: "pdUsage" }
];
const asList = (v) => (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => String(x).trim()).filter(Boolean);

function productDetail(p) {
  if (!p) return null;
  const byId = DETAIL_BY_ID.get(p.id);
  if (byId) return byId;
  const keys = [normAr(p.name), normAr(p.nameEn)].filter(Boolean);
  return DETAIL_ALIASES.find((a) => keys.includes(a.norm))?.d || null;
}

const detailBody = (v) => {
  const l = asList(v);
  return l.length === 1 ? `<p>${esc(l[0])}</p>` : `<ul>${l.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
};

// أقسام صفحة المنتج: كلام الموقع، وكلام الأدمن (طريقة الاستخدام) بيتعرض بداله لو اتكتب
function productSections(p) {
  const d = productDetail(p);
  const secs = [];
  if (d) {
    for (const s of DETAIL_SECTIONS) {
      const admin = s.key === "usage" && str(p.usage).trim();
      const v = admin || d[s.key];
      if (asList(v).length) secs.push({ key: s.key, title: t(s.label), body: admin ? `<p>${nl2br(admin)}</p>` : detailBody(v) });
    }
  }
  for (const k of INFO_ORDER) {
    if (d && k === "usage") continue;
    const i = PRODUCT_INFO.find((x) => x.key === k);
    if (i && str(p[k]).trim()) secs.push({ key: k, title: isEn() ? i.labelEn : i.label, body: `<p>${nl2br(p[k])}</p>` });
  }
  return { d, secs };
}

function renderProduct(id) {
  const body = $("#product-body");
  const p = state.productById.get(id);
  if (!p || !companyVisible(state.cidx, p.company, "showStore")) {
    $("#p-title").textContent = t("navProducts");
    $("#p-sub").textContent = "";
    body.innerHTML = state.productsLoaded
      ? `<p class="state-msg">${t("productGone")}</p><a class="btn btn-purple btn-block" href="#/products">${t("backToProducts")}</a>`
      : `<div class="skeleton" style="margin-top:16px"></div>`;
    return;
  }
  const img = safeImage(p.image);
  const offers = offersWithProduct(p);
  $("#p-title").textContent = productName(p);
  $("#p-sub").textContent = [shownCompany(p.company), p.category ? categoryName(p.category) : ""].filter(Boolean).join(" · ");
  const { d: detail, secs } = productSections(p);
  if (body.dataset.pid !== p.id) { body.dataset.pid = p.id; state.reviewStars = 0; }
  body.innerHTML = `
    <div class="panel product-hero">
      ${img ? lazyImg(img, "big", productName(p), 400) : ""}
      <h2>${esc(productName(p))}</h2>
      ${isEn() && p.nameEn && p.name ? `<p class="meta" lang="ar" dir="rtl">${esc(p.name)}</p>` : ""}
      ${companyBadge(p.company, "company center")}
      ${num(p.publicPrice) ? `<p class="pprice big">${t("publicPrice")}: ${money(p.publicPrice)}</p>` : ""}
      ${findBuyableProduct(p.id) ? `<button type="button" class="btn btn-yellow btn-block" style="margin-top:12px" data-add="${esc(productKey(p.id))}"><svg><use href="#i-cart"/></svg>${t("addToCart")}</button>
      ${dealNote()}` : ""}
    </div>
    ${videoButton(p.videos, "product", p.id)}
    ${secs.length ? `
    <div class="panel info-panel pd-panel">
      ${secs.map((s, i) => `
      <details class="pd-sec pd-${s.key}"${i === 0 ? " open" : ""}>
        <summary>${esc(s.title)}</summary>
        <div class="pd-body" dir="auto">${s.body}</div>
      </details>`).join("")}
      ${detail ? `<p class="pd-source">${t("pdSource")}</p>` : ""}
    </div>` : ""}
    <button type="button" class="btn btn-ghost btn-block" style="margin-top:12px" data-ask-product="${esc(p.id)}"><svg><use href="#i-chat"/></svg>${t("askAbout")}</button>
    <div class="reviews-box" data-pid="${esc(p.id)}"></div>
    <h2 class="section-title" style="margin-top:18px">${t("productOffers")} <span class="meta">(${offers.length})</span></h2>
    ${offers.length ? `<div class="offers-list">${offers.map(offerCard).join("")}</div>` : `<p class="state-msg">${t("noProductOffers")}</p>`}
    <p class="health-note">${t("healthNote")}</p>`;
  renderReviews(p.id);
}

const nl2br = (s) => esc(s).replace(/\n/g, "<br>");

// ---------- مراجعات المنتجات ----------
// المراجعة الجديدة بتتبعت «pending» ومبتظهرش لحد غير المشرفين؛ هنا بنعرض «approved» بس
// المنتج: productId = id المنتج. العرض: productId = "offer:" + id العرض
const offerReviewKey = (id) => `offer:${id}`;
const isOfferKey = (key) => key.startsWith("offer:");
function reviewTarget(key) {
  if (isOfferKey(key)) {
    const o = findAvailable(key.slice(6));
    return o ? { name: o.name || offerTitle(o) || "" } : null;
  }
  const p = state.productById.get(key);
  return p ? { name: p.name || "" } : null;
}
const starsHtml = (n, cls = "") => `<span class="stars ${cls}" aria-label="${esc(t("revStarN", { n }))}">${"★".repeat(n)}<span class="off">${"★".repeat(5 - n)}</span></span>`;
const myReviews = () => readJSON(K.reviewed, {});

async function loadReviews(pid) {
  try {
    const { db, collection, getDocs, query, where, limit } = await firestore();
    const snap = await getDocs(query(collection(db, "storeReviews"), where("productId", "==", pid), where("status", "==", "approved"), limit(100)));
    const list = snap.docs.map((d) => d.data())
      .map((r) => ({ stars: Math.min(5, Math.max(1, Math.round(num(r.stars)))), comment: str(r.comment), name: str(r.name), at: toMillis(r.createdAt) }))
      .sort((a, b) => b.at - a.at);
    state.reviews.set(pid, list);
  } catch (e) {
    console.warn("reviews not loaded", e);
    if (!state.reviews.has(pid)) state.reviews.set(pid, []);
  }
  renderReviews(pid);
}

function renderReviews(pid) {
  const box = [...document.querySelectorAll(".reviews-box")].find((b) => b.dataset.pid === pid);
  if (!box) return;
  const list = state.reviews.get(pid);
  if (!list) { box.innerHTML = ""; loadReviews(pid); return; }
  const avg = list.length ? list.reduce((s, r) => s + r.stars, 0) / list.length : 0;
  const mine = myReviews()[pid];
  const fmtDay = (ms) => ms ? new Date(ms).toLocaleDateString(isEn() ? "en-GB" : "ar-EG", { day: "numeric", month: "short", year: "numeric" }) : "";
  // لو الصفحة اترسمت تاني (تحميل البيانات أو تغيير اللغة) منضيّعش اللي العميل كتبه
  const old = box.querySelector(".rev-form");
  const kept = old && old.dataset.review === pid
    ? { open: old.closest("details").open, name: old.elements.name.value, comment: old.elements.comment.value } : null;
  box.innerHTML = `
    <div class="panel prod-reviews">
      <div class="rev-head">
        <h2 class="section-title" style="margin:0">${t("revTitle")}</h2>
        ${list.length ? `<div class="rev-avg"><b>${avg.toLocaleString(isEn() ? "en-US" : "ar-EG", { maximumFractionDigits: 1 })}</b>${starsHtml(Math.round(avg))}<span class="meta">${esc(t("revCount", { n: list.length.toLocaleString(isEn() ? "en-US" : "ar-EG") }))}</span></div>` : ""}
      </div>
      ${list.length ? `<ul class="rev-list">${list.map((r) => `
        <li><div class="rev-meta">${starsHtml(r.stars, "sm")}<b>${esc(r.name || t("revAnon"))}</b><span class="meta">${esc(fmtDay(r.at))}</span></div>
        ${r.comment ? `<p dir="auto">${nl2br(r.comment)}</p>` : ""}</li>`).join("")}</ul>`
        : `<p class="meta">${t(isOfferKey(pid) ? "revNoneOffer" : "revNone")}</p>`}
      ${mine ? `<p class="rev-pending">${t("revPendingMine")}</p>` : `
      <details class="pd-sec rev-form-wrap">
        <summary>${t(isOfferKey(pid) ? "revWriteOffer" : "revWrite")}</summary>
        <form class="form-grid rev-form" data-review="${esc(pid)}" autocomplete="off">
          <div class="field"><label>${t("revStars")}</label>
            <div class="star-pick" role="radiogroup" aria-label="${esc(t("revStars"))}">
              ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="${state.reviewStars === n}" data-star="${n}" class="${n <= state.reviewStars ? "on" : ""}" aria-label="${esc(t("revStarN", { n }))}">★</button>`).join("")}
            </div>
          </div>
          <div class="field"><label for="rev-name${isOfferKey(pid) ? "-o" : ""}">${t("revName")}</label><input id="rev-name${isOfferKey(pid) ? "-o" : ""}" name="name" class="input" maxlength="60" value="${esc(getCustomer().name)}"></div>
          <div class="field"><label for="rev-comment${isOfferKey(pid) ? "-o" : ""}">${t("revComment")}</label><textarea id="rev-comment${isOfferKey(pid) ? "-o" : ""}" name="comment" class="textarea" maxlength="1000" placeholder="${esc(t(isOfferKey(pid) ? "revCommentPhOffer" : "revCommentPh"))}"></textarea></div>
          <button type="submit" class="btn btn-purple btn-block">${t("revSend")}</button>
        </form>
      </details>`}
    </div>`;
  const form = box.querySelector(".rev-form");
  if (kept && form) {
    form.closest("details").open = kept.open;
    form.elements.name.value = kept.name;
    form.elements.comment.value = kept.comment;
  }
}

async function submitReview(form) {
  const pid = form.dataset.review;
  const p = reviewTarget(pid);
  if (!p) return;
  if (!state.reviewStars) { toast(t("revPickStars")); return; }
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  const name = str(form.elements.name.value).slice(0, 60);
  const comment = str(form.elements.comment.value).slice(0, 1000);
  try {
    const { db, collection, addDoc, serverTimestamp } = await firestore();
    await addDoc(collection(db, "storeReviews"), {
      productId: pid, productName: String(p.name || "").slice(0, 200), stars: state.reviewStars,
      comment, name, customerId: getCustomer().id, lang: isEn() ? "en" : "ar",
      status: "pending", createdAt: serverTimestamp()
    });
    writeJSON(K.reviewed, { ...myReviews(), [pid]: Date.now() });
    state.reviewStars = 0;
    toast(t("revThanks"));
    renderReviews(pid);
  } catch (e) {
    console.warn("review not sent", e);
    toast(t("revError"));
    btn.disabled = false;
  }
}

// ---------- السلة والطلب ----------
const draft = { name: null, phone: null, governorate: null, address: null, notes: "" };
function readCartForm() {
  const box = $("#cart-body");
  if (!$("#c-name", box)) return;
  draft.name = $("#c-name", box).value;
  draft.phone = $("#c-phone", box).value;
  draft.governorate = $("#c-gov", box).value;
  draft.address = $("#c-address", box).value;
  draft.notes = $("#c-notes", box).value;
}

function shipBox(ship) {
  const s = state.settings;
  let hint = "";
  if (ship.free) {
    hint = `<p class="ship-note free">🎉 ${t(ship.byOffer ? "freeByOffer" : "freeByTotal")}</p>`;
    if (!ship.byOffer) hint += `<p class="ship-why">${esc(t(ship.discount > 0 ? "freeWhyDeal" : "freeWhy", { x: money(ship.shipBase), min: money(s.freeThreshold) }))}</p>`;
  }
  else if (ship.remaining > 0) {
    const pct = Math.round(Math.min(1, ship.shipBase / s.freeThreshold) * 100);
    hint = `<p class="ship-note">🚚 ${esc(t("freeRemaining", { x: money(ship.remaining) }))}</p>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`;
  }
  return `
    <div class="panel">
      ${ship.discount > 0 ? `
      <div class="sum-row"><span>${t("beforeDiscount")}</span><b>${money(ship.gross)}</b></div>
      <div class="sum-row deal-row"><span>🎁 ${t("productDealRow", { n: PRODUCT_DEAL_PCT })}</span><b>−${money(ship.discount)}</b></div>` : ""}
      <div class="sum-row"><span>${t("subtotal")}</span><b>${money(ship.subtotal)}</b></div>
      <div class="sum-row"><span>${t("shipping")}</span><b>${ship.shipping > 0 ? money(ship.shipping) : `<span class="free-text">${t("free")}</span>`}</b></div>
      <div class="grand"><span>${t("total")}</span><span>${money(ship.total)}</span></div>
      ${hint}
      <p class="cod-note"><svg><use href="#i-cash"/></svg>${t("cod")}</p>
    </div>`;
}

function renderCart() {
  const body = $("#cart-body");
  readCartForm();
  if (!state.loaded) { body.innerHTML = `<div class="skeleton" style="margin-top:16px"></div>`; return; }
  const lines = cartLines();
  if (!lines.length) {
    body.innerHTML = `
      <div class="panel state-msg">
        <svg width="56" height="56" style="color:var(--purple)"><use href="#i-cart"/></svg>
        <p style="margin:8px 0 14px">${t("cartEmpty")}</p>
        <a class="btn btn-purple btn-block" href="#/">${t("seeOffers")}</a>
      </div>`;
    return;
  }
  const c = getCustomer();
  const v = (k) => draft[k] ?? c[k] ?? "";
  const gov = v("governorate");
  const ship = calcShipping(lines, state.settings);
  body.innerHTML = `
    <div class="panel">
      ${ship.productQty > 0 ? `<p class="deal-note${ship.productDeal ? " on" : ""}">🎁 ${esc(ship.productDeal ? t("productDealOn", { n: PRODUCT_DEAL_PCT }) : t("productDealMore", { n: PRODUCT_DEAL_MIN - ship.productQty, pct: PRODUCT_DEAL_PCT }))}</p>` : ""}
      ${lines.map((l) => {
        const img = l.image;
        const deal = l.kind === "product" && ship.productDeal;
        const unit = deal ? productDealPrice(l.unitPrice) : l.unitPrice;
        const old = deal ? l.unitPrice : l.unitPublic;
        return `
        <div class="cart-item">
          <div class="top">
            ${img ? lazyImg(img, "thumb", "", 56) : ""}
            <div class="info">
              <b>${esc(l.title)}</b>
              <div class="meta">${esc([shownCompany(l.company), t("perUnit", { x: money(unit) })].filter(Boolean).join(" · "))}${old > unit ? ` <s>${money(old)}</s>` : ""}</div>
              ${l.kind === "product" ? `<span class="badge">${t("singlePiece")}</span>` : ""}
              ${deal ? `<span class="badge badge-hot">−${PRODUCT_DEAL_PCT}%</span>` : ""}
              ${l.freeShipping ? `<span class="badge badge-free">🚚 ${t("freeShipping")}</span>` : ""}
            </div>
            <button type="button" class="remove-btn" data-remove="${esc(l.id)}">${t("remove")}</button>
          </div>
          <div class="line">
            <div class="stepper sm">
              <button type="button" data-cart-step="1" data-id="${esc(l.id)}" aria-label="${esc(t("increase"))}">+</button>
              <output>${l.qty}</output>
              <button type="button" data-cart-step="-1" data-id="${esc(l.id)}" aria-label="${esc(t("decrease"))}">−</button>
            </div>
            <span class="price-new" style="font-size:20px">${deal ? `<s class="price-old" style="font-size:14px">${money(l.qty * l.unitPrice)}</s> ` : ""}${money(l.qty * unit)}</span>
          </div>
        </div>`;
      }).join("")}
    </div>
    ${shipBox(ship)}
    <form class="panel form-grid" id="order-form" novalidate>
      <h2 class="section-title" style="margin:0">${t("yourInfo")}</h2>
      <div class="field"><label for="c-name">${t("fName")} *</label><input id="c-name" class="input" maxlength="100" autocomplete="name" value="${esc(v("name"))}"></div>
      <div class="field"><label for="c-phone">${t("fPhone")} *</label><input id="c-phone" class="input" type="tel" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="01xxxxxxxxx" value="${esc(v("phone"))}"></div>
      <div class="field"><label for="c-gov">${t("fGov")} *</label>
        <select id="c-gov" class="select">
          <option value="">${t("fGovPick")}</option>
          ${GOVERNORATES.map((g) => `<option value="${esc(g)}"${g === gov ? " selected" : ""}>${esc(govName(g))}</option>`).join("")}
        </select>
      </div>
      <div class="field"><label for="c-address">${t("fAddress")} *</label><textarea id="c-address" class="textarea" rows="2" maxlength="300" autocomplete="street-address" placeholder="${esc(t("fAddressPh"))}">${esc(v("address"))}</textarea></div>
      <div class="field"><label for="c-notes">${t("fNotes")}</label><textarea id="c-notes" class="textarea" rows="2" maxlength="500" placeholder="${esc(t("fNotesPh"))}">${esc(draft.notes || "")}</textarea></div>
      <p class="error" id="order-error" hidden></p>
      <button type="submit" class="btn btn-green btn-block"><svg><use href="#i-wa"/></svg>${t("orderWa")}</button>
    </form>`;
}

function updateCartBadge() {
  const n = cartCount();
  const el = $("#cart-count");
  el.hidden = n === 0;
  el.textContent = n > 99 ? "99+" : n;
}

function openWhatsApp(text) {
  const a = document.createElement("a");
  a.href = `https://wa.me/${waNumber(state.settings.whatsapp)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  a.target = "_blank"; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}
const waHref = (text) => `https://wa.me/${waNumber(state.settings.whatsapp)}${text ? `?text=${encodeURIComponent(text)}` : ""}`;

function submitOrder(form) {
  readCartForm();
  const err = $("#order-error", form);
  const fail = (key, field) => { err.hidden = false; err.textContent = t(key); if (field) $(field, form).focus(); };
  err.hidden = true;
  const lines = cartLines();
  if (!lines.length) { toast(t("unavailable")); renderCart(); return; }
  const customer = {
    name: String(draft.name || "").trim().replace(/\s+/g, " ").slice(0, 100),
    phone: cleanEgPhone(draft.phone),
    governorate: String(draft.governorate || ""),
    address: String(draft.address || "").trim().slice(0, 300),
    notes: String(draft.notes || "").trim().slice(0, 500)
  };
  if (!customer.name) return fail("errName", "#c-name");
  if (!EG_PHONE_RE.test(customer.phone)) return fail("errPhone", "#c-phone");
  if (!GOVERNORATES.includes(customer.governorate)) return fail("errGov", "#c-gov");
  if (customer.address.length < 5) return fail("errAddress", "#c-address");

  const ship = calcShipping(lines, state.settings);
  const orderId = randomId(20);
  const code = orderId.slice(0, 6).toUpperCase();
  const msgLines = lines.map((l) => ({ name: l.name, company: multiCompany ? l.company : "", qty: l.qty, unitPrice: l.unitPrice, kind: l.kind }));
  // واتساب الأول (لازم في نفس الضغطة)، وبعدين نسجّل الطلب
  openWhatsApp(buildStoreMessage(customer, msgLines, ship, code));
  saveCustomer(customer);
  saveOrder(orderId, customer, lines, ship);
  writeJSON(K.last, { orderId, items: lines.map((l) => ({ id: l.id, qty: l.qty })), at: Date.now() });
  rememberOrder(orderId);
  saveCart([]);
  draft.notes = "";
  renderCart();
  openModal(`
    <div class="thanks">
      <div class="heart">🛍️</div>
      <p>${t("thanks")}</p>
      <p class="meta">${esc(t("orderCode", { code }))}</p>
      <button type="button" class="btn btn-purple btn-block" data-close>${t("ok")}</button>
      <a class="btn btn-ghost btn-block" href="#/orders" data-close style="margin-top:8px">${t("trackOrder")}</a>
    </div>`);
}

function saveOrder(orderId, customer, lines, ship) {
  const cid = getCustomer().id;
  firestore().then(({ db, doc, setDoc, serverTimestamp }) => setDoc(doc(db, "consumerOrders", orderId), {
    customerId: cid,
    name: customer.name, phone: customer.phone, governorate: customer.governorate,
    address: customer.address, notes: customer.notes,
    items: lines.slice(0, 50).map((l) => l.kind === "product"
      ? { productId: l.product.id, name: l.name, company: l.company, qty: l.qty, unitPrice: l.unitPrice, unitPublic: l.unitPublic, freeShipping: false }
      : { offerId: l.id, name: l.name, company: l.company, qty: l.qty, unitPrice: l.unitPrice, unitPublic: l.unitPublic, freeShipping: l.freeShipping }),
    companies: [...new Set(lines.map((l) => l.company).filter(Boolean))].slice(0, 20),
    itemsCount: lines.reduce((s, l) => s + l.qty, 0),
    subtotal: ship.subtotal, shipping: ship.shipping, total: ship.total,
    ...(ship.discount > 0 ? { discount: ship.discount } : {}),
    status: "جديد", createdAt: serverTimestamp(), lang: isEn() ? "en" : "ar"
  })).catch((e) => console.warn("order not saved", e));
}

// ---------- المتابعة الشهرية ----------
// الأدمن لما تخلّي الطلب «اتسلّم» بتكتب storeFollowups/{customerId}، وبعد 30 يوم بنسأل العميل
async function checkFollowup() {
  const cid = getCustomer().id;
  try {
    const { db, doc, getDoc } = await firestore();
    const snap = await getDoc(doc(db, "storeFollowups", cid));
    if (!snap.exists() || snap.metadata.fromCache) return;
    const d = snap.data();
    const at = toMillis(d.deliveredAt);
    if (!at || Date.now() - at < FOLLOWUP_DAYS * DAY || store.get(K.followSeen) === d.orderId) return;
    state.followup = { orderId: String(d.orderId || ""), items: Array.isArray(d.items) ? d.items : [] };
    showFollowup();
  } catch (e) { console.warn("followup", e.message || e); }
}

function showFollowup() {
  const f = state.followup;
  if (!f || $(".followup-modal")) return;
  const names = f.items.map((it) => { const o = findAvailable(it.offerId); return o ? offerTitle(o) : it.name; }).filter(Boolean);
  const m = openModal(`
    <div class="thanks followup-modal">
      <div class="heart">💚</div>
      <h2>${t("followTitle")}</h2>
      ${names.length ? `<p class="meta">${esc(names.join(isEn() ? ", " : "، "))}</p>` : ""}
      <button type="button" class="btn btn-green btn-block" data-follow-reorder>🔁 ${t("followReorder")}</button>
      <button type="button" class="btn btn-ghost btn-block" data-close style="margin-top:8px">${t("followNo")}</button>
    </div>`);
  m.addEventListener("click", (e) => {
    if (e.target === m || e.target.closest("[data-close]")) store.set(K.followSeen, f.orderId);
  });
}

function followupReorder() {
  const f = state.followup;
  if (!f) return;
  store.set(K.followSeen, f.orderId);
  $(".followup-modal")?.closest(".modal")?.remove();
  let added = 0;
  for (const it of f.items) {
    if (it && typeof it.offerId === "string" && findCartable(it.offerId)) { addToCart(it.offerId, clampQty(it.qty)); added++; }
  }
  if (!added) { toast(t("reorderNone")); return; }
  toast(added < f.items.length ? t("reorderPartial") : t("reorderAdded"));
  location.hash = "#/cart";
}

// ---------- طلباتي ----------
// الطلبات بتتحفظ IDs على الموبايل؛ كل طلب بنجيبه من Firestore بالـ ID بتاعه (get بس، القواعد بتمنع list)
const ORDER_ID_RE = /^[A-Za-z0-9]{10,40}$/;
function myOrderIds() {
  const ids = readJSON(K.orders, []);
  const list = Array.isArray(ids) ? ids.filter((x) => typeof x === "string" && ORDER_ID_RE.test(x)) : [];
  // الطلبات اللي اتعملت قبل «طلباتي»: آخر طلب بس كان محفوظ
  const last = readJSON(K.last, null);
  if (last && ORDER_ID_RE.test(String(last.orderId || "")) && !list.includes(last.orderId)) list.push(last.orderId);
  return list;
}
function rememberOrder(id) {
  const list = myOrderIds().filter((x) => x !== id);
  list.unshift(id);
  writeJSON(K.orders, list.slice(0, 50));
  state.myOrders = null;
}

async function loadMyOrders() {
  const ids = myOrderIds();
  const { db, doc, getDoc } = await firestore();
  const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, "consumerOrders", id)).catch(() => null)));
  return snaps.filter((s) => s && s.exists()).map((s) => {
    const d = s.data();
    return { id: s.id, ...d, createdMs: toMillis(d.createdAt) || Date.now(), deliveredMs: toMillis(d.deliveredAt), statusMs: toMillis(d.statusAt) };
  }).sort((a, b) => b.createdMs - a.createdMs);
}

let ordersLoading = null;
async function renderOrders(force = false) {
  const body = $("#orders-body");
  if (!myOrderIds().length) {
    body.innerHTML = `
      <div class="panel state-msg">
        <svg width="56" height="56" style="color:var(--purple)"><use href="#i-box"/></svg>
        <p style="margin:8px 0 14px">${t("noOrders")}</p>
        <a class="btn btn-purple btn-block" href="#/">${t("seeOffers")}</a>
      </div>`;
    return;
  }
  if (state.myOrders && !force) { body.innerHTML = state.myOrders.map(myOrderCard).join("") || `<p class="state-msg">${t("noOrders")}</p>`; }
  else if (!state.myOrders) body.innerHTML = `<div class="skeleton" style="margin-top:16px"></div>`;
  if (ordersLoading) return;
  ordersLoading = loadMyOrders()
    .then((list) => { state.myOrders = list; })
    .catch((e) => { console.warn("orders", e); if (!state.myOrders) body.innerHTML = `<div class="panel state-msg"><p>${t("ordersError")}</p><button type="button" class="btn btn-purple" data-orders-retry>${t("retry")}</button></div>`; })
    .finally(() => {
      ordersLoading = null;
      if (state.myOrders && currentRoute().name === "orders") body.innerHTML = state.myOrders.map(myOrderCard).join("") || `<p class="state-msg">${t("noOrders")}</p>`;
    });
}

const STAGES = ["received", "shipped", "delivered"];
const fmtDay = (ms) => ms ? new Date(ms).toLocaleDateString(isEn() ? "en-GB" : "ar-EG", { day: "numeric", month: "short", year: "numeric" }) : "";

function myOrderCard(o) {
  const stage = customerStage(o.status);
  const cancelled = stage === "cancelled";
  const at = STAGES.indexOf(stage);
  const items = (o.items || []).map((it) => {
    const key = cartKeyOf(it);
    const found = findCartable(key);
    const title = found ? (isProductKey(key) ? productName(found) : offerTitle(found)) : it.name;
    return `<li>${esc(title)} <span class="meta">× ${num(it.qty)}</span></li>`;
  }).join("");
  const steps = STAGES.map((s, i) => `
    <li class="${!cancelled && i <= at ? "done" : ""}${!cancelled && i === at ? " current" : ""}">
      <span class="dot">${!cancelled && i <= at ? "✓" : i + 1}</span><span>${t("st_" + s)}</span>
    </li>`).join("");
  const busy = state.myOrdersBusy.has(o.id);
  return `
  <article class="order-card my-order st-${cancelled ? "cancel" : { received: "new", shipped: "shipped", delivered: "done" }[stage]}">
    <div class="order-head">
      <div class="grow"><b>${esc(t("orderCode", { code: o.id.slice(0, 6).toUpperCase() }))}</b>
        <div class="meta">🕒 ${esc(fmtDay(o.createdMs))}</div></div>
      <span class="status-pill">${esc(t("st_" + stage))}</span>
    </div>
    ${cancelled ? `<p class="meta">${t("cancelledNote")}</p>` : `<ol class="order-track">${steps}</ol>`}
    <ul class="order-items">${items}</ul>
    <div class="order-foot"><span>${t("total")}</span><b class="price-new">${money(o.total)}</b></div>
    ${stage === "shipped" ? `
      <p class="meta">${t("shippedNote")}</p>
      <button type="button" class="btn btn-green btn-block" data-received="${esc(o.id)}"${busy ? " disabled" : ""}>📦 ${t("iReceived")}</button>` : ""}
    ${stage === "delivered" && o.deliveredMs ? `<p class="meta">✅ ${esc(t("deliveredOn", { date: fmtDay(o.deliveredMs) }))}</p>` : ""}
  </article>`;
}

async function markReceived(id) {
  const o = (state.myOrders || []).find((x) => x.id === id);
  if (!o || state.myOrdersBusy.has(id) || !confirm(t("receivedConfirm"))) return;
  state.myOrdersBusy.add(id);
  renderOrders(true);
  try {
    const { db } = await firestore();
    await customerReceived(db, o);
    o.status = "اتسلّم"; o.deliveredMs = Date.now(); o.receivedBy = "customer";
    toast(t("receivedThanks"));
  } catch (e) {
    console.warn("received", e);
    toast(t("receivedFail"));
  } finally {
    state.myOrdersBusy.delete(id);
    state.myOrders = null;
    renderOrders();
  }
}

// ---------- إعادة الطلب من إشعار التذكير: #/reorder/offerId:qty,offerId:qty ----------
function applyReorder() {
  const raw = state.pendingReorder;
  if (raw == null || !state.loaded) return;
  state.pendingReorder = null;
  const items = decodeURIComponent(raw).split(",").map((p) => p.split(":"))
    .filter(([id]) => /^(p-)?[A-Za-z0-9]{1,64}$/.test(id || "")).slice(0, 30)
    .map(([id, q]) => ({ id, qty: clampQty(Number(q) || 1) }));
  let added = 0;
  for (const it of items) if (findCartable(it.id)) { addToCart(it.id, it.qty); added++; }
  if (!items.length) return;
  if (!added) toast(t("reorderNone"));
  else toast(added < items.length ? t("reorderPartial") : t("reorderAdded"));
  if (currentRoute().name === "cart") renderCart();
}

// OneSignal: نربط الاشتراك بالعميل (external_id = sha256 من كوده) عشان إشعار إعادة الطلب يوصله هو بس
async function linkPushUser() {
  try {
    const pid = await pushIdFor(getCustomer().id);
    (window.OneSignalDeferred = window.OneSignalDeferred || []).push(async (OneSignal) => {
      try { if (OneSignal.User?.externalId !== pid) await OneSignal.login(pid); }
      catch (e) { console.warn("OneSignal login", e); }
    });
  } catch (e) { console.warn("push link", e); }
}

// ---------- المساعد ----------
function assistantFaqs() {
  const list = state.faqs && state.faqs.length ? state.faqs : STARTER_FAQ.map((f, i) => ({
    ...f, id: "s" + i, product: "عام", company: "",
    // وضع الشركة الواحدة: إجابة «المنتجات أصلية؟» بتقول إنها من باريشيا فارما مباشرةً
    ...(!multiCompany && f.question === "المنتجات أصلية؟" ? { answer: SINGLE_ORIGINAL_ANSWER } : {})
  }));
  return list.filter((f) => !f.company || companyVisible(state.cidx, f.company, "showStore"));
}

function botGreeting() {
  return { from: "bot", html: esc(t("chatHello")) };
}

function renderChat() {
  if (!state.chat.length) {
    state.chat.push(botGreeting());
    const general = askAssistant("", assistantFaqs(), []).suggestions;
    state.chatSuggestions = [...BUILTIN_QS, ...general.filter((q) => !BUILTIN_QS.includes(q))];
  }
  const log = $("#chat-log");
  log.innerHTML = state.chat.map((m) => `<div class="msg ${m.from}"><div class="bubble" dir="auto">${m.html}</div></div>`).join("");
  $("#chat-suggestions").innerHTML = state.chatSuggestions.map((q) =>
    `<button type="button" class="chip suggest-chip" data-ask="${esc(q)}">${esc(q)}</button>`).join("");
  requestAnimationFrame(() => { log.lastElementChild?.scrollIntoView({ block: "end", behavior: "smooth" }); });
}

// المساعد بيرد على أسئلة المنتج (هو إيه، مكوناته، فوايده، طريقة استخدامه) من product-details.js
// مفيش تحذيرات لكل منتج: أسئلة الحمل والرضاعة والأمراض المزمنة ليها رد عام واحد (CARE_TEXT) ومش بتتقترح
const CARE_TEXT = "منتجاتنا معمولة علشان تدعمك وتدلّعك 🤍 وأثناء الحمل والرضاعة، أو لو عندك مرض مزمن وبتاخدي علاج ليه، يكون الاستخدام تحت إشراف الدكتور. صحتك تهمنا.";
const CARE_WORDS = ["تحذير", "تحذيرات", "اضرار", "ضرر", "اعراض", "جانبيه", "ممنوع", "مينفعش", "ميستخدمش", "ميستخدموش", "حامل", "حمل",
  "رضاعه", "مرضعه", "امان", "امن", "خطر", "حساسيه", "مزمن", "مرضي", "مريض", "مريضه", "warning", "warnings", "side", "safe", "pregnant"];
const DETAIL_INTENTS = [
  { key: "care", label: "الاستخدام بأمان", hidden: true, words: CARE_WORDS },
  { key: "ingredients", label: "المكونات الأساسية", q: (n) => `مكونات ${n} إيه؟`,
    words: ["مكونات", "مكون", "تركيبه", "محتوي", "يحتوي", "بيحتوي", "ingredients", "ingredient", "contains"] },
  { key: "usage", label: "طريقة الاستخدام", q: (n) => `طريقة استخدام ${n}؟`,
    words: PRODUCT_INFO.find((i) => i.key === "usage").words },
  { key: "benefits", label: "الفوايد", q: (n) => `فوايد ${n} إيه؟`,
    words: ["فايده", "فايدته", "فايدتها", "فوايد", "بيعمل", "يعمل", "مفيد", "بيفيد", "يفيد", "نتيجه", "نتايج", "benefits", "benefit"] }
];
const tokHit = (u, k) => u === k || (k.length >= 3 && u.length >= 3 && (u.startsWith(k) || k.startsWith(u)));
const bullets = (v) => asList(v).map((x) => (asList(v).length > 1 ? `• ${x}` : x)).join("\n");

function findDetail(text) {
  const nt = ` ${normAr(text)} `, toks = arTokens(text);
  // بس المنتجات اللي ظاهرة في المتجر، وأسماءها في Firestore كمان (زي «توربوسيتا تفاح»)
  const shown = new Map();
  const cands = [...DETAIL_ALIASES];
  for (const p of visibleProducts()) {
    const d = productDetail(p);
    if (!d) continue;
    if (!shown.has(d)) shown.set(d, p);
    for (const n of [p.name, p.nameEn]) if (normAr(n)) cands.push({ d, norm: normAr(n), toks: arTokens(n) });
  }
  let best = null, bestLen = 0;
  for (const a of cands) {
    if (!shown.has(a.d)) continue;
    const hit = nt.includes(` ${a.norm} `) || (a.toks.length > 0 && a.toks.every((k) => toks.some((u) => tokHit(u, k))));
    if (hit && a.norm.length > bestLen) { best = a.d; bestLen = a.norm.length; }
  }
  return best ? { d: best, p: shown.get(best) } : null;
}

function detailAnswer(text) {
  const m = findDetail(text);
  if (!m) return null;
  const { d, p } = m;
  const toks = arTokens(text);
  const shown = DETAIL_INTENTS.filter((i) => !i.hidden);
  if (isResultsQ(text)) {
    return {
      intent: "results",
      answer: { text: resultsText(d), title: `${RESULTS_LABEL}: ${d.name}`, company: p.company || "", product: d.name },
      suggestions: shown.map((i) => i.q(d.name))
    };
  }
  const intent = DETAIL_INTENTS.find((i) => i.words.some((w) => toks.some((u) => tokHit(u, w))));
  let body;
  if (intent?.key === "care") body = CARE_TEXT;
  else if (intent) body = (intent.key === "usage" && str(p.usage).trim()) || bullets(d[intent.key]);
  else body = `${d.what}\n\n▪️ الفوايد:\n${bullets(d.benefits)}`;
  const suggestions = shown.filter((i) => i !== intent).map((i) => i.q(d.name));
  return {
    intent: intent?.key || "",
    answer: { text: body, title: intent ? `${intent.label}: ${d.name}` : d.name, company: p.company || "", product: d.name },
    suggestions
  };
}

// ---------- أسئلة ثابتة في المساعد: النتيجة، نظام الأكل، العروض حسب الهدف ----------
const RESULTS_LABEL = "هحس بالنتيجة إمتى";
const Q_RESULTS = "هحس بالنتيجة إمتى؟";
const Q_DIET = "محتاجة نظام أكل؟";
const Q_GOALS = "إيه العروض المتاحة حسب الهدف؟";
const BUILTIN_QS = [Q_GOALS, Q_RESULTS, Q_DIET];
const DIET_WA = "01288237454";
const COURSE_TIP = "النتيجة بتختلف من حد للتاني حسب طبيعة الجسم، بس السر الحقيقي في الاستمرار 🤍 كمّلي الكورس كامل بانتظام، وكل يوم بتهتمي فيه بنفسك بيقرّبك من النتيجة اللي تستاهليها.";

// كل كلمة ومعاها نفسها من غير «ال / بال / لل / ل / ب / و» في أولها
const PREFIXES = ["وبال", "وال", "بال", "فال", "كال", "لل", "ال", "ل", "ب", "و"];
const words = (text) => normAr(text).split(" ").filter(Boolean)
  .flatMap((w) => [w, ...PREFIXES.filter((p) => w.startsWith(p) && w.length - p.length >= 3).map((p) => w.slice(p.length))]);
const hasAny = (text, list) => {
  const nt = ` ${normAr(text)} `, ws = words(text);
  return list.some((k) => (k.includes(" ") ? nt.includes(` ${k} `) : ws.some((w) => w === k || (k.length >= 3 && w.startsWith(k)))));
};
// لازم سؤال عن «إمتى / قد إيه» + كلمة عن النتيجة أو الإحساس بيها
const RESULT_TIME = ["امتي", "قد ايه", "قد اي", "مده", "كام يوم", "كام اسبوع", "كام شهر", "كام اسابيع", "how long", "when"];
const RESULT_WORDS = ["نتيجه", "بنتيجه", "بالنتيجه", "النتيجه", "نتايج", "النتايج", "نتائج", "النتائج", "مفعول", "مفعوله", "مفعولها", "فرق", "بفرق", "تحسن",
  "احس", "هحس", "تحسي", "هتحسي", "حتحسي", "هتحس", "الاحظ", "هلاحظ", "تلاحظي", "هتلاحظي", "يبان", "هيبان", "تبان", "هتبان", "يظهر", "هيظهر", "تظهر", "هتظهر",
  "result", "results", "work", "works"];
const isResultsQ = (text) => normAr(text) === normAr(Q_RESULTS) || (hasAny(text, RESULT_TIME) && hasAny(text, RESULT_WORDS));
const DIET_WORDS = ["رجيم", "دايت", "diet", "نظام اكل", "نظام غذائي", "نظام للاكل", "نظام", "اكل ايه", "اكل اي", "اكلي ايه", "باكل ايه", "اكل صحي"];
const isDietQ = (text) => normAr(text) === normAr(Q_DIET) || hasAny(text, DIET_WORDS);

function resultsText(d) {
  if (d && str(d.results)) return `${d.results}

${COURSE_TIP}`;
  if (d) return `وصف ${d.name} على موقع الشركة مذكرش مدة معيّنة للنتيجة.
${COURSE_TIP}`;
  return `${COURSE_TIP}
ولو كتبتيلي اسم المنتج، أقولك لو وصفه على موقع الشركة ذكر مدة معيّنة.`;
}

const DIET_TEXT = "الجمال الحقيقي بيبدأ من جوّه 🤍 ومش لازم نظام صعب، شوية عادات صحية بسيطة بتحمي جسمك ومناعتك وبتفرق كتير:\n" +
  "• اشربي مية كفاية طول اليوم.\n" +
  "• خلّي وجباتك متوازنة: بروتين وخضار وفاكهة، ونشويات باعتدال.\n" +
  "• خلّي السكريات والمقليات والمشروبات المحلّاة على الخفيف.\n" +
  "• اتحرّكي كل يوم، ولو مشي نص ساعة.\n" +
  "• ادّي جسمك حقه في النوم.\n" +
  "• وكمّلي على فيتاميناتك ومكمّلاتك بانتظام.\n\n" +
  `ولو حابة متابعة ونصايح تناسبك إنتي، كلّمينا واتساب على ${DIET_WA} 💬`;

// كل هدف: كلمات بتدوّر في اسم العرض وقسمه، أو منتجات بتحدده
const GOALS = [
  { key: "hair", label: "الشعر", words: ["شعر", "hair", "تساقط", "صلع", "فراغات"],
    test: (o, h) => /شعر|hair/.test(h.title) || (/شعر/.test(h.cat) && /لوشن الشعر|سيرم الشعر|شامبو|ليف ان|هيرسكينو/.test(h.items)) },
  { key: "skin", label: "البشرة", words: ["بشره", "بشرت", "skin", "تفتيح", "تصبغات", "بقع"],
    test: (o, h) => /بشره|skin/.test(h.title + " " + h.cat) && /غسول الوجه|سيرم الوجه|كريم التفتيح|مرطب|صن سكرين|رول اون/.test(h.items) },
  { key: "loss", label: "التخسيس", words: ["تخسيس", "اخس", "خسس", "تنحيف", "حرق", "رشاقه", "سمنه", "slim", "slimming", "weight loss"],
    test: (o, h) => !GAIN_RE.test(h.all) && (/تخسيس|حرق|رشاقه|قوام/.test(h.title) || /فات بوم|انسويست|ستيفيا/.test(h.items) || (/وزن/.test(h.cat) && /فيرمنج/.test(h.items))) },
  { key: "gain", label: "زيادة الوزن", words: ["زياده الوزن", "زياده وزن", "تخن", "اتخن", "تسمين", "نحافه", "نحيفه", "رفيعه", "weight gain", "gain"],
    test: (o, h) => GAIN_RE.test(h.all) },
  { key: "immunity", label: "المناعة", words: ["مناعه", "immunity", "immune", "دور برد"],
    test: (o, h) => /مناعه/.test(h.title) || /سينويست/.test(h.items) || (h.list.length > 0 && h.list.every((n) => /اوركينتا|سينويست|نادو ايست/.test(n))) }
];
const GAIN_RE = /زياده الوزن|نحافه|فتح الشهيه|داجو ايست/;
const OFFER_WORDS = ["عرض", "عروض", "العروض", "بالعروض", "اوفر", "اوفرات", "offer", "offers", "كورس", "كورسات"];

function goalHay(o) {
  const list = (o.products || []).map((it) => normAr(it.name)).filter(Boolean);
  const title = normAr(o.name), cat = normAr(o.category), items = list.join(" | ");
  return { list, title, cat, items, all: `${title} | ${items}` };
}
const goalButtons = () => `<div class="goal-btns">${GOALS.map((g) =>
  `<button type="button" class="chip suggest-chip" data-goal="${g.key}">${esc(g.label)}</button>`).join("")}</div>`;

async function showGoalOffers(key, asked = "") {
  const g = GOALS.find((x) => x.key === key);
  if (!g) return;
  state.chat.push({ from: "user", html: esc(asked || `عروض ${g.label}`) });
  const msg = { from: "bot", html: esc("ثواني وأجيبلك أحدث العروض 🤍") };
  state.chat.push(msg);
  renderChat();
  try { await refreshOffers(); } catch (e) { console.warn("offers refresh failed, using saved copy", e); }
  const list = visibleOffers().filter((o) => g.test(o, goalHay(o)));
  msg.html = list.length
    ? `<b>${esc(`عروض ${g.label} المتاحة دلوقتي (${list.length})`)}</b><ul class="goal-offers">${list.map((o) => {
        const tt = calcTotals(o.products);
        return `<li><a href="#/offer/${encodeURIComponent(o.id)}">${esc(offerTitle(o))}</a>
          <span class="goal-price"><b>${esc(money(tt.totalOffer))}</b>${tt.totalPublic > tt.totalOffer ? ` <s>${esc(money(tt.totalPublic))}</s>` : ""}</span></li>`;
      }).join("")}</ul>${esc("اضغطي على اسم العرض تشوفي تفاصيله وتضيفيه للسلة. استثمري في نفسك، إنتي تستاهلي 🤍")}`
    : `${esc(`مفيش عروض ${g.label} متاحة دلوقتي، بس عروض جديدة بتنزل على طول 🤍 تقدري تشوفي باقي العروض أو تكلّمينا واتساب.`)}`;
  state.chatSuggestions = [Q_GOALS, ...BUILTIN_QS.filter((q) => q !== Q_GOALS)];
  renderChat();
}

// بيرجّع { html, suggestions } أو null
function builtinAnswer(q, pd, res) {
  const nq = normAr(q);
  const others = (cur) => [...BUILTIN_QS.filter((x) => x !== cur), ...res.suggestions.filter((x) => !BUILTIN_QS.includes(x))].slice(0, 4);
  const exact = BUILTIN_QS.find((x) => normAr(x) === nq);
  const named = pd && pd.intent; // سؤال عن منتج معيّن (تحذيرات، استخدام…) بيفضل لإجابة المنتج

  // العروض حسب الهدف
  const goal = GOALS.find((g) => hasAny(q, g.words));
  const offersQ = exact === Q_GOALS || hasAny(q, OFFER_WORDS);
  if (offersQ && !named && (exact === Q_GOALS || goal || !res.answer)) {
    if (goal && exact !== Q_GOALS) return { goal: goal.key };
    return { html: `${esc("إيه الهدف اللي حابة تهتمي بيه؟ اختاري وأنا أوريكي العروض المتاحة دلوقتي بأسعارها 🤍")}${goalButtons()}`, suggestions: others(Q_GOALS) };
  }
  // إمتى هحس بالنتيجة (من غير اسم منتج؛ لو فيه منتج detailAnswer بيرد)
  if (isResultsQ(q) && !(pd && pd.intent === "results")) {
    return { html: `<b>${esc(RESULTS_LABEL)}</b><br>${nl2br(resultsText(null))}`, suggestions: others(Q_RESULTS) };
  }
  // الحمل والرضاعة والأمراض المزمنة من غير اسم منتج: السطر العام بس
  if (!pd && !res.answer && hasAny(q, CARE_WORDS)) {
    return { html: nl2br(CARE_TEXT), suggestions: others("") };
  }
  // نظام أكل (لو الأدمن كاتبة نصايح أكل للمنتج، إجابتها بتفضل)
  const adminDiet = res.answer && res.answer.title === PRODUCT_INFO.find((i) => i.key === "dietTips").label;
  if (isDietQ(q) && !adminDiet && (exact === Q_DIET || !named)) {
    return {
      html: `<b>${esc("نظام الأكل")}</b><br>${nl2br(DIET_TEXT)}<a class="btn btn-green btn-sm chat-wa" target="_blank" rel="noopener" href="https://wa.me/${waNumber(DIET_WA)}?text=${encodeURIComponent("أهلاً، عايزة متابعة ونصايح في نظام الأكل")}"><svg><use href="#i-wa"/></svg>${esc(`واتساب ${DIET_WA}`)}</a>`,
      suggestions: others(Q_DIET)
    };
  }
  return null;
}

function ask(text) {
  const q = String(text || "").trim().slice(0, 300);
  if (!q) return;
  let res = askAssistant(q, assistantFaqs(), visibleProducts());
  const pd = detailAnswer(q);
  // سؤال من الأسئلة اللي الأدمن كتبها بالظبط (ضغطة على سؤال مقترح) بيفضل بإجابة الأدمن
  const exactFaq = res.answer && normAr(res.answer.question) === normAr(q);
  const bi = exactFaq ? null : builtinAnswer(q, pd, res);
  if (bi && bi.goal) { showGoalOffers(bi.goal, q); return; }
  state.chat.push({ from: "user", html: esc(q) });
  if (bi) {
    state.chat.push({ from: "bot", html: bi.html });
    state.chatSuggestions = bi.suggestions;
    renderChat();
    return;
  }
  if (pd && !exactFaq && (pd.intent || !res.answer)) {
    const more = res.suggestions.filter((s) => !pd.suggestions.includes(s));
    res = { answer: pd.answer, suggestions: [...pd.suggestions, ...more].slice(0, 4) };
  }
  if (res.answer) {
    const a = res.answer;
    const tags = [a.company && shownCompany(a.company), a.product].filter(Boolean);
    state.chat.push({
      from: "bot",
      html: `${a.title ? `<b>${esc(a.title)}</b><br>` : ""}${nl2br(fillAnswer(a.text, state.settings))}${tags.length ? `<div class="msg-tags">${tags.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}`
    });
  } else {
    state.chat.push({
      from: "bot",
      html: `${esc(t("chatNoMatch"))}<a class="btn btn-green btn-sm chat-wa" target="_blank" rel="noopener" href="${esc(waHref(t("chatWaMsg", { q })))}"><svg><use href="#i-wa"/></svg>${t("chatWaBtn")}</a>`
    });
  }
  if (state.chat.length > 60) state.chat.splice(1, state.chat.length - 60);
  state.chatSuggestions = res.suggestions;
  renderChat();
}

// ---------- من نحن ----------
const CHECK_RE = /^(✔️|✔|✅|☑️)\s*/;
function textBlocks(text) {
  const out = [];
  let list = [];
  const flush = () => { if (list.length) out.push(`<ul class="checklist">${list.join("")}</ul>`); list = []; };
  for (const line of String(text || "").split("\n").map((s) => s.trim()).filter(Boolean)) {
    if (CHECK_RE.test(line)) list.push(`<li>${esc(line.replace(CHECK_RE, ""))}</li>`);
    else { flush(); out.push(`<p>${esc(line)}</p>`); }
  }
  flush();
  return out.join("");
}

function renderAbout() {
  const s = state.settings;
  const text = (isEn() && str(s.aboutEn)) || s.about;
  $("#about-body").innerHTML = `
    <div class="panel about-hero">
      <div class="about-logo"><svg><use href="#i-bag"/></svg></div>
      <h2>${t("appTitle")}</h2>
      <p class="about-title">${t("tagline")}</p>
    </div>
    <div class="panel about-text">${textBlocks(text)}</div>
    <div class="trust-row">
      <div><svg><use href="#i-shield"/></svg><span>${t("feat1")}</span></div>
      <div><svg><use href="#i-cash"/></svg><span>${t("feat2")}</span></div>
      <div><svg><use href="#i-truck"/></svg><span>${t("feat3")}</span></div>
    </div>
    <a class="btn btn-green btn-block" style="margin-top:16px" target="_blank" rel="noopener" href="${esc(waHref(t("contactMsg")))}"><svg><use href="#i-wa"/></svg>${t("contactWa")}</a>
    <a class="btn btn-ghost btn-block" style="margin-top:10px" href="#/assistant"><svg><use href="#i-chat"/></svg>${t("navAssistant")}</a>
    ${canInstall() ? `<button type="button" class="btn btn-ghost btn-block" style="margin-top:10px" data-install>${t("install")}</button>` : ""}`;
}

// ---------- مشاركة ----------
async function shareOffer(id) {
  const o = findAvailable(id);
  if (!o) return;
  const tt = calcTotals(o.products);
  const url = `${STORE_URL}/#/offer/${encodeURIComponent(o.id)}`;
  const text = t("shareText", { title: offerTitle(o), price: money(tt.totalOffer), old: money(tt.totalPublic) });
  if (navigator.share) {
    try { await navigator.share({ title: offerTitle(o), text, url }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = `https://wa.me/?text=${encodeURIComponent(text + " " + url)}`;
  a.target = "_blank"; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- تثبيت التطبيق ----------
const isStandaloneApp = () => window.navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
const isIOSDevice = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canInstall = () => !isStandaloneApp() && (!!state.installPrompt || isIOSDevice());
async function installApp() {
  if (state.installPrompt) {
    const p = state.installPrompt;
    state.installPrompt = null;
    p.prompt();
    try { await p.userChoice; } catch {}
    rerender();
    return;
  }
  openModal(`
    <h2>${t("installIosTitle")}</h2>
    <ol class="steps"><li>${t("installIos1")}</li><li>${t("installIos2")}</li><li>${t("installIos3")}</li></ol>
    <button type="button" class="btn btn-purple btn-block" data-close>${t("ok")}</button>`);
}

function renderHomeAlerts() {
  $("#home-alerts").innerHTML = canInstall()
    ? `<button type="button" class="btn btn-ghost btn-block install-btn" data-install>${t("install")}</button>` : "";
}

// ---------- نوافذ / رسائل ----------
function openModal(html) {
  const m = document.createElement("div");
  m.className = "modal";
  m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
  m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) m.remove(); });
  document.body.appendChild(m);
  return m;
}
let toastTimer;
function toast(msg) {
  let el = $(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 3000);
}

// ---------- الإشعارات ----------
function renderNotif(status = getStatus()) {
  const banner = $("#notif-banner");
  banner.hidden = !["default", "ios-install"].includes(status) || !store.get(K.welcome);
  banner.querySelector("span").textContent = status === "ios-install" ? t("bannerIos") : t("bannerText");
  banner.querySelector("button").hidden = status === "ios-install";
  const map = {
    "ios-install": [t("nIosT"), t("iosNote"), ""],
    granted: [t("nGrantedT"), t("nGranted"), ""],
    default: [t("nDefaultT"), t("nDefault"), `<button class="btn btn-yellow btn-block" data-enable-notif>${t("enableNotif")}</button>`],
    denied: [t("nDeniedT"), t("nDenied"), ""],
    unsupported: [t("nUnsupT"), t("nUnsup"), ""]
  };
  const [title, text, action] = map[status] || map.default;
  $("#notif-status").innerHTML = `<svg class="big-icon"><use href="#i-bell"/></svg><h2>${esc(title)}</h2><p>${esc(text)}</p>${action}`;
}

// ---------- التنقل ----------
function currentRoute() {
  const h = location.hash.replace(/^#\/?/, "");
  if (h.startsWith("offer/")) return { name: "offer", id: decodeURIComponent(h.slice(6)) };
  if (h.startsWith("product/")) return { name: "product", id: decodeURIComponent(h.slice(8)) };
  if (h.startsWith("reorder/")) return { name: "cart", reorder: h.slice(8) };
  if (["orders", "cart", "products", "assistant", "about", "notifications"].includes(h)) return { name: h };
  return { name: "home" };
}

function renderRoute(r = currentRoute()) {
  if (r.name === "home") renderHome();
  if (r.name === "offer") renderOffer(r.id);
  if (r.name === "products") renderCatalog();
  if (r.name === "product") renderProduct(r.id);
  if (r.name === "cart") renderCart();
  if (r.name === "orders") renderOrders();
  if (r.name === "assistant") renderChat();
  if (r.name === "about") renderAbout();
  if (r.name === "notifications") renderNotif();
}

function rerender() {
  renderRoute();
  if (currentRoute().name !== "home") renderHome();
  renderHomeAlerts();
  updateCartBadge();
  renderNotif();
}

function route() {
  const r = currentRoute();
  if (r.reorder !== undefined) { state.pendingReorder = r.reorder; history.replaceState(null, "", "#/cart"); applyReorder(); }
  $$(".view").forEach((v) => v.classList.remove("active"));
  $(`#view-${r.name}`).classList.add("active");
  $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === r.name ||
    (r.name === "offer" && a.dataset.nav === "home") || (r.name === "product" && a.dataset.nav === "products") ||
    (r.name === "orders" && a.dataset.nav === "cart")));
  renderRoute(r);
  if (r.name === "assistant" && state.pendingAsk) { const q = state.pendingAsk; state.pendingAsk = ""; ask(q); }
  window.scrollTo(0, 0);
}

// ---------- الأحداث ----------
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-lang-toggle]")) { toggleLang(); rerender(); return; }
  const back = e.target.closest("[data-back]");
  if (back) { if (history.length > 1) history.back(); else location.hash = back.dataset.back; return; }
  const shareBtn = e.target.closest("[data-share]");
  if (shareBtn) { shareOffer(shareBtn.dataset.share); return; }
  const vidBtn = e.target.closest("[data-videos]");
  if (vidBtn) { playVideos(vidBtn); return; }
  if (e.target.closest("[data-install]")) { installApp(); return; }
  if (e.target.closest("[data-follow-reorder]")) { followupReorder(); return; }
  const recv = e.target.closest("[data-received]");
  if (recv) { markReceived(recv.dataset.received); return; }
  if (e.target.closest("[data-orders-retry]")) { state.myOrders = null; renderOrders(); return; }

  const co = e.target.closest("[data-company]");
  if (co) { state.company = co.dataset.company; renderRoute(); return; }
  const chip = e.target.closest("[data-cat]");
  if (chip) { state.category = chip.dataset.cat; renderHome(); return; }

  const add = e.target.closest("[data-add]");
  if (add) { addToCart(add.dataset.add, 1); toast(t("added")); return; }
  const step = e.target.closest("[data-cart-step]");
  if (step) {
    const it = getCart().find((x) => x.id === step.dataset.id);
    if (it) setQty(it.id, it.qty + Number(step.dataset.cartStep));
    renderCart();
    return;
  }
  const rm = e.target.closest("[data-remove]");
  if (rm) { removeFromCart(rm.dataset.remove); renderCart(); return; }

  const star = e.target.closest("[data-star]");
  if (star) {
    state.reviewStars = Number(star.dataset.star);
    star.parentElement.querySelectorAll("[data-star]").forEach((b) => {
      const n = Number(b.dataset.star);
      b.classList.toggle("on", n <= state.reviewStars);
      b.setAttribute("aria-checked", String(n === state.reviewStars));
    });
    return;
  }

  const goalBtn = e.target.closest("[data-goal]");
  if (goalBtn) { showGoalOffers(goalBtn.dataset.goal); return; }
  const askBtn = e.target.closest("[data-ask]");
  if (askBtn) { ask(askBtn.dataset.ask); return; }
  const askProduct = e.target.closest("[data-ask-product]");
  if (askProduct) {
    const p = state.productById.get(askProduct.dataset.askProduct);
    if (p) { state.pendingAsk = p.name; location.hash = "#/assistant"; }
    return;
  }

  if (e.target.closest("[data-enable-notif]")) {
    const s = await enableNotifications();
    if (s === "granted") toast(t("toastGranted"));
    else if (s === "denied") toast(t("toastDenied"));
  }
});

$("#cart-body").addEventListener("submit", (e) => { e.preventDefault(); submitOrder(e.target); });
for (const sel of ["#product-body", "#d-body"]) $(sel).addEventListener("submit", (e) => {
  if (!e.target.matches("[data-review]")) return;
  e.preventDefault();
  submitReview(e.target);
});
$("#chat-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#chat-input");
  ask(input.value);
  input.value = "";
});
$("#search").addEventListener("input", (e) => { state.search = e.target.value; renderHome(); });
$("#products-search").addEventListener("input", (e) => { state.productSearch = e.target.value; renderCatalog(); });
setupVoiceSearch($("#search"), toast);
setupVoiceSearch($("#products-search"), toast);
setupVoiceSearch($("#chat-input"), toast);

$("#welcome-btn").addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  await enableNotifications(); // طلب الإذن لازم يبدأ في نفس الضغطة
  store.set(K.welcome, "1");
  $("#welcome").hidden = true;
  btn.disabled = false;
  location.hash = "#/";
  route();
  renderNotif();
  showFollowup();
});

window.addEventListener("hashchange", route);
window.addEventListener("storage", (e) => { if (e.key === K.cart) rerender(); });
document.addEventListener("langchange", () => { $("#welcome-ios").textContent = t("iosNote"); });
onNotifChange(renderNotif);

// ---------- البداية ----------
reloadOnNewServiceWorker();
applyStatic();
$("#welcome-ios").textContent = t("iosNote");
if (getStatus() === "granted") store.set(K.welcome, "1");
if (!store.get(K.welcome)) {
  $("#welcome").hidden = false;
  $("#welcome-ios").hidden = !needsIOSInstall();
}
route();
updateCartBadge();
loadAll();
initNotifications().then(linkPushUser);

window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); state.installPrompt = e; renderHomeAlerts(); if (currentRoute().name === "about") renderAbout(); });
window.addEventListener("appinstalled", () => { state.installPrompt = null; rerender(); toast(t("installDone")); });
window.addEventListener("load", registerAppServiceWorker);
