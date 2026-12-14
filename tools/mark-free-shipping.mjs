// بيعلّم العروض اللي الموقع بيقول إنها «شحن مجاني» (freeShipping: true) في Firestore
// التشغيل (من فولدر المشروع، بعد firebase login):
//   node tools/mark-free-shipping.mjs          (تقرير بس)
//   node tools/mark-free-shipping.mjs --write  (تحديث Firestore)
//
// المصدر: tools/site-raw-p1.json (tags + title + body_html لكل صفحة في الموقع).
//  - «شحن مجاني / الشحن مجانًا / توصيل مجاني / free shipping» → العرض شحنه مجاني
//  - لو مشروط («للطلبات فوق 700 جنيه») → مجاني بس لو سعر العرض نفسه يوصل للحد ده
// الصفحة بتتربط بالعرض عن طريق tools/site-offers-dec.json (url الصفحة → عنوان العرض) وبعدين بالعنوان في Firestore.
// الأداة بتضيف علامة بس، مش بتشيلها: أي عرض الأدمن علّمته بإيدها بيفضل زي ما هو.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WRITE = process.argv.includes("--write");
const { normTitle } = await import(pathToFileURL(path.join(root, "js/utils.js")));
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8").replace(/^﻿/, ""));
const raw = readJson("tools/site-raw-p1.json").products;
const siteOffers = readJson("tools/site-offers-dec.json").offers;

const FREE = /free\s*shipping|(?:ال)?(?:شحن|توصيل)\s+(?:مجان[يىاً]+|مجانًا)/i;
const COND = /(?:للطلبات|لطلبات|على الطلبات|فوق|أكثر من|أكتر من|اكتر من|اكثر من)[^0-9٠-٩]{0,25}([0-9٠-٩]+)/;
const toNum = (s) => Number(String(s).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const plain = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");

const pages = [];
for (const p of raw) {
  const tags = Array.isArray(p.tags) ? p.tags.join(", ") : String(p.tags || "");
  const text = [tags, p.title, plain(p.body_html)].join(" | ");
  const m = text.match(new RegExp(FREE.source + ".{0,60}", "i"));
  if (!m) continue;
  const c = m[0].match(COND);
  const min = c ? toNum(c[1]) : 0;
  const price = Math.min(...(p.variants || []).map((v) => Number(v.price)).filter((x) => x > 0));
  const offers = siteOffers.filter((o) => String(o.url || "").endsWith("/products/" + p.handle));
  pages.push({ handle: p.handle, title: p.title, min, price, offers });
}

const PROJECT = "vip-offers-961c8";
const DOCS = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/${DOCS}`;
const token = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".config/configstore/firebase-tools.json"), "utf8")).tokens.access_token;
const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
async function listOffers() {
  const all = [];
  let tok = "";
  do {
    const j = await (await fetch(`${BASE}/offers?pageSize=300${tok ? "&pageToken=" + tok : ""}`, { headers: H })).json();
    if (j.error) throw new Error(j.error.message);
    for (const d of j.documents || []) {
      const f = d.fields || {};
      all.push({ id: d.name.split("/").pop(), name: f.name?.stringValue || "", freeShipping: f.freeShipping?.booleanValue === true });
    }
    tok = j.nextPageToken || "";
  } while (tok);
  return all;
}
const offers = await listOffers();

const marks = new Map();
const notOffers = [];
for (const pg of pages) {
  if (!pg.offers.length) { notOffers.push(pg); continue; }
  for (const so of pg.offers) {
    const total = so.items.reduce((s, it) => s + it.qty * it.offerPrice, 0);
    const ok = !pg.min || total >= pg.min || pg.price >= pg.min;
    const docs = offers.filter((o) => normTitle(o.name) === normTitle(so.title));
    console.log(`${ok ? "FREE" : "skip"}  ${so.title}${pg.min ? ` (site: free from ${pg.min}, offer ${total})` : ""} → ${docs.length} offer(s) in Firestore`);
    if (ok) for (const d of docs) marks.set(d.id, d);
  }
}
for (const pg of notOffers) console.log(`page   ${pg.title}: says free shipping but is a product page, not an offer (not marked)`);

const todo = [...marks.values()].filter((o) => !o.freeShipping);
console.log(`\nsite pages with free shipping: ${pages.length} (${pages.length - notOffers.length} offer pages, ${notOffers.length} product pages)`);
console.log(`offers detected as free shipping: ${marks.size}, already marked: ${marks.size - todo.length}, to mark: ${todo.length}`);
if (!WRITE || !todo.length) process.exit(0);

const writes = todo.map((o) => ({
  update: { name: `${DOCS}/offers/${o.id}`, fields: { freeShipping: { booleanValue: true } } },
  updateMask: { fieldPaths: ["freeShipping"] }, currentDocument: { exists: true },
  updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }]
}));
const r = await (await fetch(`${BASE}:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes }) })).json();
if (r.error) throw new Error("commit: " + r.error.message);
const after = await listOffers();
const okCount = [...marks.keys()].filter((id) => after.find((o) => o.id === id)?.freeShipping).length;
console.log(`verify: ${okCount}/${marks.size} marked free shipping in Firestore`);
if (okCount !== marks.size) process.exit(1);
