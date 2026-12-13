// ترجمة واجهة متجر العروض: العربي (الافتراضي، RTL) والإنجليزي (LTR)
// رسالة الطلب على واتساب بتفضل بالعربي دايماً (store-shared.js)
import { multiCompany } from "./store-config.js";

const LANG_KEY = "store_lang";

const STR = {
  ar: {
    appTitle: "متجر العروض",
    tagline: "أقوى العروض من شركات موثوقة",
    langBtn: "EN",
    langAria: "Switch to English",

    welcomeTitle: "أهلاً بيك في متجر العروض",
    feat1: "منتجات أصلية من شركات موثوقة",
    feat2: "الدفع كاش عند الاستلام",
    feat3: "توصيل لكل المحافظات",
    feat4: "إشعار مع كل عرض جديد",
    welcomeBtn: "فعّل الإشعارات وشوف العروض",
    iosNote: "على الآيفون: ضيف التطبيق للشاشة الرئيسية الأول (زرار المشاركة ← «إضافة إلى الشاشة الرئيسية»)، وبعدين افتحه من الأيقونة وفعّل الإشعارات.",
    bannerText: "فعّل الإشعارات عشان ميفوتكش أي عرض",
    bannerIos: "على الآيفون: ضيف التطبيق للشاشة الرئيسية الأول عشان الإشعارات",
    enable: "فعّل",

    navMenu: "القائمة",
    navOffers: "العروض",
    navProducts: "المنتجات",
    navCart: "السلة",
    navAssistant: "اسألنا",
    navAbout: "من نحن",
    navNotif: "الإشعارات",
    back: "رجوع",

    productsSub: "كل المنتجات بسعر الجمهور",
    searchProductsPh: "دوّر على منتج أو شركة",
    noProducts: "مفيش منتجات لسه",
    otherProducts: "منتجات تانية",
    productOffers: "العروض اللي فيها المنتج ده",
    noProductOffers: "مفيش عروض على المنتج ده دلوقتي",
    productGone: "المنتج ده مش موجود",
    backToProducts: "ارجع للمنتجات",
    hasOffer: "عليه عرض",
    askAbout: "اسأل عن المنتج ده",

    companyFilter: "فلتر الشركة",
    categoryFilter: "فلتر القسم",
    allCompanies: "كل الشركات",
    all: "الكل",
    tabSingle: "منتج واحد",
    tabBundles: "مجموعات",
    kindTabs: "نوع العروض",
    searchPh: "دوّر على عرض أو منتج أو شركة",
    micStart: "بحث بالصوت",
    micStop: "وقّف التسجيل",
    listening: "بتكلم...",
    micDenied: "اسمح للمتصفح يستخدم المايك عشان البحث بالصوت",
    micNoSpeech: "مسمعناش حاجة، جرّب تاني",
    micNetwork: "البحث بالصوت محتاج نت",
    notConfigured: "الموقع لسه بيتجهّز",
    loadError: "مقدرناش نحمّل العروض. اتأكد من النت وجرّب تاني.",
    noResults: "مفيش نتايج، جرّب كلمة تانية",
    noOffers: "مفيش عروض دلوقتي، ارجع قريب 🤍",

    freeShipping: "شحن مجاني",
    badgeNew: "جديد",
    lastDay: "آخر يوم النهارده",
    endsIn: "ينتهي خلال {n} يوم",
    discount: "خصم {n}%",
    items: "{n} قطعة",
    more: " و{n} كمان",
    details: "التفاصيل",
    addToCart: "أضف للسلة",
    add: "أضف",
    share: "شارك",
    offerDetails: "تفاصيل العرض",
    offerGone: "العرض ده خلص أو مش متاح دلوقتي",
    backToOffers: "ارجع للعروض",
    thProduct: "المنتج",
    thQty: "الكمية",
    thPublic: "سعر الجمهور",
    thOffer: "سعر العرض",
    total: "الإجمالي",
    qtyLabel: "العدد",
    increase: "زوّد",
    decrease: "قلّل",
    publicPrice: "سعر الجمهور",
    offerPrice: "سعر العرض",
    offerFreeShip: "العرض ده شحنه مجاني",
    shipRule: "الشحن {fee}، ومجاني للطلبات من {min}",
    orderNow: "اطلب دلوقتي",
    added: "اتضاف للسلة ✅",
    addedQty: "اتضاف {n} للسلة ✅",
    healthNote: "المعلومات دي عامة، ولو عندك حمل أو رضاعة أو مرض مزمن أو بتاخد أدوية، يفضل استشارة طبيبك علشان صحتك تهمنا",
    pdWhat: "ده إيه؟",
    pdIngredients: "المكونات الأساسية",
    pdBenefits: "الفوايد",
    pdUsage: "طريقة الاستخدام",
    pdWarnings: "تحذيرات ومين ميستخدموش",
    pdSource: "المعلومات دي من وصف المنتج على موقع باريشيا فارما.",

    cartTitle: "السلة",
    cartSub: "راجع طلبك واطلبه على واتساب",
    cartEmpty: "السلة فاضية",
    seeOffers: "شوف العروض",
    perUnit: "{x} للواحدة",
    remove: "شيل",
    subtotal: "المجموع",
    shipping: "الشحن",
    free: "مجاني",
    freeByOffer: "الشحن مجاني على طلبك",
    freeByTotal: "مبروك! طلبك وصل للشحن المجاني",
    freeRemaining: "فاضلك {x} وتاخد الشحن مجاني",
    cod: "الدفع كاش عند الاستلام",
    yourInfo: "بيانات التوصيل",
    fName: "الاسم",
    fPhone: "رقم الموبايل",
    fGov: "المحافظة",
    fGovPick: "— اختار المحافظة —",
    fAddress: "العنوان بالتفصيل",
    fAddressPh: "المدينة / المنطقة، الشارع، رقم العمارة والشقة",
    fNotes: "ملاحظات (اختياري)",
    fNotesPh: "مثلاً: أفضل ميعاد للتوصيل",
    orderWa: "اطلب على واتساب",
    errName: "اكتب اسمك",
    errPhone: "اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)",
    errGov: "اختار المحافظة",
    errAddress: "اكتب العنوان بالتفصيل",
    unavailable: "العروض اللي في السلة مش متاحة دلوقتي",
    thanks: "شكراً لطلبك 🤍 هنتواصل معاك على واتساب نأكد الطلب",
    orderCode: "رقم الطلب: {code}",
    ok: "تمام",
    pruned: "شيلنا من السلة عروض خلصت أو مش متاحة",

    followTitle: "إزيك؟ عامل إيه مع المنتج؟ محتاج تجدد الكورس؟",
    followReorder: "اطلب نفس الطلب تاني",
    followNo: "مش دلوقتي",
    reorderNone: "العروض دي مش متاحة دلوقتي، شوف العروض الجديدة",
    reorderPartial: "اتضاف للسلة اللي لسه متاح من طلبك",
    reorderAdded: "اتضاف طلبك للسلة ✅",

    assistantTitle: "اسألنا",
    assistantSub: "إجابات سريعة عن الطلب والشحن والمنتجات",
    chatPh: "اكتب سؤالك هنا…",
    chatSend: "ابعت",
    chatHello: "أهلاً بيك 👋 اسألني عن الطلب أو الشحن أو الدفع أو أي منتج، أو اختار سؤال من تحت.",
    chatNoMatch: "هتواصل معاك متخصصة على طول",
    chatWaMsg: "أهلاً، عندي سؤال: {q}",
    chatWaBtn: "كلمنا على واتساب",

    aboutTitle: "من نحن",
    contactMsg: "أهلاً، عايز أستفسر عن العروض",
    contactWa: "كلمنا على واتساب",
    install: "📲 ثبّت التطبيق على موبايلك",
    installIosTitle: "تثبيت التطبيق على الآيفون",
    installIos1: "اضغط زرار المشاركة تحت في سفاري",
    installIos2: "اختار «إضافة إلى الشاشة الرئيسية»",
    installIos3: "اضغط «إضافة» وافتح التطبيق من الأيقونة",
    installDone: "اتثبّت التطبيق ✅",
    shareText: "شوف العرض ده: {title} بـ {price} بدل {old}",

    notifTitle: "الإشعارات",
    notifSub: "هنبعتلك إشعار مع كل عرض جديد",
    nIosT: "ضيف التطبيق للشاشة الرئيسية",
    nGrantedT: "الإشعارات متفعّلة ✅",
    nGranted: "هيوصلك إشعار مع كل عرض جديد.",
    nDefaultT: "فعّل الإشعارات",
    nDefault: "عشان يوصلك كل عرض جديد أول بأول.",
    enableNotif: "فعّل الإشعارات",
    nDeniedT: "الإشعارات مقفولة",
    nDenied: "تقدر تفتحها من إعدادات المتصفح للموقع ده.",
    nUnsupT: "المتصفح ده مش بيدعم الإشعارات",
    nUnsup: "جرّب كروم على أندرويد، أو ضيف التطبيق للشاشة الرئيسية على الآيفون.",
    toastGranted: "الإشعارات اتفعّلت ✅",
    toastDenied: "الإشعارات مقفولة من المتصفح"
  },
  en: {
    appTitle: "Offers Store",
    tagline: "The best offers from trusted companies",
    langBtn: "ع",
    langAria: "التحويل للعربي",

    welcomeTitle: "Welcome to Offers Store",
    feat1: "Original products from trusted companies",
    feat2: "Cash on delivery",
    feat3: "Delivery to all governorates",
    feat4: "A notification with every new offer",
    welcomeBtn: "Enable notifications & see offers",
    iosNote: "On iPhone: add the app to your Home Screen first (Share → “Add to Home Screen”), then open it from the icon and enable notifications.",
    bannerText: "Enable notifications so you never miss an offer",
    bannerIos: "On iPhone: add the app to your Home Screen first for notifications",
    enable: "Enable",

    navMenu: "Menu",
    navOffers: "Offers",
    navProducts: "Products",
    navCart: "Cart",
    navAssistant: "Ask us",
    navAbout: "About",
    navNotif: "Notifications",
    back: "Back",

    productsSub: "All products at the public price",
    searchProductsPh: "Search a product or company",
    noProducts: "No products yet",
    otherProducts: "Other products",
    productOffers: "Offers with this product",
    noProductOffers: "No offers on this product right now",
    productGone: "This product isn't available",
    backToProducts: "Back to products",
    hasOffer: "On offer",
    askAbout: "Ask about this product",

    companyFilter: "Company filter",
    categoryFilter: "Category filter",
    allCompanies: "All companies",
    all: "All",
    tabSingle: "Single product",
    tabBundles: "Bundles",
    kindTabs: "Offer type",
    searchPh: "Search an offer, product or company",
    micStart: "Voice search",
    micStop: "Stop recording",
    listening: "Listening...",
    micDenied: "Allow microphone access to use voice search",
    micNoSpeech: "We didn't hear anything, try again",
    micNetwork: "Voice search needs internet",
    notConfigured: "The store is being set up",
    loadError: "We couldn't load the offers. Check your connection and try again.",
    noResults: "No results, try another word",
    noOffers: "No offers right now, check back soon 🤍",

    freeShipping: "Free shipping",
    badgeNew: "New",
    lastDay: "Last day today",
    endsIn: "Ends in {n} days",
    endsIn1: "Ends in 1 day",
    discount: "{n}% off",
    items: "{n} pcs",
    more: " +{n} more",
    details: "Details",
    addToCart: "Add to cart",
    add: "Add",
    share: "Share",
    offerDetails: "Offer details",
    offerGone: "This offer has ended or isn't available",
    backToOffers: "Back to offers",
    thProduct: "Product",
    thQty: "Qty",
    thPublic: "Public price",
    thOffer: "Offer price",
    total: "Total",
    qtyLabel: "Quantity",
    increase: "Increase",
    decrease: "Decrease",
    publicPrice: "Public price",
    offerPrice: "Offer price",
    offerFreeShip: "This offer ships free",
    shipRule: "Shipping {fee}, free for orders from {min}",
    orderNow: "Order now",
    added: "Added to cart ✅",
    addedQty: "Added {n} to cart ✅",
    healthNote: "This is general information. If you are pregnant, breastfeeding, have a chronic condition or take medication, please consult your doctor — your health matters to us.",
    pdWhat: "What is it?",
    pdIngredients: "Main ingredients",
    pdBenefits: "Benefits",
    pdUsage: "How to use",
    pdWarnings: "Warnings & who should not use it",
    pdSource: "From the product description on the Parishia Pharma website (in Arabic).",

    cartTitle: "Cart",
    cartSub: "Review your order and send it on WhatsApp",
    cartEmpty: "Your cart is empty",
    seeOffers: "See offers",
    perUnit: "{x} each",
    remove: "Remove",
    subtotal: "Subtotal",
    shipping: "Shipping",
    free: "Free",
    freeByOffer: "Shipping is free on your order",
    freeByTotal: "Your order qualifies for free shipping!",
    freeRemaining: "Add {x} more for free shipping",
    cod: "Cash on delivery",
    yourInfo: "Delivery details",
    fName: "Name",
    fPhone: "Mobile number",
    fGov: "Governorate",
    fGovPick: "— Choose governorate —",
    fAddress: "Full address",
    fAddressPh: "City / area, street, building and apartment",
    fNotes: "Notes (optional)",
    fNotesPh: "e.g. best delivery time",
    orderWa: "Order on WhatsApp",
    errName: "Please enter your name",
    errPhone: "Enter a valid Egyptian mobile number (11 digits starting with 01)",
    errGov: "Please choose your governorate",
    errAddress: "Please enter your full address",
    unavailable: "The offers in your cart aren't available right now",
    thanks: "Thank you for your order 🤍 We'll contact you on WhatsApp to confirm it",
    orderCode: "Order number: {code}",
    ok: "OK",
    pruned: "We removed offers that ended or aren't available from your cart",

    followTitle: "How are you? How is the product going? Need to renew your course?",
    followReorder: "Order the same again",
    followNo: "Not now",
    reorderNone: "Those offers aren't available now, check the new offers",
    reorderPartial: "We added what's still available from your order",
    reorderAdded: "Your order was added to the cart ✅",

    assistantTitle: "Ask us",
    assistantSub: "Quick answers about ordering, shipping and products",
    chatPh: "Type your question…",
    chatSend: "Send",
    chatHello: "Hi 👋 Ask me about ordering, shipping, payment or any product, or pick a question below.",
    chatNoMatch: "A specialist will contact you right away",
    chatWaMsg: "Hi, I have a question: {q}",
    chatWaBtn: "Chat with us on WhatsApp",

    aboutTitle: "About us",
    contactMsg: "Hi, I'd like to ask about the offers",
    contactWa: "Chat with us on WhatsApp",
    install: "📲 Install the app on your phone",
    installIosTitle: "Install on iPhone",
    installIos1: "Tap the Share button in Safari",
    installIos2: "Choose “Add to Home Screen”",
    installIos3: "Tap “Add” and open the app from the icon",
    installDone: "App installed ✅",
    shareText: "Check out this offer: {title} for {price} instead of {old}",

    notifTitle: "Notifications",
    notifSub: "We'll notify you about every new offer",
    nIosT: "Add the app to your Home Screen",
    nGrantedT: "Notifications are on ✅",
    nGranted: "You'll get a notification with every new offer.",
    nDefaultT: "Enable notifications",
    nDefault: "So you get every new offer first.",
    enableNotif: "Enable notifications",
    nDeniedT: "Notifications are blocked",
    nDenied: "You can allow them from your browser's site settings.",
    nUnsupT: "This browser doesn't support notifications",
    nUnsup: "Try Chrome on Android, or add the app to your Home Screen on iPhone.",
    toastGranted: "Notifications enabled ✅",
    toastDenied: "Notifications are blocked in the browser"
  }
};

