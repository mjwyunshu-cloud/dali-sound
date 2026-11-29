import { semiAvailable, semiAuthorization, semiProfile, semiIssuer, validOAuthResponse } from './semi.mjs';
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { entryAmount, assetName, bind, clientId, clientSecret, localFile, mock, origin, pointId, port, publicUrl, riceApi, riceFront, riceRequest, work } from './settings.mjs';
import { admit, checkout, confirmLocal, hasReceipt, owns, publishPost, purchase, reconcile, recover, used } from './orders.mjs';
import { catalog } from './cards.mjs';
import { prepareGame } from './entrances.mjs';

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const random = () => randomBytes(32).toString('base64url');
const snapshot = readFileSync(work, 'utf8').replace('  switchAct(1);\n}\n</script>',
  "  switchAct(Number(location.hash.match(/^#act([123])$/)?.[1] || 1));\n}\n</script>");
if (!snapshot.includes('id="save-card"') || !snapshot.includes('id="pawnshop"') || snapshot.includes('id="square-dialog"'))
  throw Error('所选 HTML 缺少第三幕信物保存入口，或已经接入过分享');
const fragment = readFileSync(localFile('share.html'), 'utf8').replace('https://xjdao.xyz/compose',
  (mock ? 'https://xjdao.net' : riceFront) + '/compose').replace('id="square-dialog"',
  'id="square-dialog" data-account="enabled" data-publish="' + String(!mock) + '" data-work-url="' + escape(publicUrl) + '"');
const priceLabel = (item) => entryAmount(item) + ' ' + (mock ? '稻米（模拟）' : assetName);
const isContestDemo = !mock && riceFront === 'https://xjdao.net' && pointId === '3mzxroabg7i5s';
const gate = readFileSync(localFile('entry-gate.html'), 'utf8')
  .replace('__PRICE__', () => escape(priceLabel('rushan'))).replace('__MIXER_PRICE__', () => escape(priceLabel('pawn'))).replace('__LOCAL__', String(mock))
  .replace('__FAUCET__', isContestDemo ? '<a href="https://point-demo.xjdao.net/faucet" target="_blank" rel="noopener noreferrer">领取 10 DEMO（每个账号一次）↗</a>' : '');
