/**
 * End of speech copied from Fred (JarvisBody, `VoiceLogic.swift`): `EnergyVAD` (energy detector with an
 * adaptive noise floor) and `UnfinishedPhrase.extraSilence` (more patience when the sentence is
 * visibly unfinished or long). Fed with microphone RMS blocks and the live partial text.
 */
export type FredVadEvent = 'speechStarted' | 'endOfSpeech' | 'noSpeech';

export type FredVad = Readonly<{
  /** One microphone block: its RMS and duration (s). Returns at most one event. */
  feed: (rms: number, duration: number) => FredVadEvent | null;
  /** New live text: recomputes the extra silence and resets the stall guard. */
  noteTranscript: (partial: string) => void;
}>;

export function createFredVad(params: Readonly<{
  endSilence: number;
  noSpeechTimeout?: number;
  stallTimeout?: number;
  initialNoise?: number;
  /** Longest dictation (s) once speech started with text; it then ends and is sent. */
  maxDictation?: number;
}>): FredVad {
  const minThreshold = 0.010;
  const ratio = 3.0;
  const noSpeechTimeout = params.noSpeechTimeout ?? Infinity;
  const stallTimeout = params.stallTimeout ?? Math.max(15, params.endSilence * 3);
  let noiseFloor = Math.min(0.05, Math.max(0.0005, params.initialNoise ?? 0.004));
  let speechLevel = 0;
  let speechStarted = false;
  let elapsed = 0;
  let silence = 0;
  let speechRun = 0;
  let sinceProgress = 0;
  let extraSilence = 0;
  let hasText = false;
  let finished = false;
  let lastPartial = '';
  let speechElapsed = 0;
  const maxDictation = params.maxDictation ?? NOVA_MAX_DICTATION_S;

  const threshold = () => {
    const t = Math.max(minThreshold, noiseFloor * ratio);
    // Never above 80 % of the voice heard (Fred, 22/11: the floor crept up and cut sentences).
    return speechLevel > 0 ? Math.min(t, Math.max(minThreshold, speechLevel * 0.8)) : t;
  };

  return {
    noteTranscript: (partial) => {
      sinceProgress = 0;
      // Nova: new words recognized mean the person is still speaking, even when a quiet voice
      // stays under the energy threshold: the silence before sending starts over.
      const trimmed = partial.trim();
      // Only new words count (background noise often rewrites the same few characters).
      if (trimmed.length >= lastPartial.length + 2 && trimmed !== lastPartial) silence = 0;
      lastPartial = trimmed;
      if (trimmed) hasText = true;
      extraSilence = unfinishedPhraseExtraSilence(partial);
    },
    feed: (rms, duration) => {
      if (finished || duration <= 0) return null;
      elapsed += duration;
      const isSpeech = rms > threshold();
      if (!isSpeech) {
        const a = 1 - Math.exp(-duration / 1.0);
        noiseFloor = Math.min(0.05, Math.max(0.0005, noiseFloor + (rms - noiseFloor) * a));
        speechRun = 0;
        if (speechStarted) {
          silence += duration;
          // Noise can pass the energy threshold: the sentence ends only once text was recognized.
          if (hasText && silence >= params.endSilence + extraSilence) {
            finished = true;
            return 'endOfSpeech';
          }
        }
      } else {
        silence = 0;
        const b = 1 - Math.exp(-duration / (rms > speechLevel ? 0.5 : 10.0));
        speechLevel = speechLevel === 0 ? rms : speechLevel + (rms - speechLevel) * b;
        speechRun += duration;
        if (!speechStarted && speechRun >= 0.08) {
          speechStarted = true;
          return 'speechStarted';
        }
      }
      // Nova: a dictation never lasts more than maxDictation seconds once speech started (a TV or
      // a conversation in the room can keep producing words forever).
      if (speechStarted && hasText && (speechElapsed += duration) >= maxDictation) {
        finished = true;
        return 'endOfSpeech';
      }
      if (speechStarted && hasText) {
        sinceProgress += duration;
        if (sinceProgress >= stallTimeout) {
          finished = true;
          return 'endOfSpeech';
        }
      }
      if (!hasText && elapsed >= noSpeechTimeout) {
        finished = true;
        return 'noSpeech';
      }
      return null;
    },
  };
}

