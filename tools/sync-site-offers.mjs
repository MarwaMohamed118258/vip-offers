// التشغيل (من فولدر المشروع، بعد firebase login):
//   node tools/sync-site-offers.mjs . tools/site-offers-dec.json --dry   (تقرير بس)
//   node tools/sync-site-offers.mjs . tools/site-offers-dec.json         (تحديث Firestore)
//
// Syncs the company's offers with a reviewed site file:
//  1. catalog products get the site public price (so every offer shows the site "before" price)
//  2. the company's offers in Firestore that are not in the file are hidden (showVip/showStore false), never deleted
//  3. offers in the file are created, or updated in place when an offer with the same title exists
//     (items linked to catalog products: productId + image + nameEn)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [repo, file, ...flags] = process.argv.slice(2);
const DRY = flags.includes("--dry");
const { offerItem, normTitle, mergeItems, calcTotals } = await import(pathToFileURL(path.join(repo, "js/utils.js")));
const site = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
const PROJECT = "vip-offers-961c8";
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/${ROOT}`;
const token = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".config/configstore/firebase-tools.json"), "utf8")).tokens.access_token;
const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

const val = (v) => v == null ? v : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue)
  : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue : "nullValue" in v ? null
  : "arrayValue" in v ? (v.arrayValue.values || []).map(val) : "mapValue" in v ? obj(v.mapValue.fields) : "timestampValue" in v ? v.timestampValue : null;
const obj = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, val(v)]));
const enc = (v) => typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
const now = (...f) => f.map((fieldPath) => ({ fieldPath, setToServerValue: "REQUEST_TIME" }));

async function list(col) {
  let all = [], tok = "";
  do {
    const r = await fetch(`${BASE}/${col}?pageSize=300${tok ? "&pageToken=" + tok : ""}`, { headers: H });
    const j = await r.json();
    if (j.error) throw new Error(`${col}: ${j.error.message}`);
    all.push(...(j.documents || []).map((d) => ({ id: d.name.split("/").pop(), ...obj(d.fields) })));
    tok = j.nextPageToken || "";
  } while (tok);
  return all;
}

const products = await list("products");
const byId = new Map(products.map((p) => [p.id, p]));
const offers = await list("offers");
const companies = new Set(site.offers.map((o) => o.company));
if (companies.size !== 1) throw new Error("file must hold one company");
const company = [...companies][0];
const writes = [];

// 1) catalog prices
const sitePrice = new Map();
for (const o of site.offers) for (const it of o.items) {
  if (!byId.has(it.productId)) throw new Error(`unknown productId ${it.productId} (${it.name})`);
  if (sitePrice.has(it.productId) && sitePrice.get(it.productId) !== it.publicPrice) throw new Error(`two prices for ${it.name}`);
  sitePrice.set(it.productId, it.publicPrice);
}
const priceChanges = [...sitePrice].filter(([id, p]) => Number(byId.get(id).publicPrice) !== p);
for (const [id, p] of priceChanges) {
  console.log(`price  ${byId.get(id).name}: ${byId.get(id).publicPrice} → ${p}`);
  writes.push({ update: { name: `${ROOT}/products/${id}`, fields: { publicPrice: enc(p) } },
    updateMask: { fieldPaths: ["publicPrice"] }, currentDocument: { exists: true }, updateTransforms: now("updatedAt") });
}

// 2+3) offers
const mine = offers.filter((o) => o.company === company);
const byTitle = new Map();
for (const o of mine) {
  const k = normTitle(o.name);
  if (!byTitle.has(k)) byTitle.set(k, []);
  byTitle.get(k).push(o);
}
const siteKeys = new Set(site.offers.map((o) => normTitle(o.title)));
let created = 0, updated = 0, hidden = 0;

for (const s of site.offers) {
  const items = mergeItems(s.items.map((it) => {
    const p = byId.get(it.productId);
    return offerItem({ ...it, name: p.name, image: p.image, nameEn: p.nameEn || it.nameEn || "" });
  }));
  const t = calcTotals(items);
  if (t.totalOffer !== s.totalOffer || t.discount !== s.discount) throw new Error("totals differ in " + s.title);
  const data = {
    company, category: s.category, name: s.title.trim(), products: items,
    totalPublic: t.totalPublic, totalOffer: t.totalOffer, discount: t.discount, itemsCount: t.items,
    showVip: true, showStore: true
  };
  const existing = byTitle.get(normTitle(s.title)) || [];
  if (existing.length) {
    // same title already there: update it (and any extra copy) instead of adding a duplicate
    for (const o of existing) {
      updated++;
      writes.push({ update: { name: `${ROOT}/offers/${o.id}`, fields: fields(data) },
        updateMask: { fieldPaths: Object.keys(data) }, currentDocument: { exists: true }, updateTransforms: now("updatedAt") });
    }
  } else {
    created++;
    const id = Array.from({ length: 20 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)]).join("");
    writes.push({ update: { name: `${ROOT}/offers/${id}`, fields: fields({ ...data, titleEn: s.titleEn || "", imageUrl: "", endDate: "", freeShipping: false }) },
      currentDocument: { exists: false }, updateTransforms: now("createdAt", "updatedAt") });
  }
}
let alreadyHidden = 0;
for (const o of mine) {
  if (siteKeys.has(normTitle(o.name))) continue;
  if (o.showVip === false && o.showStore === false) { alreadyHidden++; continue; }
  hidden++;
  writes.push({ update: { name: `${ROOT}/offers/${o.id}`, fields: { showVip: enc(false), showStore: enc(false) } },
    updateMask: { fieldPaths: ["showVip", "showStore"] }, currentDocument: { exists: true }, updateTransforms: now("updatedAt") });
}

console.log(`${company}: ${mine.length} offers in Firestore, ${site.offers.length} in file`);
console.log(`imported: ${created}, updated: ${updated}, hidden: ${hidden} (already hidden: ${alreadyHidden}), product prices changed: ${priceChanges.length}`);
if (DRY) process.exit(0);

for (let i = 0; i < writes.length; i += 400) {
  const r = await fetch(`${BASE}:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes: writes.slice(i, i + 400) }) });
  const j = await r.json();
  if (j.error) throw new Error("commit: " + j.error.message);
}

// verify
const after = (await list("offers")).filter((o) => o.company === company);
const visible = after.filter((o) => o.showVip !== false || o.showStore !== false);
const ok = visible.length === site.offers.length && site.offers.every((s) => visible.some((o) => normTitle(o.name) === normTitle(s.title) && o.discount === s.discount && o.totalOffer === s.totalOffer));
const prods = new Map((await list("products")).map((p) => [p.id, p]));
const pricesOk = [...sitePrice].every(([id, p]) => Number(prods.get(id).publicPrice) === p);
console.log(`verify: ${after.length} ${company} offers, ${visible.length} visible, match file: ${ok}, prices match: ${pricesOk}`);
if (!ok || !pricesOk) process.exit(1);