// نصوص وضع الشركة الواحدة (باريشيا فارما): بتغطي على STR لما multiCompany = false
const SINGLE = {
  ar: {
    tagline: "منتجات باريشيا فارما الأصلية من المصنع مباشرةً",
    feat1: "منتجات أصلية 100% من باريشيا فارما",
    searchProductsPh: "دوّر على منتج",
    searchPh: "دوّر على عرض أو منتج"
  },
  en: {
    tagline: "Original Parishia Pharma products, direct from the manufacturer",
    feat1: "100% original products from Parishia Pharma",
    searchProductsPh: "Search a product",
    searchPh: "Search an offer or product"
  }
};

let lang = "ar";
try { if (localStorage.getItem(LANG_KEY) === "en") lang = "en"; } catch {}

export const getLang = () => lang;
export const isEn = () => lang === "en";

export function t(key, vars = {}) {
  if (lang === "en" && key === "endsIn" && Number(vars.n) === 1) key = "endsIn1";
  const s = (!multiCompany && (SINGLE[lang][key] ?? SINGLE.ar[key])) || (STR[lang][key] ?? STR.ar[key] ?? key);
  return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

export function fmtMoney(v) {
  const n = Number(v);
  const val = Number.isFinite(n) ? n : 0;
  return lang === "en"
    ? `${val.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`
    : `${val.toLocaleString("ar-EG", { maximumFractionDigits: 2 })} ج`;
}

export function applyStatic(root = document) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "en" ? "ltr" : "rtl";
  document.title = t("appTitle");
  root.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria)));
  root.querySelectorAll("[data-i18n-ph]").forEach((el) => el.setAttribute("placeholder", t(el.dataset.i18nPh)));
  root.querySelectorAll("[data-lang-toggle]").forEach((el) => {
    el.textContent = t("langBtn");
    el.setAttribute("aria-label", t("langAria"));
    el.lang = lang === "en" ? "ar" : "en";
  });
}

export function toggleLang() {
  lang = lang === "en" ? "ar" : "en";
  try { localStorage.setItem(LANG_KEY, lang); } catch {}
  applyStatic();
  document.dispatchEvent(new Event("langchange"));
}
