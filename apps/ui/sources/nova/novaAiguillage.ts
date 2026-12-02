/**
 * Nova's aiguillage service on the PC sits beside the artefacts on the same host:
 * `https://<pc>/artefacts/` gives `https://<pc>/aiguillage/v1/<path>`. Null for an unusable address.
 */
export function novaAiguillageUrl(artefactsUrl: string, path: string): string | null {
  let url: URL;
  try {
    url = new URL(artefactsUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/u.test(url.protocol)) return null;
  return `${url.origin}/aiguillage/v1/${path.replace(/^\/+/u, '')}`;
}
