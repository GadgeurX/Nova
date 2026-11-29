import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fetchNovaArtefacts, novaArtefactUrl, parseNovaArtefactsIndex } from './novaArtefacts';

let server: Server;
let base: string;
let index: unknown = [];

beforeEach(async () => {
  server = createServer((req, res) => {
    if (req.url === '/artefacts/index.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(index));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/artefacts`;
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('Nova artefacts', () => {
  it('lists the pages of the index, newest first, with their URL', async () => {
    index = [
      { nom: 'ancien.html', titre: 'Ancien', modifie: '2026-11-01T10:00:00Z' },
      { nom: 'rapport du jour.html', titre: 'Rapport', modifie: '2026-11-28T10:00:00Z' },
      { nom: 'sans-titre.html' },
      { titre: 'invalide' },
    ];
    const list = await fetchNovaArtefacts(base);
    expect(list.map((a) => a.titre)).toEqual(['Rapport', 'Ancien', 'sans-titre.html']);
    expect(list[0]!.url).toBe(`${base}/rapport%20du%20jour.html`);
  });

  it('never builds a URL outside the artefacts folder', () => {
    expect(novaArtefactUrl('https://x/artefacts/', '../secret.html')).toBeNull();
    expect(novaArtefactUrl('https://x/artefacts', 'dossier/page.html')).toBe('https://x/artefacts/dossier/page.html');
  });

  it('rejects an index that is not a list', () => {
    expect(() => parseNovaArtefactsIndex(base, { pages: [] })).toThrow('artefacts_invalid_index');
  });
});
