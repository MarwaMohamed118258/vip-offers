// Reorder reminder: 25 days after a store order is delivered, push the customer (OneSignal, store app) once.
// Used by .github/workflows/store-reorder-reminders.yml (daily).
//
// Data: Firestore reorderReminders/{sha256(orderId)} = { pushId, items: [{offerId, qty}], deliveredAt, sent }
//   written by the admin / moderators / the customer's "I received my order" (js/store-orders.js).
//   pushId is the customer's OneSignal external_id (the store app logs in with it).
//   The collection holds no personal data, so it is world-readable; the only write anyone may make is
//   sent=false -> true after the 25 days (firestore.rules), so no credentials are needed besides the OneSignal key.
//
// Once per order: each due reminder is marked sent BEFORE the push goes out (the update is conditional on the
// document not having changed, so two runs can't both send it). A customer with several due orders gets one push.
//
// Env:
//   ONESIGNAL_STORE_REST_KEY  (required unless DRY_RUN=true)
//   DRY_RUN=true               list what would be sent, don't mark or send
//   NOW=ISO date               pretend it's this time (testing, only with DRY_RUN or the emulator)
//   FIRESTORE_EMULATOR_HOST    e.g. 127.0.0.1:8085 (testing)

import { readFileSync } from "node:fs";

const APP_ID = "720b3ebc-0dc5-48fa-a81c-f76bce909188";
const STORE_URL = "https://offers-store-961c8.web.app";
const PROJECT = "vip-offers-961c8";
const API_KEY = "AIzaSyDUygrnvI6si7K-7_oNbKFk5MFpBcLazL4"; // public web key (store/js/firebase-config.js)
const REORDER_DAYS = 25;
const MAX_LATE_DAYS = 10; // older than 25+10 days (e.g. the job was off): mark as skipped, don't push
const DAY = 86_400_000;
const TEXT = "الكورس بتاعك قرّب يخلص؟ 🤍 اطلبي الكورس الجاي من دلوقتي عشان نتايجك متقفش";

const manifest = JSON.parse(readFileSync(new URL("../store/manifest.json", import.meta.url), "utf8"));
const TITLE = manifest.name;

const env = process.env;
const dryRun = env.DRY_RUN === "true";
const now = env.NOW ? new Date(env.NOW) : new Date();
if (Number.isNaN(now.getTime())) throw new Error(`Bad NOW: ${env.NOW}`);
const key = env.ONESIGNAL_STORE_REST_KEY;
if (!dryRun && !key) throw new Error("ONESIGNAL_STORE_REST_KEY is not set");

const emu = env.FIRESTORE_EMULATOR_HOST;
const BASE = emu
  ? `http://${emu}/v1/projects/${PROJECT}/databases/(default)/documents`
  : `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const withKey = (u) => (emu ? u : `${u}${u.includes("?") ? "&" : "?"}key=${API_KEY}`);

async function fsPost(path, body) {
  const res = await fetch(withKey(`${BASE}${path}`), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Firestore ${path} ${res.status}: ${text}`);
  return JSON.parse(text);
}

// ---------- read the pending reminders ----------
const rows = await fsPost(":runQuery", {
  structuredQuery: {
    from: [{ collectionId: "reorderReminders" }],
    where: { fieldFilter: { field: { fieldPath: "sent" }, op: "EQUAL", value: { booleanValue: false } } },
    limit: 1000
  }
});

const ID_RE = /^(p-)?[A-Za-z0-9]{1,64}$/; // p- = single product
const reminders = rows.filter((r) => r.document).map(({ document: d }) => {
  const f = d.fields || {};
  const items = (f.items?.arrayValue?.values || []).map((v) => {
    const m = v.mapValue?.fields || {};
    return { offerId: m.offerId?.stringValue || "", qty: Number(m.qty?.integerValue ?? m.qty?.doubleValue ?? 1) };
  }).filter((it) => ID_RE.test(it.offerId));
  return {
    name: d.name, updateTime: d.updateTime,
    pushId: f.pushId?.stringValue || "",
    deliveredAt: Date.parse(f.deliveredAt?.timestampValue || ""),
    items
  };
});

const age = (r) => (now.getTime() - r.deliveredAt) / DAY;
const due = reminders.filter((r) => r.deliveredAt && age(r) >= REORDER_DAYS);
console.log(`${now.toISOString()}: ${reminders.length} pending reminder(s), ${due.length} due.`);
if (!due.length) process.exit(0);

// ---------- mark sent (once), then push ----------
async function markSent(r, result) {
  await fsPost(":commit", {
    writes: [{
      update: { name: r.name, fields: { sent: { booleanValue: true }, result: { stringValue: result.slice(0, 300) } } },
      updateMask: { fieldPaths: ["sent", "result"] },
      updateTransforms: [{ fieldPath: "sentAt", setToServerValue: "REQUEST_TIME" }],
      currentDocument: { updateTime: r.updateTime }
    }]
  });
}

const reorderUrl = (items) => {
  const merged = new Map();
  for (const it of items) merged.set(it.offerId, Math.min(99, (merged.get(it.offerId) || 0) + Math.max(1, Math.round(it.qty) || 1)));
  const path = [...merged].slice(0, 30).map(([id, q]) => `${id}:${q}`).join(",");
  return `${STORE_URL}/#/reorder/${path}`;
};

async function push(pushId, items) {
  const res = await fetch("https://api.onesignal.com/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `${key.startsWith("os_v2_") ? "Key" : "Basic"} ${key}`
    },
    body: JSON.stringify({
      app_id: APP_ID,
      target_channel: "push",
      include_aliases: { external_id: [pushId] },
      headings: { en: TITLE, ar: TITLE },
      contents: { en: TEXT, ar: TEXT },
      url: reorderUrl(items)
    })
  });
  const body = await res.text();
  let json = {};
  try { json = JSON.parse(body); } catch {}
  // "All included players are not subscribed" = the customer never allowed notifications: nothing to retry
  return { ok: res.ok && !!json.id, status: res.status, body: body.slice(0, 200) };
}

const byCustomer = new Map();
let failed = 0;
for (const r of due) {
  if (age(r) > REORDER_DAYS + MAX_LATE_DAYS || !/^[0-9a-f]{64}$/.test(r.pushId) || !r.items.length) {
    console.log(`skip ${r.name.split("/").pop().slice(0, 10)}: ${age(r) > REORDER_DAYS + MAX_LATE_DAYS ? "too late" : "no target/items"}`);
    if (!dryRun) await markSent(r, "skipped").catch((e) => { failed++; console.error(e.message); });
    continue;
  }
  if (!byCustomer.has(r.pushId)) byCustomer.set(r.pushId, []);
  byCustomer.get(r.pushId).push(r);
}

for (const [pushId, list] of byCustomer) {
  const items = list.flatMap((r) => r.items);
  const label = pushId.slice(0, 10);
  if (dryRun) { console.log(`DRY_RUN ${label}: ${list.length} order(s) -> ${reorderUrl(items)}`); continue; }
  const marked = [];
  for (const r of list) {
    try { await markSent(r, "sending"); marked.push(r); }
    catch (e) { failed++; console.error(`mark ${label}: ${e.message}`); }
  }
  if (!marked.length) continue;
  const res = await push(pushId, marked.flatMap((r) => r.items));
  console.log(`push ${label} (${marked.length} order(s)): ${res.ok ? "sent" : `not sent, OneSignal ${res.status} ${res.body}`}`);
}

console.log(`Done: ${byCustomer.size} customer(s).`);
if (failed) process.exit(1);
