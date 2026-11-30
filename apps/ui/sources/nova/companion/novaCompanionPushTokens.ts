import type { NovaCompanionPushToken } from './novaCompanionNative';

/**
 * Where the PC (Nova aiguillage service) takes the Live Activity push tokens. It sits beside the
 * artefacts on the same host: `https://<pc>/artefacts/` gives `https://<pc>/aiguillage/v1/activite/jeton`.
 */
export function novaActivityTokenUrl(artefactsUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(artefactsUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/u.test(url.protocol)) return null;
  return `${url.origin}/aiguillage/v1/activite/jeton`;
}

/** Sends one token to the PC. Resolves to true when the PC stored it. */
export async function sendNovaActivityToken(
  artefactsUrl: string,
  token: NovaCompanionPushToken,
  petName: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const target = novaActivityTokenUrl(artefactsUrl);
  if (!target) return false;
  const response = await fetchImpl(target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: token.type, jeton: token.token, env: token.env, nomCompagnon: petName }),
  });
  return response.ok;
}