const { game, controllers } = prepareGame(snapshot, gate + fragment, {
  coverAccount: readFileSync(localFile('login-link.html'), 'utf8'),
});
const coinArt = readFileSync(localFile('rice-coin.png'));
function itemPath(path, item, visit) {
  const params = new URLSearchParams({item});
  if (visit) params.set('visit',visit);
  return path + '?' + params;
}
const sessions = new Map();
const ttl = 8 * 3600000;
const callback = origin + '/auth/xjdao/callback';
const returnPath = id => '/rice/return?' + new URLSearchParams({rice_order_id:id});
function sessionId(req) {
  return (req.headers.cookie || '').match(/(?:^|;\s*)dali_session=([\w-]{43})(?:;|$)/)?.[1];
}
function newSession(res, account) {
  const id = random();
  const session = { account, expires: Date.now() + ttl };
  sessions.set(id, session);
  res.setHeader('Set-Cookie', 'dali_session=' + id + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800' + (mock ? '' : '; Secure'));
  return session;
}
function rule(value, status, message) {
  if (!value) throw Object.assign(Error(message), { status });
}
function page(res, title, body, status = 200) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(title) + ' · 大理声场</title><style>html{background:#191e20;color:#f2e5cf;color-scheme:dark;font:16px/1.65 system-ui}main{max-width:32em;margin:10vh auto;padding:24px}h1{font:normal 1.8em/1.3 KaiTi,STKaiti,serif}a{color:#efd098}button,.cta{font:inherit;border:1px solid #ac936a;padding:8px 16px;color:#f8e4bd;background:#282c2b;border-radius:5px;cursor:pointer}form{margin:1em 0}.mode{color:#d8b683;font-size:.85em}</style><main>' +
    (mock ? '<p class="mode">本机试玩 · 账号与积分均为模拟</p>' : '') + '<h1>' + escape(title) + '</h1>' + body + '</main></html>');
}
const postButton = (path, label) => '<form method="post" action="' + escape(path) + '"><button>' + escape(label) + '</button></form>';
function loginChoices(xjdaoPath, semiPath) {
  const xjdao = postButton(xjdaoPath, mock ? '体验乡建 DAO 账号登录' : '使用乡建 DAO 账号登录');
  const semi = mock || semiAvailable(process.env)
    ? postButton(semiPath, mock ? '体验 Semi 账号登录' : '使用 Semi 账号登录')
    : '<button type="button" disabled>使用 Semi 账号登录</button><p>Semi 暂未开通。</p>';
  return xjdao + semi;
}
function redirect(res, location) {
  res.writeHead(303, { location });
  res.end();
}
function owner(session) {
  rule(session.account, 401, '请先登录账号。');
  return JSON.stringify([session.account.provider === 'semi' ? semiIssuer : riceApi, session.account.sub]);
}
function accountPage(res, session, order, item, visit) {
  const product = catalog.get(item);
  const name = product.experience;
  const benefit = '<p>支付一次，体验一次' + name + '。</p>';
  if (!session.account) return page(res, name, benefit + '<p>' + escape(priceLabel(item)) + '</p>' + loginChoices(itemPath('/auth/start',item,visit),itemPath('/auth/semi/start',item,visit)));
  const heading = '<p>当前账号 ' + escape(session.account.handle || session.account.sub) + '</p>';
  let action;
  if (order?.status === 'succeeded') {
    const game = item === 'pawn' ? '/#act2' : '/#act1';
    const reopen = '<a target="_top" href="' + game + '">重新打开作品</a>';
    const restore = item === 'pawn' ? '打开混音台' : item === 'dye' ? '点 2026 年的扎染摊' : '点 1986 年烤乳扇的奶奶';
    const message = order.used_by ? '<p>这张入场券已使用。继续当前体验，请回到原来的作品页面。</p>'
      : '<p>已付款。切回刚才的作品页面即可入场。</p><p>如果已关闭原页面，重新打开作品后' + restore + '即可使用这张入场券。</p>';
    action = message + (order.used_by ? '<a target="_top" href="/">回到大理声场</a>' : reopen) +
      ' · <a class="cta" href="' + itemPath('/download', item) + '">' + escape(product.label) + '</a>';
  } else {
    const caption = order?.status === 'pending' ? '继续付款' : '前往收银台';
    action = '<p>本次体验 · ' + escape(priceLabel(item)) + '</p>' + postButton(itemPath('/checkout', item, visit), caption);
  }
  return page(res, name, heading + benefit + action + postButton(itemPath('/logout', item), '退出账号'));
}
async function handle(req, res) {
  rule(req.headers.host === new URL(origin).host, 403, '地址不符。');
  const url = new URL(req.url, origin);
  const path = url.pathname;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const get = req.method === 'GET';
  const post = req.method === 'POST';
  const item = url.searchParams.get('item') || 'pawn';
  const visit = url.searchParams.get('visit');
  const validVisit = typeof visit === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(visit);
  rule(catalog.has(item), 404, '此权益不存在。');
  rule(get || post, 405, '请求方法不正确。');
  if (post) rule(req.headers.origin === origin, 403, '请从本应用页面操作。');
  const sid = sessionId(req);
  let session = sessions.get(sid);
  if (!session || session.expires <= Date.now()) {
    sessions.delete(sid);
    session = newSession(res, null);
  }
  if (get && path === '/me') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({handle:session.account?.handle || session.account?.sub || null, provider:session.account?.provider || null}));
  }
  if (get && path === '/login') {
    const body = session.account
      ? '<p>已登录 ' + (session.account.provider === 'semi' ? 'Semi' : '乡建 DAO') + ' · ' + escape(session.account.handle || session.account.sub) + '</p>' + postButton('/logout?home=1','退出账号')
      : loginChoices('/auth/login','/auth/semi/start');
    return page(res, '账号登录', body + '<a href="/">回到大理声场</a>');
  }
  if (get && path === '/rice-coin.png') {
    res.writeHead(200, { 'content-type': 'image/png' });
    return res.end(coinArt);
  }
  if (get && path === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(game);
  }
  if (post && path === '/admit') {
    rule(validVisit,400,'请从体验入口进入。');
    rule(admit(owner(session),item,visit),409,'本次体验还没有已核验的付款。');
    res.writeHead(204);
    return res.end();
  }
  if (get && (path === '/entry-status' || path === '/experience.js')) {
    rule(validVisit,400,'请从体验入口进入。');
    const unlocked = !!session.account && !!(used(owner(session),item,visit) || purchase(owner(session), item)?.status === 'succeeded');
    if (path === '/entry-status') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({unlocked}));
    }
    rule(unlocked, 403, '请先解锁本项体验。');
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    return res.end(controllers.get(item));
  }
  if (get && path === '/account') {
    if (!validVisit) return redirect(res,itemPath('/account',item,randomUUID()));
    const order = session.account ? used(owner(session),item,visit) || await reconcile(purchase(owner(session), item)) : null;
    return accountPage(res, session, order, item, visit);
  }
  if (!mock && get && path === '/auth/share') {
    return page(res,'授权分享到乡建广场', postButton('/auth/share','使用乡建账号授权发帖'));
  }
  const semiStart = path === '/auth/semi/start';
  if (semiStart || path === '/auth/xjdao/start' || (post && (path === '/auth/start' || path === '/auth/login' || (!mock && path === '/auth/share')))) {
    if (semiStart && !mock) rule(semiAvailable(process.env),503,'Semi 登录尚待应用所有者完成登记。');
    const sharing = path === '/auth/share';
    const flow = { state: random(), verifier: random(), sharing, provider:semiStart ? 'semi' : 'xjdao', home:path === '/auth/login' || path === '/auth/xjdao/start' || (semiStart && !url.searchParams.has('item') && !url.searchParams.has('return_order')), item, visit:validVisit ? visit : randomUUID(), expires: Date.now() + 5 * 60000 };
    if (!sharing && url.searchParams.has('return_order')) {
      flow.returnOrder = url.searchParams.get('return_order');
      rule(flow.returnOrder && flow.returnOrder.length <= 255,400,'订单编号无效。');
    }
    session.flow = flow;
    if (mock) return redirect(res, '/local/authorize');
    const challenge = createHash('sha256').update(flow.verifier).digest('base64url');
    if (semiStart) return redirect(res,semiAuthorization(process.env,origin,flow.state,challenge));
    const link = new URL('/oauth/authorize', riceFront);
    link.search = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type: 'code',
      scope: sharing ? 'identity profile posts:write' : 'identity profile', state: flow.state, code_challenge_method: 'S256',
      code_challenge: challenge }).toString();
    return redirect(res, link.href);
  }
  if (mock && get && path === '/local/authorize') {
    rule(session.flow?.expires > Date.now(), 400, '登录请求已过期。');
    return page(res, session.flow.provider === 'semi' ? '模拟 Semi 账号授权' : '模拟乡建账号授权', '<p>用本机测试账号「声场听众」体验兑换流程。</p>' +
      postButton('/local/allow', '同意登录') + postButton('/local/deny', '取消登录'));
  }
  if (mock && post && ['/local/allow','/local/deny'].includes(path)) {
    rule(session.flow?.expires > Date.now(), 400, '请重新开始登录。');
    const flow = session.flow;
    flow.code = random();
    return redirect(res, '/auth/callback?state=' + flow.state + (path === '/local/allow' ? '&code=' + flow.code : '&error=access_denied'));
  }
  if (get && (path === '/auth/xjdao/callback' || path === '/auth/semi/callback' || (mock && path === '/auth/callback'))) {
    const flow = session.flow;
    rule(validOAuthResponse(url.searchParams) && flow && flow.expires > Date.now() && url.searchParams.get('state') === flow.state &&
      (mock && path === '/auth/callback' || path === '/auth/' + flow.provider + '/callback'), 400, '授权已失效，请重新登录。');
    delete session.flow;
    if (url.searchParams.has('error')) {
      const retry = flow.home ? '/login' : flow.returnOrder ? returnPath(flow.returnOrder) : itemPath('/account', flow.item, flow.visit);
      return page(res, '已取消授权', flow.sharing ? '<p>可以关闭此页，回到作品。</p>' : '<a href="' + escape(retry) + '">返回账号页</a>');
    }
    const code = url.searchParams.get('code');
    rule(code, 400, '缺少授权码。');
    let profile, publishing;
    if (mock) {
      rule(code === flow.code, 400, '授权码不正确。');
      profile = { sub: 'local-listener', handle: '声场听众' };
    } else if (flow.provider === 'semi') {
      profile = await semiProfile(process.env,origin,code,flow.verifier);
    } else {
      const token = await riceRequest('/api/oauth/token', { method: 'POST', body: new URLSearchParams({
        grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret,
        code, redirect_uri: callback, code_verifier: flow.verifier,
      }) });
      if (!token.access_token || token.token_type?.toLowerCase() !== 'bearer') throw Error('无法读取授权结果');
      profile = await riceRequest('/api/oauth/userinfo', { headers: { authorization: 'Bearer ' + token.access_token } });
      if (typeof profile.sub !== 'string' || !profile.sub) throw Error('缺少用户标识');
      if (flow.sharing) {
        rule(String(token.scope || '').split(/\s+/).includes('posts:write'),403,'当前账号未授权发帖。');
        publishing = {token:token.access_token, expires:Date.now() + (Number(token.expires_in) || 900) * 1000};
      }
    }
    sessions.delete(sid);
    const account = flow.sharing && session.account?.provider === 'semi'
      ? session.account : {sub:profile.sub, handle:profile.handle, provider:flow.provider};
    const authenticated = newSession(res,account);
    authenticated.publishing = publishing;
    if (flow.sharing) return page(res,'乡建发帖授权完成','<p>回到信物页，核对文案并点击「确认公开发布」。</p>');
    if (flow.home) return redirect(res,'/login');
    if (flow.returnOrder) return redirect(res, returnPath(flow.returnOrder));
    return redirect(res, itemPath('/account', flow.item, flow.visit));
  }
  if (post && path === '/logout') {
    sessions.delete(sid);
    newSession(res, null);
    return redirect(res, url.searchParams.get('home') === '1' ? '/login' : itemPath('/account', item));
  }
  if (post && path === '/checkout') {
    rule(validVisit,400,'请从体验入口发起本次付款。');
    const target = await checkout(owner(session), item, visit);
    return redirect(res, target || itemPath('/account', item, visit));
  }
  if (!mock && post && path === '/api/share') {
    const user = owner(session);
    rule(session.publishing?.expires > Date.now(),401,'请先授权发帖。');
    const parts = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      rule(size <= 8192,413,'分享内容过长。');
      parts.push(part);
    }
    let data;
    try { data = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { rule(false,400,'分享内容格式无效。'); }
    rule(data && typeof data.text === 'string' && data.text.trim().length > 0 && data.text.length <= 300 && /^[\w-]{36}$/.test(data.operation),400,'分享内容或操作标识无效。');
    let postUrl;
    try {
      postUrl = await publishPost(user,data.operation,{text:data.text,article:{url:publicUrl,title:'大理声场'}}, session.publishing.token);
    } catch (error) {
      if ([401,403].includes(error.upstreamStatus)) {
        delete session.publishing;
        rule(false,401,'发帖授权已过期，请重新授权。');
      }
      throw error;
    }
    res.writeHead(200,{'content-type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify({postUrl}));
  }
  if (mock && path.startsWith('/local/checkout/')) {
    const id = path.slice('/local/checkout/'.length);
    const order = owns(owner(session), id);
    rule(order && catalog.has(order.item), 404, '找不到可兑换的订单。');
    if (get) return page(res, '本地模拟收银台', '<p>' + escape(catalog.get(order.item).experience) + '入场 · ' + escape(order.amount) + ' 稻米（模拟）</p>' +
      postButton(path, '确认模拟付款') + '<a href="' + itemPath('/account', order.item) + '">暂不付款</a>');
    confirmLocal(owner(session), id);
    return redirect(res, '/rice/return?rice_order_id=' + encodeURIComponent(id));
  }
  if (get && path === '/rice/return') {
    const id = url.searchParams.get('rice_order_id');
    rule(id && id.length <= 255,400,'缺少有效订单编号。');
    if (!session.account) return page(res,'继续核验这笔付款','<p>请用开始这次体验的同一个账号登录。</p>' +
      loginChoices('/auth/start?' + new URLSearchParams({return_order:id}), '/auth/semi/start?' + new URLSearchParams({return_order:id})));
    const order = owns(owner(session), id);
    rule(order, 404, '找不到此账号的订单。');
    await reconcile(order);
    return redirect(res, itemPath('/account', order.item, order.used_by || order.requested_by));
  }
  if (get && path === '/download') {
    if (item !== 'pawn') rule(hasReceipt(owner(session), item), 403, '完成本项付款后即可下载。');
    const product = catalog.get(item);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': product.bytes.length,
      'content-disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(product.name) });
    return res.end(product.bytes);
  }
  rule(false, 404, '未找到页面。');
}
setInterval(() => {
  for (const [id, value] of sessions) if (value.expires <= Date.now()) sessions.delete(id);
  recover().catch(() => console.error('稍后将重新核验待付款订单'));
}, 15000).unref();
export const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    const status = error.status || 502;
    if (!error.status) console.error('接入服务请求失败', error.message);
    page(res, '暂时无法完成', '<p>' + escape(error.status ? error.message : '请返回账号页重试，支付结果以收银台核验为准。') +
      '</p><a href="/account">返回账号页</a>', status);
  });
}).on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error('端口已被占用，如已打开试玩，可从 ' + origin + ' 继续。');
  } else {
    console.error(error.message);
  }
  process.exitCode = 1;
}).listen(port, bind, () => {
  console.log('大理声场 · ' + origin + (mock ? ' · 本机模拟' : ' · 已配置外部服务'));
  if (mock && process.argv.includes('--open')) execFile('open', [origin]);
});
