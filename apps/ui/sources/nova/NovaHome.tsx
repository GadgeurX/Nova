import * as React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { t } from '@/text';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

import { AskNovaBar } from './AskNovaBar';

/** Nova builds only (`EXPO_PUBLIC_NOVA_VOICE_DEFAULTS=1`): the Ask Nova bar on the phone home. */
export function NovaHomeTop() {
  return isNovaVoiceBuild() ? <AskNovaBar /> : null;
}

/** Nova builds only: the Ask Nova bar above the primary pane of the wide home screen. */
export function NovaHomePrimaryPane(props: Readonly<{ children: React.ReactNode }>) {
  if (!isNovaVoiceBuild()) return <>{props.children}</>;
  // The reply takes the whole pane and scrolls; the original pane content stays as the
  // placeholder until Nova has answered once today.
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ flex: 1, minHeight: 0, width: '100%', maxWidth: 900, alignSelf: 'center' }}>
        <AskNovaBar fill emptyFallback={props.children} />
      </View>
    </View>
  );
}

/**
 * Nova builds only: a fixed sidebar entry on wide layouts. The Ask Nova bar lives on the home
 * pane, which is hidden as soon as a session is open; this entry always leads back to it.
 */
export function NovaSidebarEntry(props: Readonly<{ pathname: string }>) {
  const router = useRouter();
  const { theme } = useUnistyles();
  if (!isNovaVoiceBuild()) return null;
  const active = props.pathname === '/';
  return (
    <Pressable
      onPress={() => router.push('/')}
      accessibilityRole="link"
      accessibilityState={{ selected: active }}
      style={[styles.entry, active ? styles.entryActive : null]}
    >
      <Icon name="chat-circle" size={18} color={active ? theme.colors.text.primary : theme.colors.text.secondary} />
      <Text style={styles.entryText}>{t('nova.ask.placeholder')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: theme.colors.surface.elevated,
  },
  entryActive: {
    backgroundColor: theme.colors.input.background,
  },
  entryText: {
    ...Typography.default('semiBold'),
    fontSize: 15,
    color: theme.colors.text.primary,
  },
}));
