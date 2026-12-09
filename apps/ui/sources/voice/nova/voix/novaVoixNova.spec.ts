import { describe, expect, it } from 'vitest';

import { choisirVoixNova, lireVoixExpo, lireVoixMac, trierVoix, type NovaVoixSysteme } from './novaVoixNova';

const AMELIE_PREMIUM: NovaVoixSysteme = { id: 'com.apple.voice.premium.fr-FR.Amelie', nom: 'Amélie', qualite: 'premium' };
const THOMAS: NovaVoixSysteme = { id: 'com.apple.voice.compact.fr-FR.Thomas', nom: 'Thomas', qualite: 'default' };
const AUDREY_AMELIOREE: NovaVoixSysteme = { id: 'com.apple.voice.enhanced.fr-FR.Audrey', nom: 'Audrey', qualite: 'enhanced' };

describe('Nova voice choice', () => {
  it('lists Premium voices first, then enhanced, then the others', () => {
    expect(trierVoix([THOMAS, AUDREY_AMELIOREE, AMELIE_PREMIUM]).map((v) => v.nom)).toEqual(['Amélie', 'Audrey', 'Thomas']);
  });

  it('defaults to an installed Premium voice, and to Kokoro when none is installed', () => {
    expect(choisirVoixNova('auto', [THOMAS, AMELIE_PREMIUM])).toBe(AMELIE_PREMIUM.id);
    expect(choisirVoixNova('auto', [THOMAS, AUDREY_AMELIOREE])).toBeNull();
    expect(choisirVoixNova('auto', [])).toBeNull();
  });

  it('keeps a chosen voice while installed, and goes back to Kokoro once it is gone', () => {
    expect(choisirVoixNova(THOMAS.id, [THOMAS, AMELIE_PREMIUM])).toBe(THOMAS.id);
    expect(choisirVoixNova(THOMAS.id, [AMELIE_PREMIUM])).toBeNull();
    expect(choisirVoixNova('kokoro', [AMELIE_PREMIUM])).toBeNull();
  });

  it("reads the Mac's voices, where a downloaded Premium voice shows as enhanced but says premium in its identifier", () => {
    expect(lireVoixMac([
      { id: 'com.apple.ttsbundle.siri_Daniel_fr-FR_premium', nom: 'Daniel (Enhanced)', langue: 'fr-FR', qualite: 'enhanced' },
      { id: 'com.apple.voice.enhanced.fr-FR.Audrey', nom: 'Audrey (Enhanced)', langue: 'fr-FR', qualite: 'enhanced' },
    ])).toEqual([
      { id: 'com.apple.ttsbundle.siri_Daniel_fr-FR_premium', nom: 'Daniel', qualite: 'premium' },
      { id: 'com.apple.voice.enhanced.fr-FR.Audrey', nom: 'Audrey', qualite: 'enhanced' },
    ]);
  });

  it("reads the iPhone's voices, where Premium shows only in the identifier", () => {
    expect(lireVoixExpo([
      { identifier: 'com.apple.voice.premium.fr-FR.Amelie', name: 'Amélie', quality: 'Default', language: 'fr-FR' },
      { identifier: 'com.apple.voice.enhanced.fr-CA.Chantal', name: 'Chantal', quality: 'Enhanced', language: 'fr-CA' },
      { identifier: 'com.apple.voice.compact.en-US.Samantha', name: 'Samantha', quality: 'Default', language: 'en-US' },
    ])).toEqual([
      AMELIE_PREMIUM,
      { id: 'com.apple.voice.enhanced.fr-CA.Chantal', nom: 'Chantal', qualite: 'enhanced' },
    ]);
  });
});
