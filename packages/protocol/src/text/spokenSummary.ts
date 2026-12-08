import { readFenceLayout } from './codeFences.js';

/**
 * Short plain text out of an agent reply, for whatever cannot show Markdown: the voice (one line said
 * aloud) and notifications (one line on a lock screen or a watch).
 *
 * Nova asks the agent to end voice replies with a line starting with the marker: that line is
 * already short and spoken. Otherwise the first useful prose sentence is used, never code, a
 * table, a list, a heading or a quote.
 */
export const SPOKEN_LINE_MARKER = '🔊';

/** A note the PC surveillant writes into the Nova conversation; quoting it is not news. */
const SURVEILLANT_NOTE_PREFIX = '[Surveillant Nova]';

/** Cut at a word boundary, with an ellipsis, so the text never ends mid-word. */
export function cutTextAtWord(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice).replace(/[\s,;:]+$/u, '')}…`;
}

/** Links keep their text, raw addresses go, emphasis and inline code marks go. */
export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/<?https?:\/\/[^\s>)]+>?/gu, '')
    .replace(/`([^`]*)`/gu, '$1')
    .replace(/(\*\*|__|\*|_|~~)(\S(?:.*?\S)?)\1/gu, '$2')
    // A removed address can leave "le dépôt ."; French spacing before : ; ! ? stays.
    .replace(/\s+([,.…])/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** The agent's spoken line (last line starting with the marker), without the marker. */
export function extractSpokenLine(reply: string, maxChars: number): string | null {
  const lines = reply.split(/\r?\n/u);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = (lines[index] ?? '').trim().replace(/^[>*_\s]+/u, '');
    if (!line.startsWith(SPOKEN_LINE_MARKER)) continue;
    const spoken = stripInlineMarkdown(line.slice(SPOKEN_LINE_MARKER.length).replace(/^[\s:*_-]+/u, '').replace(/[\s*_]+$/u, ''));
    return spoken ? cutTextAtWord(spoken, maxChars) : null;
  }
  return null;
}

/** The reply without its fenced code blocks, and whether it had any. */
export function removeFencedCode(text: string): { prose: string; hadCode: boolean } {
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
  if (trimmed.startsWith(SPOKEN_LINE_MARKER)) return false;
  if (trimmed.startsWith(SURVEILLANT_NOTE_PREFIX)) return false;
  return /\p{L}/u.test(stripInlineMarkdown(trimmed));
}

function firstSentence(paragraph: string): string {
  const match = paragraph.match(/^.*?[.!?…](?=\s|$)/u);
  return (match ? match[0] : paragraph).trim();
}

/** First useful prose sentence (no heading, list, table, quote, code or surveillant note), cut at a word. */
export function firstSpokenSentence(reply: string, maxChars: number): string | null {
  const { prose } = removeFencedCode(reply);
  const lines = prose.split(/\r?\n/u);
  const start = lines.findIndex(isProseLine);
  if (start === -1) return null;
  // A paragraph wrapped over several lines is one paragraph: its first sentence may span them.
  let end = start + 1;
  while (end < lines.length && isProseLine(lines[end] ?? '')) end += 1;
  const paragraph = lines.slice(start, end).join(' ');
  const sentence = stripInlineMarkdown(firstSentence(stripInlineMarkdown(paragraph)));
  return sentence ? cutTextAtWord(sentence, maxChars) : null;
}

/** About one line on a phone lock screen, and what a watch shows at a glance. */
export const NOTIFICATION_SUMMARY_MAX_CHARS = 100;

/** One readable sentence for a notification, or null when the reply has none (code only, empty). */
export function summarizeReplyForNotification(reply: string | null | undefined): string | null {
  if (typeof reply !== 'string' || !reply.trim()) return null;
  return extractSpokenLine(reply, NOTIFICATION_SUMMARY_MAX_CHARS) ?? firstSpokenSentence(reply, NOTIFICATION_SUMMARY_MAX_CHARS);
}