const TRAILING_WORDS = new Set([
  'euh', 'heu', 'hum', 'hmm', 'bah', 'ben', 'bon',
  'et', 'mais', 'ou', 'donc', 'or', 'ni', 'car', 'alors', 'puis', 'ensuite', 'aussi', 'enfin',
  'que', 'qu', 'qui', 'quoi', 'dont', 'où', 'si', 'quand', 'comme', 'parce', 'puisque', 'lorsque', 'pourquoi', 'comment',
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'au', 'aux', 'ce', 'cet', 'cette', 'ces',
  'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'notre', 'nos', 'votre', 'vos', 'leur', 'leurs',
  'à', 'a', 'en', 'dans', 'sur', 'sous', 'pour', 'par', 'avec', 'sans', 'chez', 'vers', 'entre', 'contre', 'après', 'avant', 'depuis',
  'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'j', 'me', 'te', 'se', 'lui', 'y',
  'genre', 'style', 'voilà', 'fait', 'faut', 'veux', 'voudrais', 'faudrait', 'peux', 'est', 'c', 'plutôt', 'tout', 'très', 'plus', 'moins',
]);

const COMPLETE_ENDINGS = new Set([
  'tout', 'fait', 'voilà', 'plus', 'moins', 'aussi', 'enfin', 'alors', 'bon', 'quoi', 'comment', 'pourquoi', 'où',
  'ensuite', 'puis', 'lui', 'y', 'est', 'plutôt', 'genre', 'style', 'très', 'faut',
]);

/** Phrases that close a dictation: no extra delay after them. */
const CLOSING_PHRASES = new Set(['voilà', 'voila', 'c est tout', 'terminé', 'termine', 'fin', 'voilà c est tout']);

const words = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The last clause (after the last punctuation) is a closing phrase ("…, voilà."). */
function closesDictation(text: string): boolean {
  const clauses = text.split(/[.,;:!?…]+/u).map((clause) => words(clause).join(' ')).filter(Boolean);
  const last = clauses[clauses.length - 1];
  return last !== undefined && CLOSING_PHRASES.has(last);
}

export const LONG_DICTATION_WORDS = 12;
export const VERY_LONG_DICTATION_WORDS = 25;
export const EXPLANATION_WORDS = 45;

/**
 * Extra silence (s) from the live text. Apple puts a period at each pause, so a period does not
 * prove the end; only "?" and "!" do, or a closing phrase ("voilà", "c'est tout").
 */
export function unfinishedPhraseExtraSilence(partial: string): number {
  const t = partial.trim();
  const lastChar = t[t.length - 1];
  if (!t || !lastChar) return 0;
  if ('?!'.includes(lastChar)) return 0;
  const all = words(t);
  const lastWord = all[all.length - 1];
  if (!lastWord) return 0;
  if (closesDictation(t)) return 0;
  const meaningful = all.filter((word) => !['nova', 'hey', 'ok', 'okay', 'dis', 'moi'].includes(word));
  let extra = 0;
  if (',;:…-\u2013'.includes(lastChar)) extra = 2.0;
  else if (TRAILING_WORDS.has(lastWord) && (lastChar !== '.' || !COMPLETE_ENDINGS.has(lastWord))) extra = 3.0;
  else if (meaningful.length <= 1) extra = 1.5;
  const n = meaningful.length;
  const lengthExtra = n >= EXPLANATION_WORDS ? 5.0 : n >= VERY_LONG_DICTATION_WORDS ? 3.5 : n >= LONG_DICTATION_WORDS ? 2.0 : 0;
  if (extra > 0 && lengthExtra > 0) return Math.max(extra, lengthExtra) + 1.0;
  return Math.max(extra, lengthExtra);
}

/** Nova: longest dictation once speech started (s). */
export const NOVA_MAX_DICTATION_S = 60;

/** Fred's base silence before ending a dictation (s). */
export const FRED_END_SILENCE_S = 3.0;
