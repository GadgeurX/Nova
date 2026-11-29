import * as React from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { MarkdownView } from '@/components/markdown/MarkdownView';
import { Icon } from '@/components/ui/icons/Icon';
import { Text, TextInput } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { readStoredSessionMessages } from '@/sync/domains/messages/readStoredSessionMessages';
import { getStorage } from '@/sync/domains/state/storageStore';
import { sync } from '@/sync/sync';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { startNovaDictation, type NovaDictation } from './novaDictation';
import {
  getRecordedNovaCoordinatorSessionId,
  novaSessionHref,
  sendToNovaCoordinator,
  speakNovaCoordinatorReply,
} from './novaCoordinatorService';
import { lastNovaReplyText, novaReplyDisplayText } from './novaReply';

type Phase = 'idle' | 'listening' | 'sending' | 'error';

const COLLAPSED_HEIGHT = 120;

function errorMessage(code: string): string {
  if (code === 'coordinator_machine_not_found') return t('nova.ask.errorMachine');
  if (code === 'spawn_target_unavailable') return t('nova.ask.errorOffline');
  return t('nova.ask.errorGeneric', { code });
}

/** The coordinator's last reply, recomputed only when that session's messages change. */
function useNovaReply(sessionId: string | null): Readonly<{ text: string | null; working: boolean }> {
  const store = getStorage();
  const version = store((state) => (sessionId ? state.sessionMessages[sessionId]?.messagesVersion ?? 0 : 0));
  const working = store((state) => (sessionId ? state.sessions[sessionId]?.thinking === true : false));
  const text = React.useMemo(
    () => (sessionId ? lastNovaReplyText(readStoredSessionMessages(store.getState(), sessionId)) : null),
    // `version` is the change signal of the messages read through the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, version, store],
  );
  return { text, working };
}

/**
 * Nova: "Ask Nova" at the top of the home screen. Text or voice goes to the Nova session of the
 * day (created on first use), its last reply shows below with a link to open the session, and a
 * voice question gets its spoken line read aloud.
 */
