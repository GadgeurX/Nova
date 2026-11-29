import type { PetCompanionActivityModel } from '@/components/pets/activity';

export type NovaCompanionActivityLabels = Readonly<{
  running: string;
  waiting: string;
  failed: string;
  review: string;
  fallbackTitle: string;
}>;

export type NovaCompanionActivityContent = Readonly<{
  state: 'running' | 'waiting' | 'failed' | 'review';
  stateLabel: string;
  title: string;
  detail: string;
}>;

/**
 * What the Live Activity shows for the companion: the most important session (first tray item),
 * its state and what it is doing or waiting for. Null when everything is idle (no activity).
 */
export function buildNovaCompanionActivityContent(
  model: PetCompanionActivityModel,
  labels: NovaCompanionActivityLabels,
): NovaCompanionActivityContent | null {
  const first = model.trayItems[0];
  const state = first?.status ?? (model.state === 'idle' ? null : model.state);
  if (!state) return null;
  return {
    state,
    stateLabel: labels[state],
    title: first?.title.trim() || labels.fallbackTitle,
    detail: first?.subtitle?.trim() ?? '',
  };
}
