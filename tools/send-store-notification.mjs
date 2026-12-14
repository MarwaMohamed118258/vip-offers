// Sends the daily store push notification through the OneSignal REST API.
// Used by .github/workflows/store-notifications.yml. No state file: everything is computed from the date.
//
// Schedule (UTC date):  day = days since START (2026-12-15 = health #1)
//   - only even days send (every other day); nothing before START
//   - n = day / 2                      -> send number
//   - category = CATEGORIES[n % 4]     -> health, motivation, dua, selfcare, health, ...
//   - message  = list[floor(n / 4) % list.length]
//     so each category walks through its messages in order and only repeats after all are used.
//
// Env:
//   ONESIGNAL_STORE_REST_KEY  (required unless DRY_RUN=true)
//   FORCE=true                 send even on an off day (uses the most recent send day's slot)
//   DRY_RUN=true               print what would be sent, don't call OneSignal
//   DATE=YYYY-MM-DD            pretend today is this date (testing)

import { readFileSync } from "node:fs";

const APP_ID = "720b3ebc-0dc5-48fa-a81c-f76bce909188";
const CLICK_URL = "https://offers-store-961c8.web.app";
const CATEGORIES = ["health", "motivation", "dua", "selfcare"];
const START = Date.UTC(2026, 11, 15); // first send day

const here = (p) => new URL(p, import.meta.url);
const messages = JSON.parse(readFileSync(here("./store-notifications.json"), "utf8"));
const manifest = JSON.parse(readFileSync(here("../store/manifest.json"), "utf8"));
const TITLE = manifest.name;

const env = process.env;
const force = env.FORCE === "true";
const dryRun = env.DRY_RUN === "true";

const now = env.DATE ? new Date(`${env.DATE}T00:00:00Z`) : new Date();
if (Number.isNaN(now.getTime())) throw new Error(`Bad DATE: ${env.DATE}`);
let day = Math.floor((now.getTime() - START) / 86_400_000);
if (day < 0 && force) day = 0; // manual test before the start: use the first message
if (day < 0) {
  console.log(`${now.toISOString().slice(0, 10)}: before the first send day, nothing to send.`);
  process.exit(0);
}

if (day % 2 !== 0) {
  if (!force) {
    console.log(`${now.toISOString().slice(0, 10)}: off day, nothing to send.`);
    process.exit(0);
  }
  day -= 1; // manual test on an off day: reuse yesterday's slot
}

const n = day / 2;
const category = CATEGORIES[n % CATEGORIES.length];
const list = messages[category];
if (!Array.isArray(list) || list.length === 0) throw new Error(`No messages for category "${category}"`);
const index = Math.floor(n / CATEGORIES.length) % list.length;
const text = list[index];

console.log(`Category: ${category} #${index + 1}/${list.length}`);
console.log(`Title: ${TITLE}`);
console.log(`Message: ${text}`);

if (dryRun) {
  console.log("DRY_RUN: not sending.");
  process.exit(0);
}

const key = env.ONESIGNAL_STORE_REST_KEY;
if (!key) throw new Error("ONESIGNAL_STORE_REST_KEY is not set");

const res = await fetch("https://api.onesignal.com/notifications", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    // New-style keys use "Key", legacy keys use "Basic"
    Authorization: `${key.startsWith("os_v2_") ? "Key" : "Basic"} ${key}`,
  },
  body: JSON.stringify({
    app_id: APP_ID,
    target_channel: "push",
    included_segments: ["Total Subscriptions"],
    headings: { en: TITLE, ar: TITLE },
    contents: { en: text, ar: text },
    url: CLICK_URL,
  }),
});

const body = await res.text();
console.log(`OneSignal ${res.status}: ${body}`);
if (!res.ok) process.exit(1);
const json = JSON.parse(body);
if (json.errors && (!json.id || json.id === "")) process.exit(1);
