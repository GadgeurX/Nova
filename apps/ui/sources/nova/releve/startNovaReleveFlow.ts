import { Modal } from '@/modal';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { runNovaReleve, type NovaReleveSource } from './novaReleve';
import type { NovaReleveResult } from './novaReleveApi';
import { NovaReleveSummaryModal } from './NovaReleveSummaryModal';

type NovaReleveFlowParams = Readonly<{
  sessionId: string;
  source: NovaReleveSource;
  /** After the switch, before the summary: the caller moves its screen to the new session. */
  onSwitched?: (result: NovaReleveResult) => void;
  fetchImpl?: typeof fetch;
}>;

function showSummary(result: NovaReleveResult): void {
  if (!result.resume && result.memoireAjoutes.length === 0 && result.enfants.length === 0) return;
  Modal.show({
    component: NovaReleveSummaryModal,
    props: { result },
    chrome: {
      kind: 'card',
      title: t('nova.releve.summaryTitle'),
      subtitle: result.titre ?? undefined,
      testID: 'nova-releve-summary',
      layout: 'fill',
      bodyScroll: 'auto',
      dimensions: { width: 560, maxHeightRatio: 0.86, size: 'md' },
    },
  });
}

async function runAndPresent(params: NovaReleveFlowParams): Promise<void> {
  const outcome = await runNovaReleve(params);
  if (outcome.kind === 'switched') {
    params.onSwitched?.(outcome.result);
    showSummary(outcome.result);
    return;
  }
  Modal.alert(
    t('nova.releve.action'),
    outcome.message,
    outcome.canRetry
      ? [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('nova.releve.retry'), onPress: () => fireAndForget(runAndPresent(params), { tag: 'NovaReleve.retry' }) },
      ]
      : undefined,
  );
}

/** "Résumer et repartir": always confirmed on screen first (also from the voice surface), then run and shown. */
export async function startNovaReleveFlow(params: NovaReleveFlowParams): Promise<void> {
  const confirmed = await Modal.confirm(t('nova.releve.confirmTitle'), t('nova.releve.confirmBody'), {
    confirmText: t('nova.releve.action'),
    cancelText: t('common.cancel'),
  });
  if (!confirmed) return;
  await runAndPresent(params);
}
