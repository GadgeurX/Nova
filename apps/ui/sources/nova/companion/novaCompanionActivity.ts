import type { PetCompanionActivityModel } from '@/components/pets/activity';

export type NovaCompanionActivityLabels = Readonly<{
  idle: string;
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

export type NovaCompanionPipContent = Readonly<{
  state: PetCompanionActivityModel['state'];
  stateLabel: string;
  title: string;
}>;

/** The short lines under the pet in the Picture in Picture window: its state and the session concerned. */
export function buildNovaCompanionPipContent(
  model: PetCompanionActivityModel,
  labels: NovaCompanionActivityLabels,
): NovaCompanionPipContent {
  return {
    state: model.state,
    stateLabel: labels[model.state],
    title: model.trayItems[0]?.title.trim() ?? '',
  };
}
