import { readFenceLayout } from '@/voice/output/codeFences';

/**
 * Nova: what to say out loud for a voice reply. Details, code and lists stay on screen; only a short
 * spoken line is read.
 *
 * The agent is asked (NOVA_SPOKEN_LINE_INSTRUCTION, appended to voice messages and hidden from the
 * transcript through `displayText`) to end its reply with one line starting with the marker. When
 * that line is missing, the first useful prose sentence is read instead, never code or a table.
 */
export const NOVA_SPOKEN_MARKER = '🔊';

/** Longest text sent to the TTS in one request (longer sentences are cut at a word boundary). */
export const NOVA_SENTENCE_MAX_CHARS = 200;

/** Fallback sentences longer than this are cut at a word boundary. */
export const NOVA_SPOKEN_FALLBACK_MAX_CHARS = 200;
/** A spoken line longer than this (the agent ignored "25 words") is cut too. */
const SPOKEN_LINE_MAX_CHARS = 320;

export const NOVA_SPOKEN_LINE_INSTRUCTION =
  `\n\n(Consigne vocale : termine ta réponse par une ligne unique qui commence par ${NOVA_SPOKEN_MARKER} suivie `
  + "d'une ou deux phrases à dire à voix haute, 25 mots maximum, ton parlé, sans markdown, qui donnent "
  + "l'essentiel ou la question à me poser. Le reste de ta réponse reste affiché, pas lu.)";

export const NOVA_NOTHING_TO_SAY = "J'ai mis la réponse à l'écran.";
export const NOVA_CODE_ON_SCREEN = "J'ai mis le code à l'écran.";

/** The voice message actually sent, and what the transcript shows (the user's own words). */
export function withNovaSpokenLineInstruction(userText: string): { text: string; displayText: string } {
  return { text: `${userText}${NOVA_SPOKEN_LINE_INSTRUCTION}`, displayText: userText };
}

function cutAtWord(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice).replace(/[\s,;:]+$/u, '')}…`;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/`([^`]*)`/gu, '$1')
    .replace(/(\*\*|__|\*|_|~~)(\S(?:.*?\S)?)\1/gu, '$2')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** The agent's spoken line (last line starting with the marker), without the marker. */
export function extractNovaSpokenLine(reply: string): string | null {
  const lines = reply.split(/\r?\n/u);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = (lines[index] ?? '').trim().replace(/^[>*_\s]+/u, '');
    if (!line.startsWith(NOVA_SPOKEN_MARKER)) continue;
    const spoken = stripInlineMarkdown(line.slice(NOVA_SPOKEN_MARKER.length).replace(/^[\s:*_-]+/u, '').replace(/[\s*_]+$/u, ''));
    return spoken ? cutAtWord(spoken, SPOKEN_LINE_MAX_CHARS) : null;
  }
  return null;
}

function removeFencedCode(text: string): { prose: string; hadCode: boolean } {
  const { closed, openStart } = readFenceLayout(text);
  let prose = '';
  let cursor = 0;
  for (const span of closed) {
    prose += `${text.slice(cursor, span.start)}\n\n`;
    cursor = span.end;
  }
  prose += openStart === null ? text.slice(cursor) : text.slice(cursor, openStart);
  return { prose, hadCode: closed.length > 0 || openStart !== null };
}

function isProseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^#{1,6}\s/u.test(trimmed)) return false; // heading
  if (/^\|/u.test(trimmed) || /^[-:| ]{3,}$/u.test(trimmed)) return false; // table
  if (/^(?:[-*+]|\d+[.)])\s/u.test(trimmed)) return false; // list item
  if (/^>/u.test(trimmed)) return false; // quote
  if (trimmed.startsWith(NOVA_SPOKEN_MARKER)) return false;
  return /\p{L}/u.test(trimmed);
}

function firstSentence(paragraph: string): string {
  const match = paragraph.match(/^.*?[.!?…](?=\s|$)/u);
  return (match ? match[0] : paragraph).trim();
}

/** First useful prose sentence (no heading, list, table, quote or code), cut to ~200 characters. */
export function firstNovaSpokenSentence(reply: string): string | null {
  const { prose } = removeFencedCode(reply);
  const paragraph = prose.split(/\r?\n/u).find(isProseLine);
  if (!paragraph) return null;
  const sentence = stripInlineMarkdown(firstSentence(stripInlineMarkdown(paragraph)));
  return sentence ? cutAtWord(sentence, NOVA_SPOKEN_FALLBACK_MAX_CHARS) : null;
}

/** What to say for `reply` in summary mode. Always something short, never code or a table. */
export function selectNovaSpokenText(reply: string): string {
  const spokenLine = extractNovaSpokenLine(reply);
  if (spokenLine) return spokenLine;
  const sentence = firstNovaSpokenSentence(reply);
  if (sentence) return sentence;
  return removeFencedCode(reply).hadCode ? NOVA_CODE_ON_SCREEN : NOVA_NOTHING_TO_SAY;
}

/**
 * Full mode: the reply without what must not be read. Code blocks become one short sentence,
 * table rows and the spoken-line marker line are dropped.
 */
export function prepareNovaFullSpeech(reply: string): string {
  const { closed, openStart } = readFenceLayout(reply);
  let text = '';
  let cursor = 0;
  for (const span of closed) {
    text += `${reply.slice(cursor, span.start)}\n${NOVA_CODE_ON_SCREEN}\n`;
    cursor = span.end;
  }
  text += openStart === null ? reply.slice(cursor) : `${reply.slice(cursor, openStart)}\n${NOVA_CODE_ON_SCREEN}\n`;
  return text
    .split(/\r?\n/u)
    .filter((line) => {
      const trimmed = line.trim();
      return !/^\|/u.test(trimmed) && !/^[-:| ]{3,}$/u.test(trimmed) && !trimmed.startsWith(NOVA_SPOKEN_MARKER);
    })
    .join('\n');
}
