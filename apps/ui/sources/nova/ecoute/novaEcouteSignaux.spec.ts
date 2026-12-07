import { describe, expect, it, vi } from 'vitest';

import { calculerSignauxEcoute, createSignauxEcoute } from './novaEcouteSignaux';

describe('signaux vers l’écoute ambiante', () => {
  it('voit une dictée vers Nova dans le mode vocal comme dans la dictée de session', () => {
    expect(calculerSignauxEcoute({ voiceMode: 'listening', dictationPhase: 'idle', lectureNova: false })).toEqual({ dictee: true, novaParle: false });
    expect(calculerSignauxEcoute({ voiceMode: 'idle', dictationPhase: 'listening', lectureNova: false })).toEqual({ dictee: true, novaParle: false });
    expect(calculerSignauxEcoute({ voiceMode: 'speaking', dictationPhase: 'idle', lectureNova: false })).toEqual({ dictee: false, novaParle: true });
    expect(calculerSignauxEcoute({ voiceMode: 'idle', dictationPhase: 'speaking', lectureNova: false })).toEqual({ dictee: false, novaParle: true });
    expect(calculerSignauxEcoute({ voiceMode: 'thinking', dictationPhase: 'idle', lectureNova: true })).toEqual({ dictee: false, novaParle: true });
  });

  it('ne prévient l’app qu’aux changements, avec le texte que Nova va dire', () => {
    const envoyer = vi.fn();
    const signaux = createSignauxEcoute(envoyer);
    signaux.observer({ voiceMode: 'idle', dictationPhase: 'idle', lectureNova: false });
    signaux.observer({ voiceMode: 'idle', dictationPhase: 'idle', lectureNova: false });
    expect(envoyer).not.toHaveBeenCalled();

    signaux.observer({ voiceMode: 'listening', dictationPhase: 'idle', lectureNova: false });
    expect(envoyer).toHaveBeenLastCalledWith({ dictee: true });

    signaux.texteNova('La compilation est terminée.');
    signaux.observer({ voiceMode: 'speaking', dictationPhase: 'idle', lectureNova: true });
    expect(envoyer).toHaveBeenLastCalledWith({ dictee: false, novaParle: true, texte: 'La compilation est terminée.' });
    expect(envoyer).toHaveBeenCalledTimes(2);
  });
});
