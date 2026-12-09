/**
 * Nova: questions the Mac's ambient listening was unsure about (`carte` in the addressing journal).
 * The PC lists the ones still waiting (`GET /cerveau/v1/adressage/en-attente`, Bearer) and takes
 * Romain's answer (`POST /cerveau/adressage/<id>/oui|non`, answered with a 303 meant for a browser).
 */
import { fetchCerveau, novaCerveauUrl } from '../cerveau/novaCerveauHttp';

export type NovaQuestionEnAttente = Readonly<{
  id: string;
  /** ISO date of the sentence. */
  le: string;
  texte: string;
  score: number | null;
}>;

export function parseNovaQuestionsEnAttente(raw: unknown): NovaQuestionEnAttente[] {
  const liste = raw && typeof raw === 'object' ? (raw as { questions?: unknown }).questions : null;
  if (!Array.isArray(liste)) return [];
  const questions: NovaQuestionEnAttente[] = [];
  for (const entree of liste) {
    if (!entree || typeof entree !== 'object') continue;
    const { id, le, texte, score } = entree as Record<string, unknown>;
    const idTexte = typeof id === 'string' || typeof id === 'number' ? String(id).trim() : '';
    const phrase = typeof texte === 'string' ? texte.trim() : '';
    if (!idTexte || !phrase) continue;
    questions.push({
      id: idTexte,
      le: typeof le === 'string' ? le : '',
      texte: phrase,
      score: typeof score === 'number' && Number.isFinite(score) ? score : null,
    });
  }
  return questions;
}

export type NovaQuestionsResultat =
  | Readonly<{ kind: 'ok'; questions: NovaQuestionEnAttente[] }>
  /** 401/403: the token is missing or wrong. */
  | Readonly<{ kind: 'jeton_refuse' }>
  | Readonly<{ kind: 'injoignable' }>;

export async function fetchNovaQuestionsEnAttente(params: Readonly<{
  artefactsUrl: string;
  jeton: string;
  fetchImpl?: typeof fetch;
}>): Promise<NovaQuestionsResultat> {
  const url = novaCerveauUrl(params.artefactsUrl, 'v1/adressage/en-attente');
  if (!url) return { kind: 'injoignable' };
  try {
    const response = await fetchCerveau(params.fetchImpl ?? fetch, url, {
      method: 'GET',
      headers: { authorization: `Bearer ${params.jeton}` },
    });
    if (response.status === 401 || response.status === 403) return { kind: 'jeton_refuse' };
    if (!response.ok) return { kind: 'injoignable' };
    return { kind: 'ok', questions: parseNovaQuestionsEnAttente(await response.json()) };
  } catch {
    return { kind: 'injoignable' };
  }
}

/** Romain's answer. The 303 is the normal answer: the redirect is never followed. */
export async function repondreNovaQuestion(params: Readonly<{
  artefactsUrl: string;
  jeton: string;
  id: string;
  oui: boolean;
  fetchImpl?: typeof fetch;
}>): Promise<boolean> {
  const url = novaCerveauUrl(params.artefactsUrl, `adressage/${encodeURIComponent(params.id)}/${params.oui ? 'oui' : 'non'}`);
  if (!url) return false;
  try {
    const response = await fetchCerveau(params.fetchImpl ?? fetch, url, {
      method: 'POST',
      headers: { authorization: `Bearer ${params.jeton}` },
      redirect: 'manual',
    });
    // A browser hides a manual redirect behind an opaque answer (status 0).
    return response.type === 'opaqueredirect' || (response.status >= 200 && response.status < 400);
  } catch {
    return false;
  }
}
