import * as React from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { t } from '@/text';

import { useNovaAppPrefs } from './novaAppPrefs';
import { fetchNovaArtefacts, type NovaArtefact } from './novaArtefacts';
import { NovaWebFrame } from './NovaWebFrame';

type ListState =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'ready'; items: readonly NovaArtefact[] }>
  | Readonly<{ status: 'error' }>;

function formatModified(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null;
}

/**
 * Nova: the HTML pages the PC serves under `<artefactsUrl>/`, listed from `index.json`, shown in
 * the app. Used as a screen from the home page and as a tab beside a session on wide screens.
 */
export function NovaArtefactsPanel() {
  const { theme } = useUnistyles();
  const { artefactsUrl } = useNovaAppPrefs();
  const [list, setList] = React.useState<ListState>({ status: 'loading' });
  const [open, setOpen] = React.useState<NovaArtefact | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    setList((current) => (current.status === 'ready' ? current : { status: 'loading' }));
    fetchNovaArtefacts(artefactsUrl, controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) setList({ status: 'ready', items });
      },
      () => {
        if (!controller.signal.aborted) setList({ status: 'error' });
      },
    );
    return () => controller.abort();
  }, [artefactsUrl, reloadKey]);

  if (open) {
    return (
      <View style={styles.container}>
        <View style={styles.toolbar}>
          <Pressable onPress={() => setOpen(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('common.back')} style={styles.toolbarButton}>
            <Icon name="arrow-left" size={18} color={theme.colors.text.secondary} />
          </Pressable>
          <Text style={styles.toolbarTitle} numberOfLines={1}>{open.titre}</Text>
        </View>
        <NovaWebFrame url={open.url} title={open.titre} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <Text style={styles.toolbarTitle}>{t('nova.artefacts.title')}</Text>
        <Pressable onPress={() => setReloadKey((key) => key + 1)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('nova.artefacts.reload')} style={styles.toolbarButton}>
          <Icon name="arrow-clockwise" size={18} color={theme.colors.text.secondary} />
        </Pressable>
      </View>
      {list.status === 'loading' ? (
        <View style={styles.center}><ActivityIndicator color={theme.colors.text.secondary} /></View>
      ) : list.status === 'error' ? (
        <View style={styles.center}><Text style={styles.muted}>{t('nova.artefacts.error')}</Text></View>
      ) : list.items.length === 0 ? (
        <View style={styles.center}><Text style={styles.muted}>{t('nova.artefacts.empty')}</Text></View>
      ) : (
        <FlatList
          data={list.items}
          keyExtractor={(item) => item.nom}
          renderItem={({ item }) => (
            <Pressable onPress={() => setOpen(item)} accessibilityRole="button" style={styles.row}>
              <Icon name="file-text" size={18} color={theme.colors.text.secondary} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>{item.titre}</Text>
                {formatModified(item.modifie) ? <Text style={styles.muted}>{formatModified(item.modifie)}</Text> : null}
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background.canvas,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border.default,
  },
  toolbarButton: {
    padding: 4,
  },
  toolbarTitle: {
    flex: 1,
    ...Typography.default('semiBold'),
    fontSize: 15,
    color: theme.colors.text.primary,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border.default,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...Typography.default('regular'),
    fontSize: 15,
    color: theme.colors.text.primary,
  },
  muted: {
    ...Typography.default('regular'),
    fontSize: 13,
    color: theme.colors.text.secondary,
  },
}));
