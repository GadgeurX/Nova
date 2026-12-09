import { Modal } from '@/modal';
import { t } from '@/text';

import type { NovaCerveauReponse } from '../../cerveau/novaCerveauHttp';

/**
 * Says why a write to the PC did not happen (refused with its reason, or PC unreachable). Returns
 * true when the PC accepted it, so the caller patches what is on screen only then.
 */
export function accepteParLePC(reponse: Pick<NovaCerveauReponse, 'kind'> & Partial<{ message: string | null }>): boolean {
  if (reponse.kind === 'ok') return true;
  if (reponse.kind === 'injoignable') {
    Modal.alert(t('nova.ecoute.notSaved'));
  } else if (reponse.kind === 'jeton_refuse') {
    Modal.alert(t('nova.questions.tokenRefused'));
  } else {
    Modal.alert(t('nova.ecoute.refused', { message: reponse.message ?? '?' }));
  }
  return false;
}

/** Localised short date and time of an ISO date (« 9 déc., 09:12 »). */
export function dateCourte(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
