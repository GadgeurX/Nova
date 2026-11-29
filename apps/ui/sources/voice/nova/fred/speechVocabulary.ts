/**
 * Dictation vocabulary copied from Fred (JarvisBody, `SpeechVocabulary.swift`): names and English words
 * that Apple's French recognition replaces by nearby French words.
 *
 * - `contextualStrings`: the terms Apple's recognizer should favor (at most 100, Nova's names first).
 * - `correct(text)`: what Apple still writes is fixed afterwards. Whole words, case and accents ignored
 *   ("heard → meant" table), then each known term gets its spelling back ("git hub" → "GitHub"), then
 *   compound names barely mangled are caught, and "commis" said for *commit* in a dev sentence.
 *
 * Only the mechanism and generic jargon live here: the personal table stays on the device (Nova voice
 * settings), never in the repository.
 */
export type SpeechCorrection = Readonly<{ heard: string; meant: string }>;

export const MAX_CONTEXTUAL_STRINGS = 100;
const ESSENTIALS = ['Nova', 'Claude', 'Claude Code', 'Claude Desktop'];

/** Generic jargon corrections from Fred's defaults (no personal names). */
export const DEFAULT_SPEECH_CORRECTIONS: readonly SpeechCorrection[] = [
  { heard: 'Wayward', meant: 'wake word' },
  { heard: 'Home assistance', meant: 'Home Assistant' },
  { heard: 'Kustom', meant: 'custom' },
  { heard: 'nouvelles futures', meant: 'nouvelles features' },
  { heard: 'Claude Desto', meant: 'Claude Desktop' },
  { heard: 'cloud code', meant: 'Claude Code' },
  { heard: 'Groc', meant: 'Grok' },
  { heard: 'sonnette cinq', meant: 'Sonnet 5' },
  { heard: 'sonnette 5', meant: 'Sonnet 5' },
  { heard: 'en sonnette', meant: 'en Sonnet' },
  { heard: 'comique et émerge', meant: 'commit et merge' },
  { heard: 'on comique', meant: 'on commit' },
  { heard: 'les comiques', meant: 'les commits' },
  { heard: 'un comique', meant: 'un commit' },
  { heard: 'tout comique', meant: 'tout commit' },
  { heard: 'émerge tout', meant: 'merge tout' },
  { heard: 'commis tout', meant: 'commit tout' },
  { heard: 'est pas bugge', meant: 'est pas buggée' },
  { heard: 'elle est bugge', meant: 'elle est buggée' },
  { heard: 'il est bugge', meant: 'il est buggé' },
  { heard: 'pool request', meant: 'pull request' },
  { heard: 'pool requests', meant: 'pull requests' },
];

function foldChar(c: string): string {
  if (c === '’' || c === 'ʼ') return "'";
  const folded = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return Array.from(folded).length === 1 ? folded : c;
}

