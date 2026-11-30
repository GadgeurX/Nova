/**
 * Nova's wake word, read in the dictated text as Fred does (AppleWakeSpotter): the name as a whole
 * word, accents and case ignored, with the spellings Apple writes when it mishears it.
 */
const NAME_PATTERN = /(?<![\p{L}\p{N}])(?:nova|novak|novah|nauva|nowa|no va)(?![\p{L}\p{N}])/iu;

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '');
}

export function containsNovaWakeWord(text: string): boolean {
  return NAME_PATTERN.test(fold(String(text ?? '')));
}

/**
 * The request said with the wake word: `null` when the name is absent; otherwise what follows the
 * name, without the punctuation after it (empty when only « Nova » was said).
 */
export function extractNovaWakeRequest(text: string): string | null {
  const source = String(text ?? '');
  const folded = fold(source);
  const match = NAME_PATTERN.exec(folded);
  if (!match) return null;
  // NFD folding keeps base letters one to one for French text, so offsets map back once accents are removed.
  const rest = folded.length === source.length
    ? source.slice(match.index + match[0].length)
    : folded.slice(match.index + match[0].length);
  return rest.replace(/^[\s,.;:!?…'’"«»-]+/u, '').trim();
}
