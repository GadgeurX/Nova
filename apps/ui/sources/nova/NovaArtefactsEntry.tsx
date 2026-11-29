import * as React from 'react';
import { Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { t } from '@/text';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

export const NOVA_ARTEFACTS_ROUTE = '/nova/artefacts';

/** Nova builds only: a fixed entry to the artifact pages at the top of the wide sidebar. */
export function NovaArtefactsSidebarEntry(props: Readonly<{ pathname: string }>) {
  const router = useRouter();
  const { theme } = useUnistyles();
  if (!isNovaVoiceBuild()) return null;
  const active = props.pathname === NOVA_ARTEFACTS_ROUTE;
  return (
    <Pressable
      onPress={() => router.push(NOVA_ARTEFACTS_ROUTE)}
      accessibilityRole="link"
      accessibilityState={{ selected: active }}
      style={[styles.entry, active ? styles.entryActive : null]}
    >
      <Icon name="files" size={18} color={active ? theme.colors.text.primary : theme.colors.text.secondary} />
      <Text style={styles.entryText}>{t('nova.artefacts.title')}</Text>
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
