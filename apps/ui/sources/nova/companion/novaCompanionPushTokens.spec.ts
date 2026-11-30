import { describe, expect, it, vi } from 'vitest';

import { novaActivityTokenUrl, sendNovaActivityToken } from './novaCompanionPushTokens';

describe('novaActivityTokenUrl', () => {
  it('points at the aiguillage service on the artefacts host', () => {
    expect(novaActivityTokenUrl('https://nova.tail9bf1b2.ts.net/artefacts/')).toBe('https://nova.tail9bf1b2.ts.net/aiguillage/v1/activite/jeton');
  });
  it('rejects anything that is not an http url', () => {
    expect(novaActivityTokenUrl('pas une url')).toBeNull();
    expect(novaActivityTokenUrl('file:///x')).toBeNull();
  });
});

describe('sendNovaActivityToken', () => {
  it('posts the token in the shape the PC expects', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    const ok = await sendNovaActivityToken('https://pc.example/artefacts/', { type: 'activite', token: 'ab12', env: 'sandbox' }, 'Nova', fetchImpl as unknown as typeof fetch);
    expect(ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://pc.example/aiguillage/v1/activite/jeton');
    expect(JSON.parse(String(init.body))).toEqual({ type: 'activite', jeton: 'ab12', env: 'sandbox', nomCompagnon: 'Nova' });
  });
});
