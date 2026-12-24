const enc = new TextEncoder();
export function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const un64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const key = env => crypto.subtle.importKey('raw', un64(env.GMAIL_ENCRYPTION_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(env, value, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, await key(env), enc.encode(value));
  return b64(iv) + '.' + b64(new Uint8Array(data));
}
export async function open(env, value, context) {
  const [iv, data] = value.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(iv), additionalData: enc.encode(context) }, await key(env), un64(data));
  return new TextDecoder().decode(plain);
}
export async function indexKey(env) {
  const material = await crypto.subtle.importKey('raw', un64(env.GMAIL_ENCRYPTION_KEY), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('lic-portfolio-v1'),
    info: enc.encode('portfolio-index') }, material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
}
export async function indexHash(key, agent, value) {
  return b64(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(agent + ':' + value))));
}
