import { describe, expect, it } from 'vitest';

import type { PetCompanionActivityModel, PetCompanionTrayItem } from '@/components/pets/activity';

import { buildNovaCompanionActivityContent, buildNovaCompanionPipContent } from './novaCompanionActivity';

const labels = {
  idle: 'Au repos',
  running: 'Travaille',
  waiting: 'Attend une réponse',
  failed: 'Échec',
  review: 'À relire',
  fallbackTitle: 'Nova',
};

function item(partial: Partial<PetCompanionTrayItem>): PetCompanionTrayItem {
  return {
    id: 'i',
    dismissKey: 'i',
    sessionId: 's1',
    status: 'running',
    priority: 0,
    title: 'Session',
    subtitle: null,
    activityAtMs: null,
    expiresAtMs: null,
    actions: { open: true, dismiss: true, quickReply: true },
    ...partial,
  };
}

function model(partial: Partial<PetCompanionActivityModel>): PetCompanionActivityModel {
  return { state: 'idle', reason: 'idle', sessionId: null, trayItems: [], ...partial };
}

describe('buildNovaCompanionActivityContent', () => {
  it('has nothing to show while everything is idle', () => {
    expect(buildNovaCompanionActivityContent(model({}), labels)).toBeNull();
  });

  it('describes the first tray item: its session, its state and what it is waiting for', () => {
    const content = buildNovaCompanionActivityContent(model({
      state: 'waiting',
      reason: 'waiting',
      sessionId: 's2',
      trayItems: [
        item({ sessionId: 's2', status: 'waiting', title: 'Refonte Lexium', subtitle: 'Autoriser la commande git push ?' }),
        item({ sessionId: 's3', status: 'running', title: 'Autre' }),
      ],
    }), labels);

    expect(content).toEqual({
      state: 'waiting',
      stateLabel: 'Attend une réponse',
      title: 'Refonte Lexium',
      detail: 'Autoriser la commande git push ?',
    });
  });

  it('still shows the state when the active session has no tray item', () => {
    expect(buildNovaCompanionActivityContent(model({ state: 'running', reason: 'running', sessionId: 's1' }), labels)).toEqual({
      state: 'running',
      stateLabel: 'Travaille',
      title: 'Nova',
      detail: '',
    });
  });
});

describe('buildNovaCompanionPipContent', () => {
  it('says the pet is resting when everything is idle', () => {
    expect(buildNovaCompanionPipContent(model({}), labels)).toEqual({ state: 'idle', stateLabel: 'Au repos', title: '' });
  });

  it('shows the state and the title of the session concerned', () => {
    expect(buildNovaCompanionPipContent(model({
      state: 'waiting',
      reason: 'waiting',
      sessionId: 's2',
      trayItems: [item({ sessionId: 's2', status: 'waiting', title: ' Refonte Lexium ' })],
    }), labels)).toEqual({ state: 'waiting', stateLabel: 'Attend une réponse', title: 'Refonte Lexium' });
  });
});
