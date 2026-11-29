import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import test from 'node:test';

const here = fileURLToPath(new URL('../', import.meta.url));
const app = process.env.DALI_TEST_APP_DIR || here;
const origin = 'https://dali.test';
const entry = (item, visit = randomUUID()) => '?' + new URLSearchParams({item, visit});

test('三幕合辑与乡建后端（隔离接口）', {timeout:90_000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'dali-check-'));
  const at = name => join(dir, name);
  let server, port;
  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode) return;
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
  t.after(async () => { await stop(); rmSync(dir, {recursive:true,force:true}); });
  async function start() {
    server = fork(fileURLToPath(new URL('fixture.mjs', import.meta.url)), [], {
      env: { ...process.env, DALI_MODE:'connected', DALI_BIND:'127.0.0.1', DALI_PORT:'0',
        DALI_DB:at('orders.sqlite'), DALI_ORIGIN:origin, DALI_WORK_URL:origin + '/',
        DALI_HTML:process.env.DALI_HTML || join(app,'第三幕快照.html'),
        RICE_API_ORIGIN:'https://xjdao.net', RICE_FRONT_ORIGIN:'https://xjdao.net',
        RICE_POINT_ID:'3mzxroabg7i5s', RICE_PRICE:'1', RICE_ASSET_NAME:'DEMO', RICE_PAYEE_ACCOUNT_ID:'',
        SEMI_CLIENT_ID:'fixture-semi',SEMI_CLIENT_SECRET:'fixture-semi-secret',
        XJDAO_CLIENT_ID:'fixture-client', XJDAO_CLIENT_SECRET:'fixture-secret', RICE_PAYMENT_KEY:'fixture-payment',
        FIXTURE_SERVER:resolve(app,'server.mjs'), FIXTURE_DIR:dir },
      stdio:['ignore','ignore','pipe','ipc'],
    });
    let errors = '';
    server.stderr.on('data', data => {errors = (errors + data).slice(-1800);});
    port = await new Promise((done, reject) => {
      const failed = () => reject(Error('测试服务启动失败 ' + errors));
      server.once('error',reject);
      server.once('exit',failed);
      server.once('message', msg => {server.off('exit',failed); done(msg.port);});
    });
  }
  function browser() {
    let cookie = '';
    return async (path, method = 'GET', status = 200, data) => {
      const r = await new Promise((done, reject) => {
        const req = request({hostname:'127.0.0.1', port, path, method,
          headers:{host:'dali.test', origin, cookie, 'content-type':'application/json'}}, done);
        req.on('error',reject);
        req.end(data && JSON.stringify(data));
      });
      const chunks = [];
      for await (const chunk of r) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (r.headers['set-cookie']) cookie = r.headers['set-cookie'][0].split(';')[0];
      assert.equal(r.statusCode,status,method + ' ' + path + ' got ' + r.statusCode);
      return {body, location:r.headers.location, headers:r.headers};
    };
  }
  async function login(call, route, code, success = 303) {
    const {location} = await call(route,'POST',303);
    const auth = new URL(location);
    assert.equal(auth.origin, 'https://xjdao.net');
    assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
    assert.equal(auth.searchParams.get('redirect_uri'),origin+'/auth/xjdao/callback');
    const result = new URL(auth.searchParams.get('redirect_uri'));
    result.searchParams.set('state',auth.searchParams.get('state'));
    result.searchParams.set(code === 'deny' ? 'error' : 'code',code === 'deny' ? 'access_denied' : code);
    return call(result.pathname + result.search,'GET',success);
  }
  const settle = (id, status = 'succeeded') => {
    const order = JSON.parse(readFileSync(at(id),'utf8'));
    Object.assign(order,{status,transaction_id:status === 'succeeded' ? 'tx-'+id : null});
    writeFileSync(at(id),JSON.stringify(order));
  };
  async function buy(call,q) {
    const {location} = await call('/checkout'+q,'POST',303);
    const checkout = new URL(location);
    assert.equal(checkout.origin,'https://xjdao.net');
    assert.ok(checkout.pathname.startsWith('/point-checkout/'));
    return checkout.pathname.split('/').pop();
  }
  const receipt = id => '/rice/return?rice_order_id=' + id;
  const unlocked = async (call,q) => JSON.parse((await call('/entry-status'+q)).body).unlocked;

  await start();
  await t.test('选择 Semi、校验提供方、取消授权与重新登录',async () => {
    const call = browser();
    const choose = (await call('/login')).body.toString();
    assert.match(choose,/使用乡建 DAO 账号登录/);
    assert.match(choose,/使用 Semi 账号登录/);
    async function start() {
      const url = new URL((await call('/auth/semi/start','GET',303)).location);
      assert.equal(url.origin,'https://www.semi.im');
      assert.equal(url.searchParams.get('scope'),'openid profile');
      assert.equal(url.searchParams.get('redirect_uri'),origin+'/auth/semi/callback');
      assert.equal(url.searchParams.get('code_challenge_method'),'S256');
      return '?state='+url.searchParams.get('state');
    }
    const state = await start(), q = state+'&code=sample';
    await browser()('/auth/semi/callback'+q,'GET',400);
    await call('/auth/xjdao/callback'+q,'GET',400);
    await call('/auth/semi/callback'+q+'&code=extra','GET',400);
    assert.equal((await call('/auth/semi/callback'+q,'GET',303)).location,'/login');
    assert.deepEqual(JSON.parse((await call('/me')).body),{handle:'听众',provider:'semi'});
    await call('/auth/semi/callback'+q,'GET',400);
    await call('/logout?home=1','POST',303);
    await call('/auth/semi/callback'+await start()+'&error=access_denied');
    assert.equal(JSON.parse((await call('/me')).body).handle,null);
  });
  await t.test('作品账号入口可单独登录、显示昵称并退出', async () => {
    const call = browser();
    const game = (await call('/')).body.toString();
    const first = JSON.parse(game.match(/<script type="application\/json" id="first-source">([\s\S]*?)<\/script>/)[1]);
    assert.match(first.match(/<section id="welcome"[\s\S]*?<\/section>/)[0], /id="dali-user-link"/);
    assert.ok(!game.includes('<a id="dali-user-link"'));
    assert.ok((await call('/login')).body.includes('/auth/login'));
    assert.equal(JSON.parse((await call('/me')).body).handle,null);
    assert.equal((await login(call,'/auth/login','listener')).location,'/login');
    assert.equal(JSON.parse((await call('/me')).body).handle,'listener');
    assert.ok((await call('/login')).body.includes('listener'));
    assert.equal((await call('/logout?home=1','POST',303)).location,'/login');
    assert.equal(JSON.parse((await call('/me')).body).handle,null);
  });

  await t.test('未登录能浏览作品，取消登录保留在入口',async () => {
    const call = browser(), q = entry('dye');
    const page = (await call('/')).body.toString();
    for (const part of ['id="rice-gate"','id="square-dialog"','https://point-demo.xjdao.net/faucet','1 DEMO']) assert.ok(page.includes(part),part);
    for (const retired of ['canopy_scan', 'call-start', '摇铃找街坊']) {
      assert.equal(page.includes(retired), false, '服务仍在使用带有旧街景入口的合辑：' + retired);
    }
    assert.equal((await call('/rice-coin.png')).headers['content-type'],'image/png');
    for (const id of ['rushan','dye','pawn']) {
      assert.equal(await unlocked(call,entry(id)),false);
      await call('/experience.js'+entry(id),'GET',403);
    }
    assert.match((await login(call,'/auth/start'+q,'deny',200)).body.toString(),/已取消授权/);
    await call('/checkout'+q,'POST',401);
  });

  await t.test('烤乳扇、扎染及混音台单次收费，当铺信物卡免费，重复回跳仅入账一次',async () => {
    const call = browser(), other = browser(), ids = new Set();
    await login(call,'/auth/start','listener');
    await login(other,'/auth/start','neighbor');
    for (const item of ['rushan','dye','pawn','rushan']) {
      const q = entry(item);
      assert.equal(await unlocked(call,q),false);
      const [a,b] = await Promise.all([buy(call,q),buy(call,q)]);
      assert.equal(a,b);
      assert.ok(!ids.has(a)); ids.add(a);
      await call(receipt(a),'GET',303);
      await call('/admit'+q,'POST',409);
      settle(a);
      await other(receipt(a),'GET',404);
      await call(receipt(a),'GET',303);
      await call(receipt(a),'GET',303);
      new Script((await call('/experience.js'+q)).body.toString());
      const receiptPage = (await call('/account'+q)).body.toString();
      assert.ok(receiptPage.includes(item === 'pawn' ? 'href="/#act2"' : 'href="/#act1"'));
      await Promise.all([call('/admit'+q,'POST',204),call('/admit'+q,'POST',204)]);
      assert.equal(await unlocked(call,entry(item)),false);
      assert.equal(await unlocked(other,q),false);
      assert.match((await call('/download'+q)).headers['content-disposition'],/^attachment;/);
      // The historic third ticket ID opens the mixer. The pawnshop's printable card is public.
      if (item === 'pawn') {
        assert.match((await other('/account'+q)).body.toString(),/大集混音台/);
        await browser()('/download'+q);
      } else {
      await other('/download'+q,'GET',item === 'pawn' ? 200 : 403);
      }
    }
  });

  await t.test('收银台建单回包丢失后恢复原订单，已过期订单可重新购买',async () => {
    const call = browser(), q = entry('dye');
    await login(call,'/auth/start','potter');
    const before = readdirSync(dir).filter(n=>n.startsWith('intent-')).length;
    writeFileSync(at('drop-checkout-reply'),'');
    await call('/checkout'+q,'POST',502);
    const id = await buy(call,q);
    assert.equal(readdirSync(dir).filter(n=>n.startsWith('intent-')).length,before+1);
    settle(id,'expired'); await call(receipt(id),'GET',303);
    assert.equal(await unlocked(call,q),false);
    assert.notEqual(await buy(call,q),id);
  });

  await t.test('烤乳扇付款后服务重启，登录原账号可从原回跳恢复一次入场',async () => {
    const call = browser(), q = entry('rushan');
    await login(call,'/auth/start','griller');
    const id = await buy(call,q);
    settle(id);
    await stop(); await start();
    const back = (await call(receipt(id))).body.toString();
    const action = back.match(/<form method="post" action="([^"]+)"/)?.[1].replaceAll('&amp;','&');
    assert.ok(action,'付款回跳应保留重新登录入口');
    const session = await login(call,action,'griller');
    assert.equal(session.location,receipt(id));
    const returned = await call(session.location,'GET',303);
    assert.equal(new URL(returned.location,origin).searchParams.get('item'),'rushan');
    assert.equal(await unlocked(call,q),true);
    await call('/admit'+q,'POST',204);
    assert.equal(await unlocked(call,entry('rushan')),false);
  });

  await t.test('直接分享需用户授权，提交后断线重试仅保留一帖',async () => {
    const call = browser(), data = {operation:randomUUID(),text:'测试声音信物'};
    await login(call,'/auth/start','musician');
    await call('/api/share','POST',401,data);
    await login(call,'/auth/share','musician-share',200);
    writeFileSync(at('drop-post-reply'),'');
    await call('/api/share','POST',502,data);
    const a = await call('/api/share','POST',200,data);
    assert.equal(JSON.parse(a.body).postUrl,'https://xjdao.net/post/'+data.operation);
    assert.deepEqual((await call('/api/share','POST',200,data)).body,a.body);
    assert.deepEqual(readdirSync(dir).filter(n=>n.startsWith('post-')),['post-'+data.operation]);
  });
});
