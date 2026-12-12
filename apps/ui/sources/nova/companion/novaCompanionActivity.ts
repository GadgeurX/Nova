import type { PetCompanionActivityModel } from '@/components/pets/activity';

export type NovaCompanionActivityLabels = Readonly<{
  idle: string;
  running: string;
  waiting: string;
  failed: string;
  review: string;
}>;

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
