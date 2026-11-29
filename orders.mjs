import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { entryAmount, database, mock, origin, payee, paymentKey, pointId, riceApi, riceFront, riceRequest } from './settings.mjs';

const db = new DatabaseSync(database);
db.exec(`
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS environment (id INTEGER PRIMARY KEY, namespace TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS orders (
    attempt TEXT PRIMARY KEY, owner TEXT NOT NULL, item TEXT NOT NULL DEFAULT 'audio', amount TEXT NOT NULL, asset TEXT NOT NULL,
    remote TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'pending', tx TEXT UNIQUE,
    poll_after INTEGER NOT NULL DEFAULT 0, retries INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS mock_intents (
    attempt TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, paid INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS publications (
    operation TEXT PRIMARY KEY, owner TEXT NOT NULL, body TEXT NOT NULL,
    uri TEXT, cid TEXT, post_url TEXT
  );
`);
// Prevent local test purchases from granting access to a connected shop.
const namespace = JSON.stringify([mock, riceApi, pointId, payee]);
db.prepare('INSERT OR IGNORE INTO environment VALUES(1,?)').run(namespace);
if (db.prepare('SELECT namespace FROM environment WHERE id=1').get().namespace !== namespace)
  throw Error('此数据库属于另一积分环境，请使用单独的 DALI_DB');
if (!db.prepare('PRAGMA table_info(orders)').all().some(column => column.name === 'item'))
  db.exec("ALTER TABLE orders ADD COLUMN item TEXT NOT NULL DEFAULT 'audio'");
if (!db.prepare('PRAGMA table_info(orders)').all().some(column => column.name === 'used_by'))
  db.exec('ALTER TABLE orders ADD COLUMN used_by TEXT');
if (!db.prepare('PRAGMA table_info(orders)').all().some(column => column.name === 'requested_by'))
  db.exec('ALTER TABLE orders ADD COLUMN requested_by TEXT');
db.exec(`BEGIN;
  DROP INDEX IF EXISTS one_purchase;
  DROP INDEX IF EXISTS one_item_purchase;
  CREATE UNIQUE INDEX IF NOT EXISTS available_entry ON orders(owner,item) WHERE used_by IS NULL AND status IN ('pending','succeeded');
  CREATE UNIQUE INDEX IF NOT EXISTS paid_visit ON orders(owner,item,used_by) WHERE used_by IS NOT NULL;
  COMMIT;`);
