/**
 * Proxy-aware fetch using undici's ProxyAgent (pre-installed).
 * Routes foreign domains through HTTP proxy (127.0.0.1:10809),
 * Chinese domains go direct (no proxy needed).
 */
import { fetch as undiciFetch, ProxyAgent } from 'undici';
import { URL } from 'node:url';

const HTTP_PROXY = process.env.HTTP_PROXY_URL || 'http://host.docker.internal:10809';

// Chinese domains and localhost should bypass proxy (direct connection)
const BYPASS_DOMAINS = new Set([
  'aiera.com.cn',
  'qbitai.com',
  'www.almosthuman.cn', // almosthuman.cn redirects to www, use www to bypass
  'localhost',
  '127.0.0.1',
  'host.docker.internal',
]);

function shouldBypassProxy(url: string): boolean {
  try {
    return BYPASS_DOMAINS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

export interface ProxyFetchResponse {
  ok: boolean;
  status: number;
  statusText?: string;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

// Reusable proxy agent (undici ProxyAgent handles keep-alive internally)
let _proxyAgent: ProxyAgent | null = null;
function getProxyAgent(): ProxyAgent {
  if (!_proxyAgent) {
    _proxyAgent = new ProxyAgent(HTTP_PROXY);
  }
  return _proxyAgent;
}

export function createProxyFetch(): (url: string, options?: Record<string, unknown>) => Promise<ProxyFetchResponse> {
  return async (url: string, options?: Record<string, unknown>): Promise<ProxyFetchResponse> => {
    const bypass = shouldBypassProxy(url);
    const fetchOptions: Record<string, unknown> = { ...options };

    if (!bypass) {
      fetchOptions['dispatcher'] = getProxyAgent();
    }

    fetchOptions['signal'] = AbortSignal.timeout(15000);
    const response = await undiciFetch(url, fetchOptions as Parameters<typeof undiciFetch>[1]);

    const status = response.status;
    const statusText = response.statusText;

    return {
      ok: response.ok,
      status,
      statusText,
      text: async () => response.text(),
      json: async () => response.json() as Promise<unknown>,
    };
  };
}
