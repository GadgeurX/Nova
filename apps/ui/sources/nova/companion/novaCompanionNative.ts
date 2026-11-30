import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

import type { NovaCompanionActivityContent, NovaCompanionPipContent } from './novaCompanionActivity';

export type NovaCompanionSpriteConfig = Readonly<{
  uri: string;
  cellWidth: number;
  cellHeight: number;
  rows: ReadonlyArray<Readonly<{ state: string; row: number; frames: number; durationsMs: readonly number[] }>>;
}>;

export type NovaCompanionPushToken = Readonly<{ type: 'activite' | 'demarrage'; token: string; env: 'sandbox' | 'production' }>;

export type NovaCompanionPipStatus = Readonly<{ status: string; error?: string | null }>;

/** The NovaCompanion iOS module (modules/nova-companion). Absent on other platforms and in Happier. */
type NovaCompanionNativeModule = Readonly<{
  configureSprites(config: NovaCompanionSpriteConfig): Promise<boolean>;
  liveActivitiesEnabled(): boolean;
  updateActivity(content: NovaCompanionActivityContent & Readonly<{ petName: string }>): Promise<string | null>;
  endActivity(): Promise<void>;
  pipSupported(): boolean;
  setPipEnabled(enabled: boolean): Promise<string | null>;
  setPipContent(content: NovaCompanionPipContent): Promise<void>;
  addListener(event: 'onPipStatus', listener: (status: NovaCompanionPipStatus) => void): EventSubscription;
  addListener(event: 'onActivityPushToken', listener: (token: NovaCompanionPushToken) => void): EventSubscription;
  /** Absent from builds made before the PC kept the Live Activity current. */
  observeActivityPushTokens?(): Promise<void>;
}>;

let cached: NovaCompanionNativeModule | null | undefined;

export function novaCompanionNative(): NovaCompanionNativeModule | null {
  if (cached === undefined) {
    cached = requireOptionalNativeModule<NovaCompanionNativeModule>('NovaCompanion');
  }
  return cached;
}