const active = db.prepare("SELECT * FROM orders WHERE owner=? AND item=? AND used_by IS NULL AND status IN ('succeeded','pending')");
export const purchase = (owner, item) => active.get(owner, item);
export const used = (owner, item, visit) => db.prepare("SELECT * FROM orders WHERE owner=? AND item=? AND used_by=? AND status='succeeded'").get(owner,item,visit);
export const hasReceipt = (owner, item) => !!db.prepare("SELECT 1 FROM orders WHERE owner=? AND item=? AND status='succeeded' LIMIT 1").get(owner,item);
export function admit(owner,item,visit) {
  if (used(owner,item,visit)) return true;
  const result = db.prepare("UPDATE orders SET used_by=? WHERE owner=? AND item=? AND status='succeeded' AND used_by IS NULL").run(visit,owner,item);
  return result.changes === 1;
}
export const owns = (owner, remote) => db.prepare('SELECT * FROM orders WHERE owner=? AND remote=?').get(owner, remote);
export async function publishPost(owner, operation, payload, token) {
  const body = JSON.stringify(payload);
  db.prepare('INSERT OR IGNORE INTO publications(operation,owner,body) VALUES(?,?,?)').run(operation,owner,body);
  const row = db.prepare('SELECT * FROM publications WHERE operation=?').get(operation);
  if (row.owner !== owner || row.body !== body) throw Object.assign(Error('分享内容或账号已改变，请重新发起分享。'),{status:409});
  if (row.post_url) return row.post_url;
  const post = await riceRequest('/v1/posts',{
    method:'POST', body, headers:{authorization:'Bearer ' + token,'content-type':'application/json','Idempotency-Key':operation},
  });
  const link = new URL(post.post_url);
  if (!post.uri || !post.cid || link.origin !== riceFront || link.username || link.password) throw Error('发帖回执异常');
  db.prepare('UPDATE publications SET uri=?,cid=?,post_url=? WHERE operation=?').run(post.uri,post.cid,link.href,operation);
  return link.href;
}
const credentials = { authorization: 'Bearer ' + paymentKey };
const remotePath = '/v1/payment-intents';
function localIntent(order) {
  db.prepare('INSERT OR IGNORE INTO mock_intents(attempt,id) VALUES(?,?)').run(order.attempt, randomUUID());
  const row = db.prepare('SELECT * FROM mock_intents WHERE attempt=?').get(order.attempt);
  return { id: row.id, external_order_id: order.attempt, point_id: order.asset, amount: order.amount,
    status: row.paid ? 'succeeded' : 'pending', transaction_id: row.paid ? 'local-' + row.id : null,
    checkout_url: origin + '/local/checkout/' + row.id };
}
export function confirmLocal(owner, id) {
  if (!mock || !owns(owner, id)) throw Error('订单不存在');
  db.prepare('UPDATE mock_intents SET paid=1 WHERE id=?').run(id);
}
function matches(order, data) {
  if (!data || !data.id || data.external_order_id !== order.attempt || data.point_id !== order.asset ||
      data.amount !== order.amount || (order.remote && order.remote !== data.id) ||
      (payee && data.payee_account_id !== payee)) throw Error('支付订单核验未通过');
}
async function createIntent(order) {
  const data = mock ? localIntent(order) : (await riceRequest(remotePath, {
    method: 'POST', headers: { ...credentials, 'content-type': 'application/json' },
    body: JSON.stringify({ external_order_id: order.attempt, amount: order.amount }),
  })).data;
  matches(order, data);
  db.prepare('UPDATE orders SET remote=? WHERE attempt=?').run(data.id, order.attempt);
  return data;
}
export async function reconcile(order) {
  if (!order || order.status !== 'pending') return order;
  if (!order.remote) {
    await createIntent(order);
    order = db.prepare('SELECT * FROM orders WHERE attempt=?').get(order.attempt);
  }
  const data = mock ? localIntent(order) : (await riceRequest(remotePath + '/' + encodeURIComponent(order.remote), { headers: credentials })).data;
  matches(order, data);
  if (data.status === 'succeeded') {
    if (typeof data.transaction_id !== 'string' || !data.transaction_id.trim()) throw Error('缺少支付交易号');
    // This single durable write grants the download. Repeated callbacks grant the same entitlement.
    db.prepare("UPDATE orders SET status='succeeded',tx=? WHERE attempt=? AND status='pending'").run(data.transaction_id, order.attempt);
  } else if (['expired', 'canceled'].includes(data.status)) {
    db.prepare("UPDATE orders SET status=? WHERE attempt=? AND status='pending'").run(data.status, order.attempt);
  } else if (data.status !== 'pending') throw Error('未知支付状态');
  return db.prepare('SELECT * FROM orders WHERE attempt=?').get(order.attempt);
}
export async function checkout(owner, item, visit) {
  if (used(owner,item,visit)) return null;
  const current = await reconcile(purchase(owner, item));
  if (current?.status === 'succeeded' || used(owner,item,visit)) return null;
  db.prepare('INSERT OR IGNORE INTO orders(attempt,owner,item,amount,asset,requested_by) VALUES(?,?,?,?,?,?)')
    .run(randomUUID(), owner, item, entryAmount(item), pointId, visit);
  const order = purchase(owner, item);
  if (order.status === 'succeeded') return null;
  const data = await createIntent(order);
  const checkoutUrl = new URL(data.checkout_url);
  if (checkoutUrl.origin !== riceFront || checkoutUrl.username || checkoutUrl.password ||
      !checkoutUrl.pathname.startsWith(mock ? '/local/checkout/' : '/point-checkout/')) throw Error('收银台地址无效');
  return checkoutUrl.href;
}
let running = false;
export async function recover() {
  if (running) return;
  running = true;
  try {
    const due = db.prepare("SELECT * FROM orders WHERE status='pending' AND poll_after<=? ORDER BY poll_after LIMIT 12").all(Date.now());
    for (const order of due) {
      const delay = Math.min(300000, 15000 * 2 ** Math.min(order.retries, 5));
      db.prepare('UPDATE orders SET retries=retries+1,poll_after=? WHERE attempt=?').run(Date.now() + delay, order.attempt);
      try { await reconcile(order); } catch { console.error('一笔待付款订单将在下轮重新核验'); }
    }
  } finally { running = false; }
}
