/**
 * Nova: the one HTTP path to the PC's cerveau service (`https://<pc>/cerveau/...`, Bearer token typed
 * once in the Nova settings). The PC host comes from the artefacts address already configured.
 */
const TIMEOUT_MS = 15_000;

/** `https://<pc>/artefacts/` gives `https://<pc>/cerveau/<path>`. Null for an unusable address. */
export function novaCerveauUrl(artefactsUrl: string, path: string): string | null {
  let url: URL;
  try {
    url = new URL(artefactsUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/u.test(url.protocol)) return null;
  return `${url.origin}/cerveau/${path.replace(/^\/+/u, '')}`;
}

/** A bounded fetch: the PC answers in well under a second, 15 s means it is not there. */
export async function fetchCerveau(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export type NovaCerveauReponse =
  | Readonly<{ kind: 'ok'; body: unknown }>
  /** 401/403: the token is missing or wrong. */
  | Readonly<{ kind: 'jeton_refuse' }>
  /** The PC answered with an error (`{"error": "..."}`): 400, 404, 500… */
  | Readonly<{ kind: 'erreur'; status: number; message: string | null }>
  | Readonly<{ kind: 'injoignable' }>;

/** A JSON call to the cerveau API, with every failure as a value. */
export async function appelerCerveau(params: Readonly<{
  artefactsUrl: string;
  jeton: string;
  path: string;
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  fetchImpl?: typeof fetch;
}>): Promise<NovaCerveauReponse> {
  const url = novaCerveauUrl(params.artefactsUrl, params.path);
  if (!url) return { kind: 'injoignable' };
  const headers: Record<string, string> = { authorization: `Bearer ${params.jeton}` };
  if (params.body !== undefined) headers['content-type'] = 'application/json';
  let response: Response;
  try {
    response = await fetchCerveau(params.fetchImpl ?? fetch, url, {
      method: params.method ?? 'GET',
      headers,
      ...(params.body !== undefined ? { body: JSON.stringify(params.body) } : {}),
    });
  } catch {
    return { kind: 'injoignable' };
  }
  if (response.status === 401 || response.status === 403) return { kind: 'jeton_refuse' };
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === 'object' ? (body as { error?: unknown }).error : null;
    return { kind: 'erreur', status: response.status, message: typeof message === 'string' ? message : null };
  }
  return { kind: 'ok', body };
}
