import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { EmptyState } from '@/components/ui/empty/EmptyState';
import { Icon } from '@/components/ui/icons/Icon';
import { SegmentedTabBar, type SegmentedTab } from '@/components/ui/navigation/SegmentedTabBar';
import { useNovaCerveauJeton, useNovaCerveauJetonCharge } from '@/nova/adressage/novaCerveauJeton';
import { useNovaAppPrefs } from '@/nova/novaAppPrefs';
import { t } from '@/text';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

import { NovaDecisionsVue } from './NovaDecisionsVue';
import { NovaEcouteEtatDirect } from './NovaEcouteEtatDirect';
import { NovaEcouteReglagesVue } from './NovaEcouteReglagesVue';
import { NovaFinReunion } from './NovaFinReunion';
import { NovaPassagesVue } from './NovaPassagesVue';

type Onglet = 'passages' | 'decisions' | 'reglages';

/** « Écoute ambiante »: what the Mac heard, the decisions drawn from it, and how it listens. */
export default function NovaEcouteScreen() {
  const jeton = useNovaCerveauJeton();
  const jetonCharge = useNovaCerveauJetonCharge();
  const { artefactsUrl } = useNovaAppPrefs();
  const [onglet, setOnglet] = React.useState<Onglet>('passages');

  if (!isNovaVoiceBuild() || !jetonCharge) return null;
  if (!jeton) {
    return <EmptyState icon={<Icon name="microphone" size={28} />} title={t('nova.ecoute.tokenNeeded')} />;
  }

  const onglets: ReadonlyArray<SegmentedTab<Onglet>> = [
    { id: 'passages', label: t('nova.ecoute.tabPassages') },
    { id: 'decisions', label: t('nova.ecoute.tabDecisions') },
    { id: 'reglages', label: t('nova.ecoute.tabSettings') },
  ];
  const entete = (
    <View>
      <NovaEcouteEtatDirect />
      <NovaFinReunion artefactsUrl={artefactsUrl} jeton={jeton} />
      <View style={styles.onglets}>
        <SegmentedTabBar tabs={onglets} activeTabId={onglet} onSelectTab={setOnglet} />
      </View>
    </View>
  );

  switch (onglet) {
    case 'passages':
      return <NovaPassagesVue artefactsUrl={artefactsUrl} jeton={jeton} entete={entete} />;
    case 'decisions':
      return <NovaDecisionsVue artefactsUrl={artefactsUrl} jeton={jeton} entete={entete} />;
    case 'reglages':
      return <NovaEcouteReglagesVue artefactsUrl={artefactsUrl} jeton={jeton} entete={entete} />;
  }
}

const styles = StyleSheet.create(() => ({
  onglets: {
    marginHorizontal: 16,
    marginVertical: 12,
  },
}));
