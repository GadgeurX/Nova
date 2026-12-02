import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { MarkdownView } from '@/components/markdown/MarkdownView';
import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import type { CustomModalInjectedProps } from '@/modal';
import { t } from '@/text';

import type { NovaReleveResult } from './novaReleveApi';

export type NovaReleveSummaryModalProps = CustomModalInjectedProps & Readonly<{ result: NovaReleveResult }>;

/** After a relève: what Nova kept of the old conversation, what it added to its memory, what it still follows. */
export function NovaReleveSummaryModal(props: NovaReleveSummaryModalProps) {
  const { result } = props;
  return (
    <ItemList>
      {result.resume ? (
        <View style={styles.summary}>
          <MarkdownView markdown={result.resume} selectable />
        </View>
      ) : null}
      {result.memoireAjoutes.length > 0 ? (
        <ItemGroup title={t('nova.releve.memoryTitle')}>
          {result.memoireAjoutes.map((entry, index) => (
            <Item
              key={`${entry.fichier}:${index}`}
              title={entry.fait}
              titleLines={0}
              subtitle={entry.fichier || undefined}
              showChevron={false}
            />
          ))}
        </ItemGroup>
      ) : null}
      {result.enfants.length > 0 ? (
        <ItemGroup title={t('nova.releve.childrenTitle')}>
          {result.enfants.map((child, index) => (
            <Item key={child.id || String(index)} title={child.titre || child.id} showChevron={false} />
          ))}
        </ItemGroup>
      ) : null}
      <View style={styles.footer}>
        <RoundButton title={t('nova.releve.continueAction')} onPress={props.onClose} testID="nova-releve-summary-continue" />
      </View>
    </ItemList>
  );
}

const styles = StyleSheet.create({
  summary: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
});
