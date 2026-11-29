import * as React from 'react';
import { Platform } from 'react-native';

import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { Switch } from '@/components/ui/forms/Switch';
import { Modal } from '@/modal';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { setNovaAppPrefs, useNovaAppPrefs, type NovaAppPrefs } from './novaAppPrefs';

/** Nova: where the Nova session of the day runs, and where the artifact pages come from. */
export function NovaAskSettings() {
  const prefs = useNovaAppPrefs();

  const edit = (key: 'coordinatorMachine' | 'coordinatorDirectory' | 'artefactsUrl', title: string) => {
    fireAndForget((async () => {
      const raw = await Modal.prompt(title, undefined, { defaultValue: prefs[key], placeholder: prefs[key] });
      if (raw === null || !raw.trim()) return;
      setNovaAppPrefs({ [key]: raw.trim() } as Partial<NovaAppPrefs>);
    })(), { tag: `NovaAskSettings.${key}` });
  };

  return (
    <ItemList>
      <ItemGroup title={t('nova.ask.coordinatorGroup')} footer={t('nova.ask.coordinatorFooter')}>
        <Item
          title={t('nova.ask.machineTitle')}
          detail={prefs.coordinatorMachine}
          onPress={() => edit('coordinatorMachine', t('nova.ask.machineTitle'))}
        />
        <Item
          title={t('nova.ask.directoryTitle')}
          detail={prefs.coordinatorDirectory}
          onPress={() => edit('coordinatorDirectory', t('nova.ask.directoryTitle'))}
        />
        <Item
          title={t('nova.ask.dailyTitle')}
          subtitle={t('nova.ask.dailySubtitle')}
          rightElement={<Switch value={prefs.dailyRenewal} onValueChange={(v) => setNovaAppPrefs({ dailyRenewal: v })} />}
        />
      </ItemGroup>
      {Platform.OS === 'ios' ? (
        <ItemGroup title={t('nova.companion.groupTitle')} footer={t('nova.companion.groupFooter')}>
          <Item
            title={t('nova.companion.pipTitle')}
            subtitle={t('nova.companion.pipSubtitle')}
            rightElement={<Switch value={prefs.companionPip} onValueChange={(v) => setNovaAppPrefs({ companionPip: v })} />}
          />
        </ItemGroup>
      ) : null}
      <ItemGroup title={t('nova.artefacts.title')}>
        <Item
          title={t('nova.artefacts.urlTitle')}
          detail={prefs.artefactsUrl}
          onPress={() => edit('artefactsUrl', t('nova.artefacts.urlTitle'))}
        />
      </ItemGroup>
    </ItemList>
  );
}
