import { describe, expect, it } from 'vitest';

import { createFredVad, unfinishedPhraseExtraSilence } from './fredEndpoint';

function run(vad: ReturnType<typeof createFredVad>, rms: number, seconds: number) {
  const events: string[] = [];
  for (let t = 0; t < seconds; t += 0.02) {
    const event = vad.feed(rms, 0.02);
    if (event) events.push(event);
  }
  return events;
}

describe('Fred end of speech', () => {
  it('does not end on noise alone: the end of speech counts only once text was recognized', () => {
    const vad = createFredVad({ endSilence: 3, noSpeechTimeout: 20 });
    expect(run(vad, 0.08, 1)).toEqual(['speechStarted']);
    expect(run(vad, 0.004, 10)).toEqual([]);
    vad.noteTranscript('Quelle heure est-il à Paris ?');
    expect(run(vad, 0.004, 3.1)).toEqual(['endOfSpeech']);
  });

  it('ends after 3 s of silence following speech, even with background noise', () => {
    const vad = createFredVad({ endSilence: 3 });
    expect(run(vad, 0.004, 1)).toEqual([]);
    expect(run(vad, 0.08, 1)).toEqual(['speechStarted']);
    vad.noteTranscript('Lance le build.');
    expect(run(vad, 0.006, 2.5)).toEqual([]);
    expect(run(vad, 0.006, 1)).toEqual(['endOfSpeech']);
  });

  it('keeps listening while new words are recognized, even when the voice stays under the energy threshold', () => {
    const vad = createFredVad({ endSilence: 3 });
    run(vad, 0.08, 0.5);
    vad.noteTranscript('Il fait quel temps');
    expect(run(vad, 0.004, 2.5)).toEqual([]);
    vad.noteTranscript('Il fait quel temps aujourd’hui à Neuilly.');
    expect(run(vad, 0.004, 2.5)).toEqual([]);
    vad.noteTranscript('Il fait quel temps aujourd’hui à Neuilly. Et demain ?');
    expect(run(vad, 0.004, 2.9)).toEqual([]);
    expect(run(vad, 0.004, 0.3)).toEqual(['endOfSpeech']);
  });

  it('ends a dictation that background noise keeps alive, after the longest dictation time', () => {
    const vad = createFredVad({ endSilence: 3, maxDictation: 10 });
    run(vad, 0.08, 0.5);
    let text = 'bla';
    const events: string[] = [];
    for (let t = 0; t < 12; t += 1) {
      text += ' bla';
      vad.noteTranscript(text);
      events.push(...run(vad, 0.004, 1));
    }
    expect(events).toContain('endOfSpeech');
  });

  it('noise that rewrites the same words does not reset the silence', () => {
    const vad = createFredVad({ endSilence: 3 });
    run(vad, 0.08, 0.5);
    vad.noteTranscript('Il fait beau.');
    expect(run(vad, 0.004, 2)).toEqual([]);
    vad.noteTranscript('Il fait beaux.');
    expect(run(vad, 0.004, 1.2)).toEqual(['endOfSpeech']);
  });

  it('a pause of 1.2 s in the middle of a sentence does not send it', () => {
    const vad = createFredVad({ endSilence: 3 });
    run(vad, 0.08, 1);
    vad.noteTranscript('Je voudrais savoir');
    expect(run(vad, 0.004, 1.2)).toEqual([]);
    run(vad, 0.08, 1);
    vad.noteTranscript('Je voudrais savoir quel temps il fera demain.');
    expect(run(vad, 0.004, 2.9)).toEqual([]);
  });

  it('waits longer when the sentence is visibly unfinished', () => {
    const vad = createFredVad({ endSilence: 3 });
    run(vad, 0.08, 1);
    vad.noteTranscript('tu peux lancer les tests sur');
    expect(run(vad, 0.004, 5)).toEqual([]);
    expect(run(vad, 0.004, 1.5)).toEqual(['endOfSpeech']);
  });

  it('grants extra silence like Fred', () => {
    expect(unfinishedPhraseExtraSilence('Tu peux ouvrir la session ?')).toBe(0);
    expect(unfinishedPhraseExtraSilence('Lance le build, voilà.')).toBe(0);
    expect(unfinishedPhraseExtraSilence('Il faut regarder,')).toBe(2);
    expect(unfinishedPhraseExtraSilence('Je voudrais que tu regardes et')).toBe(3);
    expect(unfinishedPhraseExtraSilence('Bonjour')).toBe(1.5);
  });
});
