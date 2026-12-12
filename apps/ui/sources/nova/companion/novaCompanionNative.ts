import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';

import type { NovaCompanionPipContent } from './novaCompanionActivity';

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
  /** Ends every Live Activity but one (the PC may have started several). */
  keepSingleActivity(): Promise<void>;
  endActivity(): Promise<void>;
  pipSupported(): boolean;
  setPipEnabled(enabled: boolean): Promise<string | null>;
  setPipContent(content: NovaCompanionPipContent): Promise<void>;
  addListener(event: 'onPipStatus', listener: (status: NovaCompanionPipStatus) => void): EventSubscription;
  addListener(event: 'onActivityPushToken', listener: (token: NovaCompanionPushToken) => void): EventSubscription;
  /** Sends the known push tokens (push to start, current activity) as onActivityPushToken events. */
  observeActivityPushTokens(): Promise<void>;
}>;

let cached: NovaCompanionNativeModule | null | undefined;

export function novaCompanionNative(): NovaCompanionNativeModule | null {
  if (cached === undefined) {
    cached = requireOptionalNativeModule<NovaCompanionNativeModule>('NovaCompanion');
  }
  return cached;
}
