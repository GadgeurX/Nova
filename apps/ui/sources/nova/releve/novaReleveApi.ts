import { novaAiguillageUrl } from '../novaAiguillage';

/**
 * Nova's relève on the PC (`POST /aiguillage/v1/coordinatrice/relever`): Nova summarizes the
 * coordinator conversation, writes the durable facts to its memory, starts a new coordinator session
 * and archives the old one. The app only asks for it and switches to the new session.
 */
export type NovaReleveResult = Readonly<{
  ancienneSession: string;
  nouvelleSession: string;
  titre: string | null;
  /** Markdown, 4 to 10 bullets. */
  resume: string;
  /** One short sentence for the voice. */
  phrase: string;
  memoireAjoutes: ReadonlyArray<Readonly<{ fichier: string; fait: string }>>;
  enfants: ReadonlyArray<Readonly<{ id: string; titre: string; etat: string }>>;
}>;

export type NovaCoordinatriceState = Readonly<{
  courante: string | null;
  releveEnCours: boolean;
  derniereReleve: NovaReleveResult | null;
}>;

export type NovaReleveResponse =
  | Readonly<{ kind: 'ok'; result: NovaReleveResult }>
  /** The HTTP status (400, 404, 409, 502…) with Nova's message. */
  | Readonly<{ kind: 'http_error'; status: number; message: string | null }>
  /** No answer: network cut or the 150 s limit. The relève may still have happened. */
  | Readonly<{ kind: 'no_answer' }>;

/** Nova takes 45 to 60 s (it reads and summarizes the whole conversation). */
export const NOVA_RELEVE_TIMEOUT_MS = 150_000;
const NOVA_STATE_TIMEOUT_MS = 15_000;

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseNovaReleveResult(raw: unknown): NovaReleveResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, any>;
  const ancienneSession = str(obj.ancienneSession);
  const nouvelleSession = str(obj.nouvelleSession);
  if (!ancienneSession || !nouvelleSession) return null;
  const ajoutes = Array.isArray(obj.memoire?.ajoutes) ? obj.memoire.ajoutes : [];
  const enfants = Array.isArray(obj.enfants) ? obj.enfants : [];
  return {
    ancienneSession,
    nouvelleSession,
    titre: str(obj.titre) || null,
    resume: str(obj.resume),
    phrase: str(obj.phrase),
    memoireAjoutes: ajoutes
      .map((entry: any) => ({ fichier: str(entry?.fichier), fait: str(entry?.fait) }))
      .filter((entry: { fait: string }) => entry.fait),
    enfants: enfants
      .map((entry: any) => ({ id: str(entry?.id), titre: str(entry?.titre), etat: str(entry?.etat) }))
      .filter((entry: { id: string; titre: string }) => entry.id || entry.titre),
  };
}

async function fetchWithTimeout(fetchImpl: typeof fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function postNovaReleve(params: Readonly<{
  artefactsUrl: string;
  sessionId: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}>): Promise<NovaReleveResponse> {
  const url = novaAiguillageUrl(params.artefactsUrl, 'coordinatrice/relever');
  if (!url) return { kind: 'http_error', status: 0, message: null };
  let response: Response;
  try {
    response = await fetchWithTimeout(params.fetchImpl ?? fetch, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: params.sessionId }),
    }, params.timeoutMs ?? NOVA_RELEVE_TIMEOUT_MS);
  } catch {
    return { kind: 'no_answer' };
  }
  const body: any = await response.json().catch(() => null);
  if (response.ok) {
    const result = parseNovaReleveResult(body);
    // A 200 without a usable new session: treated like a lost answer, the state tells the truth.
    return result ? { kind: 'ok', result } : { kind: 'no_answer' };
  }
  return { kind: 'http_error', status: response.status, message: str(body?.error) || null };
}

export async function getNovaCoordinatriceState(params: Readonly<{
  artefactsUrl: string;
  fetchImpl?: typeof fetch;
}>): Promise<NovaCoordinatriceState | null> {
  const url = novaAiguillageUrl(params.artefactsUrl, 'coordinatrice');
  if (!url) return null;
  try {
    const response = await fetchWithTimeout(params.fetchImpl ?? fetch, url, { method: 'GET' }, NOVA_STATE_TIMEOUT_MS);
    if (!response.ok) return null;
    const body: any = await response.json();
    return {
      courante: str(body?.courante) || null,
      releveEnCours: body?.releveEnCours === true,
      derniereReleve: parseNovaReleveResult(body?.derniereReleve),
    };
  } catch {
    return null;
  }
}
