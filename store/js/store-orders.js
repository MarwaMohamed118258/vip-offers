// نسخة تلقائية من /js/store-orders.js (node tools/sync-store.mjs) — متعدّليش هنا
// حالات طلبات Offers Store: تغيير الحالة (الأدمن والمشرفين)، و«استلمت طلبي» (العميل)، وتذكير إعادة الطلب بعد 25 يوم
// store/js/store-orders.js نسخة تلقائية من الملف ده: node tools/sync-store.mjs
//
// تذكير إعادة الطلب: لما الطلب يبقى «اتسلّم» بنعمل reorderReminders/{sha256(orderId)} فيه:
//   pushId (sha256 من كود العميل، نفس الـ external_id اللي التطبيق بيعمله login بيه في OneSignal)،
//   والعروض والكميات، ووقت التسليم. GitHub Actions (tools/send-reorder-reminders.mjs) بيبعت الإشعار بعد 25 يوم مرة واحدة.
//   المستند مفيهوش رقم الطلب ولا كود العميل ولا بيانات شخصية (الاتنين متشفّرين sha256).
import { doc, getDoc, writeBatch, serverTimestamp, deleteField } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { STORE_DELIVERED } from "./store-shared.js";

export const REORDER_DAYS = 25;
export const SHIPPED = "اتشحن";

// الحالة زي ما العميل بيشوفها: received (استلمنا طلبك) ← shipped ← delivered، أو cancelled
export function customerStage(status) {
  if (status === STORE_DELIVERED) return "delivered";
  if (status === SHIPPED) return "shipped";
  if (status === "ملغي") return "cancelled";
  return "received";
}

const CID_RE = /^[A-Za-z0-9]{24,64}$/;

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// الـ external_id بتاع العميل في OneSignal (مش كود العميل نفسه، عشان الكود ده هو مفتاح بياناته)
export const pushIdFor = (customerId) => sha256Hex("store-push:" + customerId);
const reminderIdFor = (orderId) => sha256Hex("store-reorder:" + orderId);

const qtyOf = (q) => Math.min(99, Math.max(1, Math.round(Number(q) || 1)));
// المنتج بالقطعة في السلة بيتكتب «p-» + id المنتج (والعرض بالـ id بتاعه زي ما هو)
export const PRODUCT_KEY = "p-";
export const cartKeyOf = (it) => (it.productId ? PRODUCT_KEY + String(it.productId) : String(it.offerId || ""));
const followItems = (order) => (order.items || []).slice(0, 50)
  .map((it) => ({ offerId: cartKeyOf(it), qty: qtyOf(it.qty), name: String(it.name || "") }));
const reorderItems = (order) => (order.items || []).slice(0, 50)
  .map((it) => ({ offerId: cartKeyOf(it).slice(0, 66), qty: qtyOf(it.qty) }))
  .filter((it) => it.offerId);

async function reminderFor(db, order) {
  const items = reorderItems(order);
  if (!CID_RE.test(String(order.customerId || "")) || !items.length) return null;
  const ref = doc(db, "reorderReminders", await reminderIdFor(order.id));
  const snap = await getDoc(ref);
  return { ref, snap, items, pushId: await pushIdFor(order.customerId) };
}

// الأدمن أو المشرف بيغيّر الحالة. by = إيميل اللي غيّرها
export async function setOrderStatus(db, order, status, by) {
  const was = order.status === STORE_DELIVERED, will = status === STORE_DELIVERED;
  const batch = writeBatch(db);
  const patch = { status, statusAt: serverTimestamp(), updatedBy: String(by || "") };
  if (will && !was) patch.deliveredAt = serverTimestamp();
  if (was && !will) { patch.deliveredAt = deleteField(); patch.followedUpAt = deleteField(); }
  batch.update(doc(db, "consumerOrders", order.id), patch);

  const cid = String(order.customerId || "");
  if (CID_RE.test(cid) && will !== was) {
    // storeFollowups/{customerId}: رسالة المتابعة جوه التطبيق بعد 30 يوم
    const fref = doc(db, "storeFollowups", cid);
    if (will) batch.set(fref, { orderId: order.id, deliveredAt: serverTimestamp(), items: followItems(order) });
    else {
      const cur = await getDoc(fref);
      if (cur.exists() && cur.data().orderId === order.id) batch.delete(fref);
    }
    // تذكير إعادة الطلب (لو اتبعت قبل كده بنسيبه زي ما هو: مرة واحدة بس لكل طلب)
    const r = await reminderFor(db, order);
    if (r && !(r.snap.exists() && r.snap.data().sent === true)) {
      if (will) batch.set(r.ref, { pushId: r.pushId, items: r.items, deliveredAt: serverTimestamp(), sent: false });
      else if (r.snap.exists()) batch.delete(r.ref);
    }
  }
  await batch.commit();
}

// العميل: «استلمت طلبي» على طلب «اتشحن» (order = مستند الطلب كامل، والعميل جايبه بالـ ID بتاعه)
export async function customerReceived(db, order) {
  const batch = writeBatch(db);
  const now = serverTimestamp();
  batch.update(doc(db, "consumerOrders", order.id), { status: STORE_DELIVERED, statusAt: now, deliveredAt: now, receivedBy: "customer" });
  const cid = String(order.customerId || "");
  if (CID_RE.test(cid)) {
    batch.set(doc(db, "storeFollowups", cid), { orderId: order.id, deliveredAt: now, items: followItems(order) });
    const r = await reminderFor(db, order);
    if (r && !r.snap.exists()) batch.set(r.ref, { pushId: r.pushId, items: r.items, deliveredAt: now, sent: false });
  }
  await batch.commit();
}