export function fold(text: string): string {
  return Array.from(text).map(foldChar).join('');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

const isWordChar = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** "GitHub" → ["Git", "Hub"]; "Xcode" and "API" stay whole. */
export function camelParts(word: string): string[] {
  const parts: string[] = [];
  let current = '';
  let previousLower = false;
  for (const c of word) {
    const upper = c !== c.toLowerCase() && c === c.toUpperCase();
    if (upper && previousLower && current) {
      parts.push(current);
      current = '';
    }
    current += c;
    previousLower = c !== c.toUpperCase() && c === c.toLowerCase();
  }
  if (current) parts.push(current);
  return parts;
}

type Rule = Readonly<{ regex: RegExp; replacement: string }>;

function ruleFor(phrase: string, replacement: string, splitCamelCase: boolean): Rule | null {
  const words = phrase.split(/[\s-]+/u).filter(Boolean).flatMap((word) => (splitCamelCase ? camelParts(word) : [word]));
  if (words.length === 0) return null;
  const joiner = splitCamelCase ? '[\\s\\-]*' : '[\\s\\-]+';
  return { regex: new RegExp(words.map((word) => escapeRegExp(fold(word))).join(joiner), 'gu'), replacement };
}

/** Applies one rule on a folded copy that keeps one character per character, so positions match. */
function applyRule(rule: Rule, text: string): string {
  const chars = Array.from(text);
  const foldedChars = chars.map(foldChar);
  const folded = foldedChars.join('');
  // UTF-16 offset in `folded` → character index.
  const charAt: number[] = [];
  foldedChars.forEach((c, index) => {
    for (let unit = 0; unit < c.length; unit += 1) charAt.push(index);
  });
  charAt.push(chars.length);
  const matches: Array<{ lo: number; hi: number }> = [];
  rule.regex.lastIndex = 0;
  for (let match = rule.regex.exec(folded); match; match = rule.regex.exec(folded)) {
    if (match[0].length === 0) {
      rule.regex.lastIndex += 1;
      continue;
    }
    const lo = charAt[match.index]!;
    const hi = charAt[match.index + match[0].length]!;
    if (isWordChar(foldedChars[lo - 1]) || isWordChar(foldedChars[hi])) continue;
    matches.push({ lo, hi });
  }
  if (matches.length === 0) return text;
  const out = [...chars];
  for (const { lo, hi } of matches.reverse()) {
    const original = chars.slice(lo, hi).join('');
    let replacement = rule.replacement;
    // At a sentence start, a capitalized match keeps its capital ("Comique et émerge" → "Commit et merge").
    const before = [...chars.slice(0, lo)].reverse().find((c) => !/\s/u.test(c));
    const sentenceStart = before === undefined || '.!?…'.includes(before);
    const first = replacement[0];
    if (sentenceStart && original[0] && original[0] !== original[0].toLowerCase() && first && first !== first.toUpperCase()) {
      replacement = first.toUpperCase() + replacement.slice(1);
    }
    out.splice(lo, hi - lo, ...Array.from(replacement));
  }
  return out.join('');
}

type FuzzyTerm = Readonly<{ term: string; letters: string; parts: number }>;

function lettersOnly(text: string): string {
  return Array.from(fold(text)).filter((c) => isWordChar(c)).join('');
}

export function levenshtein(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  if (x.length === 0) return y.length;
  if (y.length === 0) return x.length;
  let previous = Array.from({ length: y.length + 1 }, (_, index) => index);
  let current = new Array<number>(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= y.length; j += 1) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    [previous, current] = [current, previous];
  }
  return previous[y.length]!;
}

/** Only terms of at least two pieces and eight letters are caught when mangled. */
function makeFuzzyTerms(terms: readonly string[]): FuzzyTerm[] {
  return terms.flatMap((term) => {
    const parts = term.split(/[\s-]+/u).filter(Boolean).flatMap(camelParts);
    const letters = lettersOnly(term);
    return parts.length >= 2 && Array.from(letters).length >= 8 ? [{ term, letters, parts: parts.length }] : [];
  });
}

