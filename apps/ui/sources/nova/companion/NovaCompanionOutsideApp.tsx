import * as React from 'react';
import { Platform } from 'react-native';
import { Asset } from 'expo-asset';
import type { ImageProps } from 'expo-image';

import { PET_ATLAS_V1, PET_ANIMATION_ROWS_V1 } from '@happier-dev/protocol';

import { usePetCompanionActivityModel, usePetCompanionTrayDismissals } from '@/components/pets/activity';
import { DEFAULT_BUILT_IN_PET_ID, resolveBuiltInPetPackage } from '@/components/pets/builtIns/builtInPetRegistry';
import { usePetSpritesheetSource } from '@/components/pets/render/usePetSpritesheetSource';
import type { SelectedPetPackageSource } from '@/components/pets/source/resolveSelectedPetPackage';
import { useSelectedPetPackage } from '@/components/pets/source/useSelectedPetPackage';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

import { useNovaAppPrefs } from '../novaAppPrefs';
import { buildNovaCompanionActivityContent, buildNovaCompanionPipContent } from './novaCompanionActivity';
import { novaCompanionNative } from './novaCompanionNative';
import { sendNovaActivityToken } from './novaCompanionPushTokens';

const SPRITE_ROWS = PET_ANIMATION_ROWS_V1.map((row) => ({
  state: row.state,
  row: row.row,
  frames: row.frames,
  durationsMs: row.durationsMs,
}));

/** A file or data URI the native side can read, from what the pet renderer uses. */
async function resolveSpritesheetUri(source: ImageProps['source']): Promise<string | null> {
  if (typeof source === 'number') {
    const asset = Asset.fromModule(source);
    await asset.downloadAsync();
    return asset.localUri ?? null;
  }
  if (typeof source === 'string') return source;
  if (source && !Array.isArray(source) && typeof source === 'object' && 'uri' in source && typeof source.uri === 'string') {
    return source.uri;
  }
  return null;
}

/**
 * Nova builds on iPhone: the pet companion lives outside the app. A Live Activity (lock screen and
 * Dynamic Island) follows the most important session, and an optional Picture in Picture window
 * shows the animated pet when leaving the app. Inside the app the companion is hidden.
 */
export function NovaCompanionOutsideAppMount(): React.ReactElement | null {
  if (Platform.OS !== 'ios' || !isNovaVoiceBuild() || !novaCompanionNative()) return null;
  return <NovaCompanionOutsideAppRuntime />;
}

function NovaCompanionOutsideAppRuntime(): React.ReactElement | null {
  const selected = useSelectedPetPackage();
  if (!selected.enabled || !selected.source) return <NovaCompanionStopped />;
  return <NovaCompanionActive source={selected.source} />;
}

function NovaCompanionStopped(): null {
  React.useEffect(() => {
    const native = novaCompanionNative();
    if (!native) return;
    fireAndForget(native.endActivity(), { tag: 'NovaCompanion.endActivity' });
    fireAndForget(native.setPipEnabled(false), { tag: 'NovaCompanion.disablePip' });
  }, []);
  return null;
}

function NovaCompanionActive(props: Readonly<{ source: SelectedPetPackageSource }>): null {
  const native = novaCompanionNative();
  const { dismissedTrayItemKeys } = usePetCompanionTrayDismissals();
  const model = usePetCompanionActivityModel({ dismissedTrayItemKeys });
  const spritesheet = usePetSpritesheetSource(props.source, DEFAULT_BUILT_IN_PET_ID);
  const { companionPip: pipEnabled, artefactsUrl } = useNovaAppPrefs();
  const petName = props.source.kind === 'builtIn' ? resolveBuiltInPetPackage(props.source.petId).manifest.displayName : '';

  React.useEffect(() => {
    if (!native) return;
    let cancelled = false;
    fireAndForget((async () => {
      const uri = await resolveSpritesheetUri(spritesheet);
      if (cancelled || !uri) return;
      await native.configureSprites({
        uri,
        cellWidth: PET_ATLAS_V1.cellWidth,
        cellHeight: PET_ATLAS_V1.cellHeight,
        rows: SPRITE_ROWS,
      });
    })(), { tag: 'NovaCompanion.configureSprites' });
    return () => {
      cancelled = true;
    };
  }, [native, spritesheet]);

  const labels = React.useMemo(() => ({
    idle: t('nova.companion.stateIdle'),
    running: t('nova.companion.stateRunning'),
    waiting: t('nova.companion.stateWaiting'),
    failed: t('nova.companion.stateFailed'),
    review: t('nova.companion.stateReview'),
    fallbackTitle: petName || 'Nova',
  }), [petName]);
  const content = React.useMemo(() => buildNovaCompanionActivityContent(model, labels), [model, labels]);
  const pipContent = React.useMemo(() => buildNovaCompanionPipContent(model, labels), [model, labels]);

  React.useEffect(() => {
    if (!native) return;
    if (!content) {
      fireAndForget(native.endActivity(), { tag: 'NovaCompanion.endActivity' });
      return;
    }
    // The native side skips an update whose content did not change.
    fireAndForget(native.updateActivity({ ...content, petName }).then(async (error) => {
      if (error) console.warn(`[NovaCompanion] Live Activity: ${error}`);
      else await native.observeActivityPushTokens?.();
    }), { tag: 'NovaCompanion.updateActivity' });
  }, [native, content, petName]);

  // The PC keeps the Live Activity current (and can start one) while the app sleeps: it needs the tokens.
  React.useEffect(() => {
    if (!native?.observeActivityPushTokens) return;
    const subscription = native.addListener('onActivityPushToken', (token) => {
      fireAndForget(sendNovaActivityToken(artefactsUrl, token, petName || 'Nova').then((ok) => {
        if (!ok) console.warn('[NovaCompanion] the PC did not take the Live Activity token');
      }), { tag: 'NovaCompanion.sendActivityToken' });
    });
    fireAndForget(native.observeActivityPushTokens(), { tag: 'NovaCompanion.observeActivityPushTokens' });
    return () => subscription.remove();
  }, [native, artefactsUrl, petName]);

  React.useEffect(() => {
    if (!native) return;
    fireAndForget(native.setPipEnabled(pipEnabled).then((error) => {
      if (error) console.warn(`[NovaCompanion] Picture in Picture: ${error}`);
    }), { tag: 'NovaCompanion.setPipEnabled' });
  }, [native, pipEnabled]);

  React.useEffect(() => {
    if (!native || !pipEnabled) return;
    fireAndForget(native.setPipContent(pipContent), { tag: 'NovaCompanion.setPipContent' });
  }, [native, pipEnabled, pipContent]);

  return null;
}
