// إعدادات متجر العروض (الملف ده خاص بالمتجر ومش بيتنسخ من VIP)
//
// multiCompany = false → المتجر بيبيع منتجات باريشيا فارما بس:
//   بيستخبى فلتر/تابات الشركات، واسم الشركة على المنتجات والعروض والسلة،
//   وكلام «شركات موثوقة» بيتبدّل بكلام عن منتجات أصلية من باريشيا فارما.
// multiCompany = true → يرجع المتجر متعدد الشركات زي الأول (الكود كله لسه موجود).
export const multiCompany = false;

export const BRAND = { ar: "باريشيا فارما", en: "Parishia Pharma" };

// «من نحن» الافتراضي في وضع الشركة الواحدة (لو الأدمن كتبت نص من الإعدادات بيظهر نصها هي)
export const SINGLE_ABOUT = [
  "متجر العروض بيوصّلك منتجات باريشيا فارما الأصلية مباشرةً من الشركة المصنّعة نفسها.",
  "✔️ منتجات أصلية 100% من باريشيا فارما",
  "✔️ أسعار واضحة: سعر الجمهور وسعر العرض قدامك",
  "✔️ الدفع كاش عند الاستلام",
  "✔️ توصيل لكل محافظات مصر",
  "هدفنا إنك تاخد أحسن سعر وأحسن خدمة 🤍"
].join("\n");

export const SINGLE_ABOUT_EN = [
  "Offers Store brings you original Parishia Pharma products directly from the manufacturer itself.",
  "✔️ 100% original Parishia Pharma products",
  "✔️ Clear prices: you see the public price and the offer price",
  "✔️ Cash on delivery",
  "✔️ Delivery to all governorates in Egypt",
  "Our goal is the best price and the best service for you 🤍"
].join("\n");

// إجابة «المنتجات أصلية؟» في بوت الأسئلة
export const SINGLE_ORIGINAL_ANSWER =
  "أيوه ✅ كل المنتجات أصلية 100%، وجاية مباشرةً من باريشيا فارما، الشركة المصنّعة نفسها، وبتوصلك بتاريخ صلاحية واضح.";
