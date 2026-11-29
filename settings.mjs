import { fileURLToPath } from 'node:url';

const env = process.env;
export const localFile = name => fileURLToPath(new URL(name, import.meta.url));
export const mock = (env.DALI_MODE || 'local') === 'local';
if (!mock && env.DALI_MODE !== 'connected') throw Error('DALI_MODE 应为 local 或 connected');
export const port = Number(env.DALI_PORT || env.PORT || 18643);
export const bind = mock ? '127.0.0.1' : env.DALI_BIND || '127.0.0.1';
function required(key) {
  if (!env[key]) throw Error('缺少配置 ' + key);
  return env[key];
}
function httpsOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw Error('请提供完整的 HTTPS origin');
  return url.origin;
}
export const origin = mock ? 'http://127.0.0.1:' + port : httpsOrigin(required('DALI_ORIGIN'));
export const riceApi = mock ? origin : httpsOrigin(required('RICE_API_ORIGIN'));
export const riceFront = mock ? origin : httpsOrigin(required('RICE_FRONT_ORIGIN'));
export const clientId = mock ? '' : required('XJDAO_CLIENT_ID');
export const clientSecret = mock ? '' : required('XJDAO_CLIENT_SECRET');
export const paymentKey = mock ? '' : required('RICE_PAYMENT_KEY');
export const pointId = mock ? 'local-test-point' : required('RICE_POINT_ID');
export const payee = mock ? '' : (env.RICE_PAYEE_ACCOUNT_ID || '');
export const amount = mock ? '1' : required('RICE_PRICE');
if (!/^[1-9]\d{0,18}$/.test(amount) || BigInt(amount) > 9223372036854775807n) throw Error('积分价格无效');
export const entryAmount = item => item === 'pawn' ? '1' : amount;
export const assetName = mock ? '测试积分' : required('RICE_ASSET_NAME');
export const database = env.DALI_DB || localFile(mock ? 'local.sqlite' : 'connected.sqlite');
export const work = env.DALI_HTML || localFile('第三幕快照.html');
export const publicUrl = mock ? '' : env.DALI_WORK_URL || origin + '/';
if (publicUrl) {
  const url = new URL(publicUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || publicUrl.length > 250)
    throw Error('作品需使用简短、公开的 HTTPS 固定网址');
}
export async function riceRequest(path, options) {
  const response = await fetch(riceApi + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Object.assign(Error('乡建服务返回 ' + response.status), {upstreamStatus:response.status});
  return response.json();
}
