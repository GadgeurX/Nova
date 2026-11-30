import { describe, expect, it } from 'vitest';

async function loadValidationModule() {
  const modulePath = './validatePetManifest';
  const mod = await import(modulePath).catch(() => null);
  expect(mod).not.toBeNull();
  if (!mod) throw new Error('expected validatePetManifest module');
  return mod;
}

describe('validatePetManifest', () => {
  it('accepts a bounded Codex-compatible manifest', async () => {
    const mod = await loadValidationModule();
    const result = mod.validatePetManifestBytes(Buffer.from(JSON.stringify({
      id: 'blink',
      displayName: 'Blink',
      description: 'Happier companion pet',
      spritesheetPath: 'spritesheet.webp',
    })));

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected manifest to validate');
    expect(result.manifest.id).toBe('blink');
  });

  it('rejects unsafe spritesheet paths', async () => {
    const mod = await loadValidationModule();

    for (const spritesheetPath of ['../spritesheet.webp', '/tmp/spritesheet.webp', 'https://example.test/pet.webp', 'nested/../../pet.png', 'nested/spritesheet.webp']) {
      const result = mod.validatePetManifestBytes(Buffer.from(JSON.stringify({
        id: 'blink',
        displayName: 'Blink',
        description: 'Happier companion pet',
        spritesheetPath,
      })));

      expect(result.ok).toBe(false);
      if (result.ok) throw new Error(`expected ${spritesheetPath} to be rejected`);
      expect(result.issues.map((issue: { code: string }) => issue.code)).toContain('spritesheet_path_unsafe');
    }
  });

  it('accepts Codex manifests with extra keys and drops keys outside the contract', async () => {
    const mod = await loadValidationModule();

    const result = mod.validatePetManifestBytes(Buffer.from(JSON.stringify({
      id: 'nova-byte',
      displayName: 'Nova Byte',
      description: 'Happier companion pet',
      spritesheetPath: 'spritesheet.webp',
      kind: 'creature',
      remoteUrl: 'https://example.test/spritesheet.webp',
    })));

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected Codex manifest with extra keys to validate');
    expect(result.manifest).toEqual({
      id: 'nova-byte',
      displayName: 'Nova Byte',
      description: 'Happier companion pet',
      spritesheetPath: 'spritesheet.webp',
    });
  });

  it('still rejects manifests missing contract fields', async () => {
    const mod = await loadValidationModule();

    const result = mod.validatePetManifestBytes(Buffer.from(JSON.stringify({
      id: 'blink',
      spritesheetPath: 'spritesheet.webp',
      kind: 'creature',
    })));

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected incomplete manifest to be rejected');
    expect(result.issues.map((issue: { code: string }) => issue.code)).toContain('manifest_invalid_shape');
  });
});
