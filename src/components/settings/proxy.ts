import { defaultProxyUrl } from '../../store/settings';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0']);
export const isLocalEndpoint = (baseUrl?: string): boolean => {
  if (!baseUrl) return false;
  try {
    return LOCAL_HOSTS.has(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
};

export const isNetworkOrCorsError = (msg: string) => /Failed to fetch|Load failed|NetworkError|CORS|网络请求失败/i.test(msg);
export const isProxyTokenError = (msg: string) => /proxy token|代理令牌/i.test(msg);
export const isProxyHostError = (msg: string) => /not allowed|白名单/i.test(msg);

export async function probeProxy(url: string): Promise<boolean> {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) return false;
  try {
    const res = await fetch(`${clean}/health`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return false;
    const text = (await res.text()).trim().toLowerCase();
    return text === 'ok';
  } catch {
    return false;
  }
}

export async function detectAvailableProxy(currentProxyUrl?: string): Promise<string | null> {
  const candidates = [...new Set([currentProxyUrl?.trim(), defaultProxyUrl(), 'http://127.0.0.1:8787'].filter((x): x is string => !!x))];
  for (const c of candidates) {
    if (await probeProxy(c)) return c.replace(/\/+$/, '');
  }
  return null;
}
