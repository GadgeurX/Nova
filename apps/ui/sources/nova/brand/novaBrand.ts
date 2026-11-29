/**
 * Nova: the app's displayed name in Nova builds (`EXPO_PUBLIC_NOVA_BRAND=1`, set in
 * apps/ui/nova/nova.env). Without the variable (the official Happier build) nothing changes.
 *
 * Only the visible word "Happier" is replaced. Lower-case technical names (the `happier` command,
 * happier.dev, URL schemes, storage keys) are never touched, so the relay, accounts, pairing and
 * notifications keep working with the official stack.
 */
export const NOVA_BRAND_NAME = 'Nova';

export function isNovaBrandBuild(): boolean {
  return process.env.EXPO_PUBLIC_NOVA_BRAND === '1';
}

// French and Italian elisions in front of a vowel ("d’Happier", "qu'Happier") read wrong before
// "Nova": they become "de Nova", "que Nova". The \b keeps identifiers such as `HappierCli` intact.
const ELIDED_BRAND = /\b([dDqQ]u?)[’']Happier\b/g;
const BRAND = /\bHappier\b/g;

export function applyNovaBrandName(text: string): string {
  if (!text.includes('Happier')) return text;
  return text
    .replace(ELIDED_BRAND, (_match, prefix: string) => `${prefix}e ${NOVA_BRAND_NAME}`)
    .replace(BRAND, NOVA_BRAND_NAME);
}

/** Display text for the current build: Nova's name in a Nova build, unchanged otherwise. */
export function brandDisplayText(text: string): string {
  return isNovaBrandBuild() ? applyNovaBrandName(text) : text;
}
