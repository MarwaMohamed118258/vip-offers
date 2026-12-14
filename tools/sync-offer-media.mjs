// التشغيل (من فولدر المشروع، بعد firebase login):
//   node tools/sync-offer-media.mjs --dry        (تقرير بس)
//   node tools/sync-offer-media.mjs              (تحديث Firestore)
//   node tools/sync-offer-media.mjs --refresh    (يجيب صفحات الموقع من جديد بدل tools/site-media.json)
//
// For every offer in tools/site-offers-dec.json:
//   imageUrl = the offer's own main image on the site (shows the quantity and price), hotlinked from cdn.shopify.com
//   videos   = the videos on its site page (Facebook/YouTube embeds in the description + Shopify video media)
// For every catalog product in tools/product-pages.json: videos from its site page.
// Only the imageUrl / videos fields are written; nothing else changes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repo = process.cwd();
const DRY = process.argv.includes("--dry");
const REFRESH = process.argv.includes("--refresh");
const { normTitle, cleanVideos } = await import(pathToFileURL(path.join(repo, "js/core.js")));
const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), "utf8").replace(/^﻿/, ""));
const site = readJSON("tools/site-offers-dec.json");
const pages = readJSON("tools/product-pages.json");
const raw = new Map(readJSON("tools/site-raw-p1.json").products.map((p) => [decodeURIComponent(p.handle), p]));
const handle = (u) => decodeURIComponent(new URL(u).pathname.split("/products/")[1] || "");

// ---- صفحات الموقع (/products/<handle>.js فيها الـ media بالفيديوهات) ----
const CACHE = path.join(repo, "tools/site-media.json");
const live = !REFRESH && fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, "utf8")) : {};
const urls = [...new Set([...site.offers.map((o) => o.url), ...Object.values(pages)])];
for (const u of urls) {
  if (live[u]) continue;
  for (let tries = 0; tries < 4; tries++) {
    await new Promise((r) => setTimeout(r, 1500 + tries * 4000));
    const r = await fetch(encodeURI(decodeURI(u)) + ".js", { headers: { "User-Agent": "Mozilla/5.0" } });
    if (r.status === 429) continue;
    if (!r.ok) { live[u] = { missing: r.status }; break; }
    const j = await r.json();
    live[u] = {
      description: j.description || "",
      images: (j.images || []).map((s) => (s.startsWith("//") ? "https:" + s : s)),
      media: (j.media || []).filter((m) => m.media_type !== "image").map((m) => ({
        type: m.media_type, host: m.host || "", id: m.external_id || "",
        src: (m.sources || []).find((s) => /mp4/.test(s.format || s.mime_type || s.url))?.url || ""
      }))
    };
    break;
  }
}
fs.writeFileSync(CACHE, JSON.stringify(live, null, 1));

function pageMedia(u) {
  const L = live[u] || {};
  const r = raw.get(handle(u));
  const body = L.description || r?.body_html || "";
  const out = [];
  for (const [, src] of body.matchAll(/<iframe[^>]*\ssrc="([^"]+)"/gi)) {
    const s = src.replace(/&amp;/g, "&");
    try {
      const url = new URL(s);
      if (/facebook\.com$/.test(url.hostname) && url.pathname === "/plugins/video.php") out.push(url.searchParams.get("href"));
      else if (/youtube(-nocookie)?\.com$/.test(url.hostname)) out.push(url.href);
    } catch {}
  }
  for (const [u2] of body.matchAll(/https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[\w-]+/g)) out.push(u2);
  for (const m of L.media || []) {
    if (m.type === "video" && m.src) out.push(m.src);
    if (m.type === "external_video" && m.host === "youtube" && m.id) out.push(`https://youtu.be/${m.id}`);
  }
  const img = r?.images?.[0]?.src || L.images?.[0] || "";
  return { image: /^https:\/\/cdn\.shopify\.com\//.test(img) ? img : "", videos: cleanVideos([...new Set(out.filter(Boolean))]) };
}

// ---- Firestore ----
const PROJECT = "vip-offers-961c8";
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/${ROOT}`;
const token = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".config/configstore/firebase-tools.json"), "utf8")).tokens.access_token;
const H = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
async function list(col) {
  let all = [], tok = "";
  do {
    const j = await (await fetch(`${BASE}/${col}?pageSize=300&mask.fieldPaths=name&mask.fieldPaths=company${tok ? "&pageToken=" + tok : ""}`, { headers: H })).json();
    if (j.error) throw new Error(`${col}: ${j.error.message}`);
    all.push(...(j.documents || []).map((d) => ({ id: d.name.split("/").pop(), name: d.fields?.name?.stringValue || "", company: d.fields?.company?.stringValue || "" })));
    tok = j.nextPageToken || "";
  } while (tok);
  return all;
}
const arr = (v) => ({ arrayValue: { values: v.map((s) => ({ stringValue: s })) } });
const writes = [];
const allVideos = new Set();
let offersN = 0, offersVid = 0, prodVid = 0;

const offers = await list("offers");
for (const so of site.offers) {
  const m = pageMedia(so.url);
  m.videos.forEach((v) => allVideos.add(v));
  const docs = offers.filter((o) => o.company === so.company && normTitle(o.name) === normTitle(so.title));
  if (!docs.length) { console.log(`no offer in Firestore: ${so.title}`); continue; }
  if (!m.image) console.log(`no site image: ${so.title}`);
  for (const d of docs) {
    offersN++;
    if (m.videos.length) offersVid++;
    const f = { videos: arr(m.videos) };
    if (m.image) f.imageUrl = { stringValue: m.image };
    writes.push({ update: { name: `${ROOT}/offers/${d.id}`, fields: f }, updateMask: { fieldPaths: Object.keys(f) }, currentDocument: { exists: true } });
  }
  console.log(`offer  ${so.title}: image ${m.image ? "✓" : "✗"}, ${m.videos.length} video(s)`);
}

const products = await list("products");
for (const [name, u] of Object.entries(pages)) {
  const m = pageMedia(u);
  m.videos.forEach((v) => allVideos.add(v));
  const docs = products.filter((p) => normTitle(p.name) === normTitle(name));
  if (!docs.length) { console.log(`no product in Firestore: ${name}`); continue; }
  if (m.videos.length) prodVid++;
  for (const d of docs) writes.push({ update: { name: `${ROOT}/products/${d.id}`, fields: { videos: arr(m.videos) } }, updateMask: { fieldPaths: ["videos"] }, currentDocument: { exists: true } });
  if (m.videos.length) console.log(`product ${name}: ${m.videos.length} video(s)`);
}

console.log(`\noffers updated: ${offersN} (${offersVid} with videos) · products with videos: ${prodVid}/${Object.keys(pages).length} · unique videos: ${allVideos.size} · writes: ${writes.length}`);
if (DRY) { console.log("dry run: nothing written"); process.exit(0); }
for (let i = 0; i < writes.length; i += 400) {
  const r = await fetch(`${BASE}:commit`, { method: "POST", headers: H, body: JSON.stringify({ writes: writes.slice(i, i + 400) }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
}
console.log("Firestore updated");
