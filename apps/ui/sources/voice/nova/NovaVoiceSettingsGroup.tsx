import * as React from 'react';
import { Platform } from 'react-native';
import { useRouter } from 'expo-router';

import { useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { Switch } from '@/components/ui/forms/Switch';
import { Modal } from '@/modal';
import { applyNovaEdgeTts, isNovaEdgeTts } from '@/sync/domains/settings/novaVoiceDefaults';
import type { VoiceSettings } from '@/sync/domains/settings/voiceSettings';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { resolveConfiguredLocalSttProvider, resolveEffectiveLocalSttProvider } from '@/voice/local/localVoiceSettings';

import { clampNovaSilenceMs } from './energyEndpointDetector';
import { NovaVoixReglage } from './voix/NovaVoixReglage';
import { isNovaWebMicCaptureSupported } from './novaWebMicCapture';
import { setNovaAppPrefs, useNovaAppPrefs } from '@/nova/novaAppPrefs';
import { setNovaCerveauJeton, useNovaCerveauJeton } from '@/nova/adressage/novaCerveauJeton';
import { clampNovaSpeechPauseMs, setNovaVoicePrefs, useNovaVoicePrefs, type NovaSpeechMode, type NovaSttEngine } from './novaVoicePrefs';

type LocalTts = VoiceSettings['adapters']['local_conversation']['tts'];

const STT_ENGINE_OPTIONS: ReadonlyArray<{ engine: NovaSttEngine; title: () => string; subtitle: () => string }> = [
  { engine: 'apple', title: () => t('nova.voice.sttApple'), subtitle: () => t('nova.voice.sttAppleSubtitle') },
  { engine: 'settings', title: () => t('nova.voice.sttSettings'), subtitle: () => t('nova.voice.sttSettingsSubtitle') },
];

const SPEECH_MODE_OPTIONS: ReadonlyArray<{ mode: NovaSpeechMode; title: () => string; subtitle?: () => string }> = [
  { mode: 'summary', title: () => t('nova.voice.speechSummary'), subtitle: () => t('nova.voice.speechSummarySubtitle') },
  { mode: 'full', title: () => t('nova.voice.speechFull'), subtitle: () => t('nova.voice.speechFullSubtitle') },
  { mode: 'off', title: () => t('nova.voice.speechOff') },
  { mode: 'original', title: () => t('nova.voice.speechOriginal') },
];

/** Nova voice options of this device, shown under the local voice STT/TTS settings. */
export function NovaVoiceSettingsGroup(props: {
  cfgStt: unknown;
  tts: LocalTts;
  setTts: (next: LocalTts) => void;
}) {
  const prefs = useNovaVoicePrefs();
  const appPrefs = useNovaAppPrefs();
  const cerveauJeton = useNovaCerveauJeton();
  const router = useRouter();
  const { theme } = useUnistyles();
  const sttProvider = resolveEffectiveLocalSttProvider(resolveConfiguredLocalSttProvider(props.cfgStt));
  const whisperOnWeb = sttProvider === 'openai_compat' && isNovaWebMicCaptureSupported();
  const edgeActive = isNovaEdgeTts(props.tts);

  const promptSilence = () => {
    fireAndForget((async () => {
      const raw = await Modal.prompt(t('nova.voice.silenceTitle'), undefined, {
        inputType: 'numeric',
        placeholder: String(prefs.silenceMs),
      });
      if (raw === null) return;
      const value = Number(String(raw).trim());
      if (!Number.isFinite(value)) return;
      setNovaVoicePrefs({ silenceMs: clampNovaSilenceMs(value) });
    })(), { tag: 'NovaVoiceSettingsGroup.promptSilence' });
  };

  const promptSpeechPause = () => {
    fireAndForget((async () => {
      const raw = await Modal.prompt(t('nova.voice.speechPauseTitle'), t('nova.voice.speechPauseSubtitle'), {
        inputType: 'numeric',
        placeholder: String(prefs.speechPauseMs / 1000),
      });
      if (raw === null) return;
      const seconds = Number(String(raw).trim().replace(',', '.'));
      if (!Number.isFinite(seconds)) return;
      setNovaVoicePrefs({ speechPauseMs: clampNovaSpeechPauseMs(seconds * 1000) });
    })(), { tag: 'NovaVoiceSettingsGroup.promptSpeechPause' });
  };

  const promptList = (key: 'speechTerms' | 'speechCorrections', title: string, placeholder: string) => {
    fireAndForget((async () => {
      const current = prefs[key].split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).join('; ');
      const raw = await Modal.prompt(title, undefined, { defaultValue: current, placeholder });
      if (raw === null) return;
      const lines = String(raw).split(/;|\r?\n/u).map((line) => line.trim()).filter(Boolean);
      setNovaVoicePrefs({ [key]: lines.join('\n') });
    })(), { tag: `NovaVoiceSettingsGroup.${key}` });
  };
  const countLines = (text: string) => String(text.split(/\r?\n/u).filter((line) => line.trim()).length);

  return (
    <>
    <ItemGroup title={t('nova.voice.sttTitle')}>
      {STT_ENGINE_OPTIONS.map((option) => (
        <Item
          key={option.engine}
          title={option.title()}
          subtitle={option.subtitle()}
          rightElement={prefs.sttEngine === option.engine ? <Icon name="check" size={20} color={theme.colors.accent.blue} /> : null}
          showChevron={false}
          onPress={() => setNovaVoicePrefs({ sttEngine: option.engine })}
        />
      ))}
      {prefs.sttEngine === 'apple' ? (
        <>
          <Item
            title={t('nova.voice.voiceProcessingTitle')}
            subtitle={t('nova.voice.voiceProcessingSubtitle')}
            rightElement={<Switch value={prefs.speechVoiceProcessing} onValueChange={(v) => setNovaVoicePrefs({ speechVoiceProcessing: v })} />}
          />
          <Item
            title={t('nova.voice.vocabularyTitle')}
            subtitle={t('nova.voice.vocabularySubtitle')}
            detail={countLines(prefs.speechTerms)}
            onPress={() => promptList('speechTerms', t('nova.voice.vocabularyTitle'), 'GitHub; Xcode')}
          />
          <Item
            title={t('nova.voice.correctionsTitle')}
            subtitle={t('nova.voice.correctionsSubtitle')}
            detail={countLines(prefs.speechCorrections)}
            onPress={() => promptList('speechCorrections', t('nova.voice.correctionsTitle'), 'cloud code → Claude Code')}
          />
        </>
      ) : null}
    </ItemGroup>
    <ItemGroup title={t('nova.voice.groupTitle')} footer={t('nova.voice.groupFooter')}>
      <Item
        title={t('nova.voice.liveTextTitle')}
        subtitle={t('nova.voice.liveTextSubtitle')}
        rightElement={<Switch value={prefs.liveText} onValueChange={(v) => setNovaVoicePrefs({ liveText: v })} />}
      />
      {whisperOnWeb ? (
        <>
          <Item
            title={t('nova.voice.handsFreeTitle')}
            subtitle={t('nova.voice.handsFreeSubtitle')}
            rightElement={
              <Switch value={prefs.whisperHandsFree} onValueChange={(v) => setNovaVoicePrefs({ whisperHandsFree: v })} />
            }
          />
          <Item
            title={t('nova.voice.silenceTitle')}
            detail={String(prefs.silenceMs)}
            onPress={promptSilence}
          />
        </>
      ) : null}
      {Platform.OS === 'web' ? (
        <Item
          title={t('nova.voice.speechPauseTitle')}
          subtitle={t('nova.voice.speechPauseSubtitle')}
          detail={`${(prefs.speechPauseMs / 1000).toLocaleString()} s`}
          onPress={promptSpeechPause}
        />
      ) : null}
      {Platform.OS === 'web' ? (
        <Item
          title={t('nova.voice.wakeWordTitle')}
          subtitle={t('nova.voice.wakeWordSubtitle')}
          rightElement={<Switch value={prefs.agentWakeWord} onValueChange={(v) => setNovaVoicePrefs({ agentWakeWord: v })} />}
        />
      ) : null}
      {isNovaWebMicCaptureSupported() ? (
        <Item
          title={t('nova.voice.interruptTitle')}
          subtitle={t('nova.voice.interruptSubtitle')}
          rightElement={<Switch value={prefs.voiceInterrupt} onValueChange={(v) => setNovaVoicePrefs({ voiceInterrupt: v })} />}
        />
      ) : null}
      <Item
        title={t('nova.voice.edgeTitle')}
        detail={edgeActive ? t('nova.voice.edgeActive') : t('nova.voice.edgeUse')}
        showChevron={!edgeActive}
        onPress={edgeActive ? undefined : () => props.setTts(applyNovaEdgeTts(props.tts))}
      />
    </ItemGroup>
    <ItemGroup title={t('nova.companion.groupTitle')} footer={Platform.OS === 'ios' ? t('nova.companion.groupFooter') : undefined}>
      {Platform.OS === 'ios' ? (
        <Item
          title={t('nova.companion.pipTitle')}
          subtitle={t('nova.companion.pipSubtitle')}
          rightElement={<Switch value={appPrefs.companionPip} onValueChange={(v) => setNovaAppPrefs({ companionPip: v })} />}
        />
      ) : null}
      <Item
        title={t('nova.artefacts.urlTitle')}
        detail={appPrefs.artefactsUrl}
        onPress={() => {
          fireAndForget((async () => {
            const raw = await Modal.prompt(t('nova.artefacts.urlTitle'), undefined, { defaultValue: appPrefs.artefactsUrl });
            if (raw === null || !String(raw).trim()) return;
            setNovaAppPrefs({ artefactsUrl: String(raw).trim() });
          })(), { tag: 'NovaVoiceSettingsGroup.artefactsUrl' });
        }}
      />
      <Item
        title={t('nova.questions.tokenTitle')}
        detail={cerveauJeton ? t('nova.questions.tokenSet') : t('nova.questions.tokenMissing')}
        onPress={() => {
          fireAndForget((async () => {
            const raw = await Modal.prompt(t('nova.questions.tokenTitle'), undefined, { inputType: 'secure-text' });
            if (raw === null) return;
            await setNovaCerveauJeton(String(raw));
          })(), { tag: 'NovaVoiceSettingsGroup.cerveauJeton' });
        }}
      />
      <Item
        title={t('nova.ecoute.title')}
        subtitle={t('nova.ecoute.entrySubtitle')}
        icon={<Icon name="microphone" size={24} color={theme.colors.accent.blue} />}
        onPress={() => router.push('/settings/ecoute')}
      />
    </ItemGroup>
    <ItemGroup title={t('nova.voice.speechTitle')}>
      {SPEECH_MODE_OPTIONS.map((option) => (
        <Item
          key={option.mode}
          title={option.title()}
          subtitle={option.subtitle?.()}
          rightElement={prefs.speechMode === option.mode ? <Icon name="check" size={20} color={theme.colors.accent.blue} /> : null}
          showChevron={false}
          onPress={() => setNovaVoicePrefs({ speechMode: option.mode })}
        />
      ))}
    </ItemGroup>
    <NovaVoixReglage tts={props.tts} />
    </>
  );
}
