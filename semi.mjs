export const semiIssuer = 'https://api.semi.im';

export function semiAvailable(env) {
  return Boolean(env.SEMI_CLIENT_ID && env.SEMI_CLIENT_SECRET);
}

export function semiAuthorization(env, origin, state, challenge) {
  if (!semiAvailable(env)) throw Object.assign(Error('Semi 登录等待应用所有者完成登记。'), {status:503});
  const url = new URL('https://www.semi.im/oauth/authorize');
  url.search = new URLSearchParams({
    client_id:env.SEMI_CLIENT_ID, redirect_uri:origin + '/auth/semi/callback',
    response_type:'code', scope:'openid profile', state,
    code_challenge_method:'S256', code_challenge:challenge
  }).toString();
  return url.href;
}

export async function semiProfile(env, origin, code, verifier) {
  const request = async (path, options) => {
    const response = await fetch(semiIssuer + path, {
      ...options, redirect:'error', signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) throw Object.assign(Error('Semi 授权未完成，请重新登录。'), {status:502});
    return response.json();
  };
  const result = await request('/oauth/token', {method:'POST', body:new URLSearchParams({
    grant_type:'authorization_code', client_id:env.SEMI_CLIENT_ID, client_secret:env.SEMI_CLIENT_SECRET,
    redirect_uri:origin + '/auth/semi/callback', code, code_verifier:verifier
  })});
  if (result.token_type?.toLowerCase() !== 'bearer' || typeof result.access_token !== 'string' || !result.access_token)
    throw Object.assign(Error('Semi 未返回有效的授权结果。'), {status:502});
  const profile = await request('/oauth/userinfo', {headers:{authorization:'Bearer ' + result.access_token}});
  const sub = typeof profile.sub === 'string' ? profile.sub.trim() : Number.isSafeInteger(profile.sub) ? String(profile.sub) : '';
  if (!sub) throw Object.assign(Error('Semi 未返回账号标识。'), {status:502});
  return {sub, handle:typeof profile.handle === 'string' && profile.handle.trim() ? profile.handle.trim() : sub};
}

export function validOAuthResponse(params) {
  return params.getAll('state').length === 1 && !!params.get('state') &&
    ((params.getAll('code').length === 1 && !!params.get('code') && !params.has('error')) ||
     (params.getAll('error').length === 1 && !!params.get('error') && !params.has('code')));
}
