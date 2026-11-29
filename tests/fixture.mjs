// This test process services every outgoing API request in memory. Only the test's
// temporary directory survives a merchant-server restart.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { once } from 'node:events';

const fixtureFile = name => join(process.env.FIXTURE_DIR, name);
const readRecord = name => JSON.parse(readFileSync(fixtureFile(name), 'utf8'));
const saveRecord = (name, value) => writeFileSync(fixtureFile(name), JSON.stringify(value));
function failOnce(name) {
  const flag = fixtureFile(name);
  if (!existsSync(flag)) return false;
  unlinkSync(flag);
  return true;
}

globalThis.fetch = async (url, options) => {
  const { origin, pathname } = new URL(url);
  if (origin === 'https://api.semi.im') {
    if (pathname === '/oauth/token') {
      assert.equal(options.body.get('client_secret'),'fixture-semi-secret');
      assert.equal(options.body.get('redirect_uri'),'https://dali.test/auth/semi/callback');
      assert.ok(options.body.get('code_verifier').length >= 43);
      return Response.json({access_token:'fixture-semi',token_type:'Bearer'});
    }
    assert.equal(pathname,'/oauth/userinfo');
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-semi');
    return Response.json({sub:17,handle:'听众'});
  }
  assert.equal(origin, 'https://xjdao.net');
  const auth = new Headers(options.headers).get('authorization');
  if (pathname === '/api/oauth/token') {
    const form = options.body;
    assert.equal(form.get('client_secret'), 'fixture-secret');
    assert.equal(form.get('redirect_uri'), 'https://dali.test/auth/xjdao/callback');
    assert.equal(form.get('grant_type'), 'authorization_code');
    assert.ok(form.get('code_verifier').length >= 43);
    const code = form.get('code');
    return Response.json({ access_token: code, token_type: 'Bearer', expires_in: 900,
      scope: code.endsWith('-share') ? 'identity profile posts:write' : 'identity profile' });
  }
  if (pathname === '/api/oauth/userinfo') {
    const sub = auth.split(' ')[1].split('-')[0];
    return Response.json({ sub, handle: sub });
  }
  if (pathname === '/v1/posts') {
    assert.ok(auth.endsWith('-share'));
    const id = new Headers(options.headers).get('idempotency-key');
    const name = 'post-' + id;
    const body = JSON.parse(options.body);
    assert.equal(body.article.url, 'https://dali.test/');
    if (existsSync(fixtureFile(name))) assert.deepEqual(readRecord(name), body);
    else saveRecord(name, body);
    if (failOnce('drop-post-reply')) throw Error('模拟提交成功后断线');
    return Response.json({ uri: 'at://fixture/' + id, cid: 'cid-' + id, post_url: origin + '/post/' + id }, {status:201});
  }
  assert.equal(auth, 'Bearer fixture-payment');
  if (pathname === '/v1/payment-intents' && options.method === 'POST') {
    const body = JSON.parse(options.body);
    assert.equal(body.amount, '1');
    const id = 'intent-' + body.external_order_id;
    if (!existsSync(fixtureFile(id))) saveRecord(id, {
      ...body, id, amount:'1', point_id:'3mzxroabg7i5s', checkout_url:origin + '/point-checkout/' + id,
      status:'pending', transaction_id:null,
    });
    if (failOnce('drop-checkout-reply')) throw Error('模拟建单成功后断线');
    return Response.json({data:readRecord(id)}, {status:201});
  }
  assert.match(pathname, /^\/v1\/payment-intents\/intent-[\w-]+$/);
  return Response.json({data:readRecord(pathname.split('/').pop())});
};
const { server } = await import(pathToFileURL(process.env.FIXTURE_SERVER));
if (!server.listening) await once(server, 'listening');
process.send({port:server.address().port});