function fuzzyFix(text: string, terms: readonly FuzzyTerm[]): string {
  if (terms.length === 0) return text;
  const words = [...text.matchAll(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
  if (words.length === 0) return text;
  const replacements: Array<{ start: number; end: number; term: string }> = [];
  let i = 0;
  outer: while (i < words.length) {
    for (const t of terms) {
      for (const size of [t.parts, t.parts - 1]) {
        if (size < 1 || i + size > words.length) continue;
        const window = words.slice(i, i + size);
        const adjacent = window.every((word, k) => k === 0 || /^[ -]*$/u.test(text.slice(window[k - 1]!.end, word.start)));
        if (!adjacent) continue;
        const span = { start: window[0]!.start, end: window[window.length - 1]!.end };
        const letters = lettersOnly(text.slice(span.start, span.end));
        if (letters === t.letters) {
          i += size;
          continue outer;
        }
        const length = Array.from(letters).length;
        const termLength = Array.from(t.letters).length;
        if (letters[0] !== t.letters[0] || Math.abs(length - termLength) > 3) continue;
        const distance = levenshtein(letters, t.letters);
        if (distance > Math.floor(termLength / 4)) continue;
        if (size >= 2) {
          const withoutLast = lettersOnly(text.slice(window[0]!.start, window[size - 2]!.end));
          const withoutFirst = lettersOnly(text.slice(window[1]!.start, span.end));
          if (Math.min(levenshtein(withoutLast, t.letters), levenshtein(withoutFirst, t.letters)) <= distance) continue;
        }
        replacements.push({ ...span, term: t.term });
        i += size;
        continue outer;
      }
    }
    i += 1;
  }
  let out = text;
  for (const r of replacements.reverse()) out = out.slice(0, r.start) + r.term + out.slice(r.end);
  return out;
}

const DEV_CONTEXT = /(^|[^\p{L}])(merge[rsz]?|merg(e|é)|push(e[rsz]?)?|pull|branche|r(e|é)installe\p{L}*|build|commit\p{L}*|rebase|PR|repo)(?![\p{L}])/iu;
const COMMIS = /(^|[^\p{L}])([Cc])ommis(?![\p{L}])/gu;

/** "Commis, merge et réinstalle" → "Commit, merge et réinstalle"; "il a commis une erreur" stays. */
function commitInContext(text: string): string {
  if (!/(^|[^\p{L}])[Cc]ommis(?![\p{L}])/u.test(text)) return text;
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/gu) ?? [text];
  return sentences
    .map((sentence) => {
      const stripped = sentence.replace(COMMIS, '$1');
      return DEV_CONTEXT.test(stripped) ? sentence.replace(COMMIS, '$1$2ommit') : sentence;
    })
    .join('');
}

export type SpeechVocabulary = Readonly<{
  terms: readonly string[];
  contextualStrings: readonly string[];
  correct: (text: string) => string;
}>;

export function createSpeechVocabulary(params: Readonly<{
  terms: readonly string[];
  corrections: readonly SpeechCorrection[];
}>): SpeechVocabulary {
  const seen = new Set<string>();
  const corrections = params.corrections
    .map((c) => ({ heard: c.heard.trim(), meant: c.meant.trim() }))
    .filter((c) => c.heard && c.meant && fold(c.heard) !== fold(c.meant));
  const vocabularyTerms = [...params.terms, ...corrections.map((c) => c.meant)];
  const terms = [...ESSENTIALS, ...vocabularyTerms]
    .map((term) => term.trim())
    .filter((term) => term && !seen.has(fold(term)) && (seen.add(fold(term)), true));
  const byFoldedLength = (a: string, b: string) => Array.from(fold(b)).length - Array.from(fold(a)).length;
  const rules = [
    ...[...corrections].sort((a, b) => byFoldedLength(a.heard, b.heard)).flatMap((c) => ruleFor(c.heard, c.meant, false) ?? []),
    ...[...terms].sort(byFoldedLength).flatMap((term) => ruleFor(term, term, true) ?? []),
  ];
  const fuzzyTerms = makeFuzzyTerms(params.terms);
  return {
    terms,
    contextualStrings: terms.slice(0, MAX_CONTEXTUAL_STRINGS),
    correct: (text) => {
      let out = text;
      for (const rule of rules) out = applyRule(rule, out);
      return commitInContext(fuzzyFix(out, fuzzyTerms));
    },
  };
}

/** One correction per line or per ";": "Wayward → wake word" (`->` and `=>` too). Incomplete ones are skipped. */
export function parseSpeechCorrections(text: string): SpeechCorrection[] {
  return text.split(/\r?\n|;/u).flatMap((line) => {
    for (const separator of ['→', '=>', '->']) {
      const parts = line.split(separator);
      if (parts.length !== 2) continue;
      const heard = parts[0]!.trim();
      const meant = parts[1]!.trim();
      return heard && meant ? [{ heard, meant }] : [];
    }
    return [];
  });
}

/** One term per line (commas separate too). */
export function parseSpeechTerms(text: string): string[] {
  return text.split(/[\n,]/u).map((term) => term.trim()).filter(Boolean);
}
