/**
 * The turn's reply as kept for its ready notification. Lines are kept (the notification summary tells
 * a table, a heading or code from a sentence by its lines); spaces inside a line and runs of blank
 * lines are tidied. Over the limit, the start and the end are kept: a reply often closes with its
 * one-line takeaway (Nova's 🔊 spoken line).
 */
export function normalizeTurnAssistantText(
  value: string | null | undefined,
  params: Readonly<{ maxTextChars: number }>,
): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value
    .split(/\r?\n/)
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length === 0) return null;
  const maxTextChars = Math.max(1, Math.trunc(params.maxTextChars));
  if (normalized.length <= maxTextChars) return normalized;
  const gap = '\n…\n';
  const tailChars = Math.floor(maxTextChars / 4);
  const headChars = maxTextChars - tailChars - gap.length;
  if (headChars <= 0) return normalized.slice(0, maxTextChars);
  return `${normalized.slice(0, headChars)}${gap}${normalized.slice(normalized.length - tailChars)}`;
}
