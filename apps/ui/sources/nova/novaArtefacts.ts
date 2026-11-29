import { z } from 'zod';

import { fetchWithTimeout } from '@/voice/runtime/fetchWithTimeout';

/** Nova: HTML pages served by the PC under `<base>/`, listed in `<base>/index.json`. */
export type NovaArtefact = Readonly<{ nom: string; titre: string; modifie: string | null; url: string }>;

const EntrySchema = z.object({
  nom: z.string().min(1),
  titre: z.string().nullish(),
  modifie: z.union([z.string(), z.number()]).nullish(),
});

function baseWithSlash(base: string): string {
  return base.trim().replace(/\/*$/u, '/');
}

export function novaArtefactsIndexUrl(base: string): string {
  return `${baseWithSlash(base)}index.json`;
}

/** Each path segment of `nom` is encoded; `..` segments are refused so a page stays under the base. */
export function novaArtefactUrl(base: string, nom: string): string | null {
  const segments = nom.split('/').filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === '..' || segment === '.')) return null;
  return `${baseWithSlash(base)}${segments.map(encodeURIComponent).join('/')}`;
}

function toTimestamp(value: string | null): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Valid entries of the index, most recently modified first. Invalid entries are skipped. */
export function parseNovaArtefactsIndex(base: string, json: unknown): NovaArtefact[] {
  if (!Array.isArray(json)) throw new Error('artefacts_invalid_index');
  const out: NovaArtefact[] = [];
  for (const raw of json) {
    const parsed = EntrySchema.safeParse(raw);
    if (!parsed.success) continue;
    const url = novaArtefactUrl(base, parsed.data.nom);
    if (!url) continue;
    const modifie = parsed.data.modifie === null || parsed.data.modifie === undefined
      ? null
      : typeof parsed.data.modifie === 'number'
        ? new Date(parsed.data.modifie < 1e12 ? parsed.data.modifie * 1000 : parsed.data.modifie).toISOString()
        : parsed.data.modifie;
    out.push({
      nom: parsed.data.nom,
      titre: parsed.data.titre?.trim() || parsed.data.nom,
      modifie,
      url,
    });
  }
  return out.sort((a, b) => toTimestamp(b.modifie) - toTimestamp(a.modifie));
}

export async function fetchNovaArtefacts(base: string, signal?: AbortSignal): Promise<NovaArtefact[]> {
  const response = await fetchWithTimeout(
    novaArtefactsIndexUrl(base),
    { headers: { Accept: 'application/json' }, cache: 'no-store', signal },
    15_000,
    'artefacts_timeout',
  );
  if (!response.ok) throw new Error(`artefacts_http_${response.status}`);
  return parseNovaArtefactsIndex(base, await response.json());
}