export function AskNovaBar(props: Readonly<{
  /** Wide home pane: the reply fills the remaining height and scrolls, never collapsed. */
  fill?: boolean;
  /** Shown in place of the reply when there is none yet (wide home pane). */
  emptyFallback?: React.ReactNode;
}> = {}) {
  const fill = props.fill === true;
  const { theme } = useUnistyles();
  const router = useRouter();
  const [draft, setDraft] = React.useState('');
  const [phase, setPhase] = React.useState<Phase>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [sessionId, setSessionId] = React.useState<string | null>(() => getRecordedNovaCoordinatorSessionId());
  const [expanded, setExpanded] = React.useState(false);
  const dictationRef = React.useRef<NovaDictation | null>(null);
  const reply = useNovaReply(sessionId);

  React.useEffect(() => {
    if (sessionId) sync.onSessionVisible(sessionId);
  }, [sessionId]);

  React.useEffect(() => () => dictationRef.current?.cancel(), []);

  const submit = React.useCallback((raw: string, fromVoice: boolean) => {
    const text = raw.trim();
    if (!text) return;
    setPhase('sending');
    setError(null);
    fireAndForget((async () => {
      try {
        const send = await sendToNovaCoordinator({ text, fromVoice });
        setSessionId(send.sessionId);
        setDraft('');
        setExpanded(true);
        setPhase('idle');
        if (fromVoice) await speakNovaCoordinatorReply(send);
      } catch (cause) {
        const code = (cause as { code?: unknown })?.code;
        setError(errorMessage(typeof code === 'string' ? code : cause instanceof Error ? cause.message : 'unknown'));
        setPhase('error');
      }
    })(), { tag: 'AskNovaBar.submit' });
  }, []);

  const toggleMic = React.useCallback(() => {
    if (dictationRef.current) {
      dictationRef.current.finish();
      return;
    }
    setError(null);
    setPhase('listening');
    fireAndForget((async () => {
      try {
        const dictation = await startNovaDictation({
          onPartial: (text) => setDraft(text),
          onFinal: (text) => {
            dictationRef.current = null;
            setPhase('idle');
            if (text) {
              setDraft(text);
              submit(text, true);
            }
          },
          onError: (code) => {
            dictationRef.current = null;
            setError(errorMessage(code));
            setPhase('error');
          },
        });
        if (!dictation) setPhase('idle');
        dictationRef.current = dictation;
      } catch (cause) {
        dictationRef.current = null;
        setError(errorMessage(cause instanceof Error ? cause.message : 'unknown'));
        setPhase('error');
      }
    })(), { tag: 'AskNovaBar.dictation' });
  }, [submit]);

  const busy = phase === 'sending';
  const listening = phase === 'listening';

  return (
    <View style={[styles.container, fill ? styles.containerFill : null]}>
      <View style={styles.inputRow}>
        <Icon name="sparkle" size={18} color={theme.colors.text.secondary} />
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder={listening ? t('nova.ask.listening') : t('nova.ask.placeholder')}
          placeholderTextColor={theme.colors.text.secondary}
          editable={!busy}
          onSubmitEditing={() => submit(draft, false)}
          returnKeyType="send"
          accessibilityLabel={t('nova.ask.placeholder')}
        />
        <Pressable
          onPress={toggleMic}
          disabled={busy}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={listening ? t('nova.ask.stopListening') : t('nova.ask.speak')}
          style={styles.iconButton}
        >
          <Icon name={listening ? 'stop-circle' : 'microphone'} size={20} color={listening ? theme.colors.accent.blue : theme.colors.text.secondary} />
        </Pressable>
        <Pressable
          onPress={() => submit(draft, false)}
          disabled={busy || !draft.trim()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('nova.ask.send')}
          style={styles.iconButton}
        >
          {busy
            ? <ActivityIndicator size="small" color={theme.colors.text.secondary} />
            : <Icon name="paper-plane-tilt" size={20} color={draft.trim() ? theme.colors.accent.blue : theme.colors.text.secondary} />}
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {sessionId && (reply.text || reply.working) ? (
        <View style={[styles.reply, fill ? styles.replyFit : null]}>
          {reply.text && fill ? (
            <ScrollView style={styles.replyScroll} contentContainerStyle={styles.replyScrollContent}>
              <MarkdownView markdown={novaReplyDisplayText(reply.text)} textStyle={styles.replyText} />
            </ScrollView>
          ) : reply.text ? (
            <Pressable onPress={() => setExpanded((value) => !value)} accessibilityRole="button">
              <View style={expanded ? null : styles.replyCollapsed}>
                <MarkdownView markdown={novaReplyDisplayText(reply.text)} textStyle={styles.replyText} />
              </View>
            </Pressable>
          ) : null}
          <View style={styles.replyFooter}>
            {reply.working ? <Text style={styles.muted}>{t('nova.ask.working')}</Text> : <View />}
            <View style={styles.links}>
              {reply.text && !fill ? (
                <Pressable onPress={() => setExpanded((value) => !value)} hitSlop={6} accessibilityRole="button">
                  <Text style={styles.link}>{expanded ? t('nova.ask.collapse') : t('nova.ask.expand')}</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => router.push(novaSessionHref(sessionId))} hitSlop={6} accessibilityRole="link">
                <Text style={styles.link}>{t('nova.ask.openSession')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : fill && props.emptyFallback ? (
        <View style={styles.replyFill}>{props.emptyFallback}</View>
      ) : null}

      <View style={styles.links}>
        {sessionId && !(reply.text || reply.working) ? (
          <Pressable onPress={() => router.push(novaSessionHref(sessionId))} hitSlop={6} accessibilityRole="link" style={styles.artefactsLink}>
            <Icon name="chat-circle" size={16} color={theme.colors.text.secondary} />
            <Text style={styles.muted}>{t('nova.ask.openSession')}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => router.push('/nova/artefacts')} hitSlop={6} accessibilityRole="link" style={styles.artefactsLink}>
          <Icon name="file-text" size={16} color={theme.colors.text.secondary} />
          <Text style={styles.muted}>{t('nova.artefacts.title')}</Text>
        </Pressable>
        <Pressable onPress={() => router.push('/nova/settings')} hitSlop={6} accessibilityRole="link" style={styles.artefactsLink}>
          <Icon name="sliders-horizontal" size={16} color={theme.colors.text.secondary} />
          <Text style={styles.muted}>{t('nova.ask.settingsTitle')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.input.background,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  input: {
    flex: 1,
    ...Typography.default('regular'),
    fontSize: 16,
    color: theme.colors.input.text,
    paddingVertical: 0,
    ...(Platform.select({ web: { outlineStyle: 'none', outlineWidth: 0 }, default: {} }) as object),
  },
  iconButton: {
    padding: 4,
  },
  error: {
    ...Typography.default('regular'),
    fontSize: 13,
    color: theme.colors.status.error,
  },
  containerFill: {
    flex: 1,
    minHeight: 0,
  },
  replyFill: {
    flex: 1,
    minHeight: 0,
  },
  // Wide pane: the reply card wraps a short answer and grows up to the pane height for a long one.
  replyFit: {
    flexShrink: 1,
    minHeight: 0,
  },
  replyScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  replyScrollContent: {
    paddingBottom: 8,
  },
  replyCollapsed: {
    maxHeight: COLLAPSED_HEIGHT,
    overflow: 'hidden',
  },
  reply: {
    backgroundColor: theme.colors.surface.elevated,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  replyText: {
    ...Typography.default('regular'),
    fontSize: 15,
    color: theme.colors.text.primary,
  },
  replyFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  links: {
    flexDirection: 'row',
    gap: 16,
  },
  link: {
    ...Typography.default('semiBold'),
    fontSize: 13,
    color: theme.colors.text.link,
  },
  muted: {
    ...Typography.default('regular'),
    fontSize: 13,
    color: theme.colors.text.secondary,
  },
  artefactsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
  },
}));
