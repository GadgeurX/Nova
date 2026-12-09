import * as React from 'react';
import { useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { t } from '@/text';
import { invokeTauri, isTauriDesktop } from '@/utils/platform/tauri';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { useNovaEcouteEtat } from '../novaEcouteEtat';

const identite = <T,>(etat: T) => etat;

/** The Mac's listening as it is right now. Only the Mac listens, so other devices show nothing. */
export function NovaEcouteEtatDirect() {
  if (!isTauriDesktop()) return null;
  return <EtatDirect />;
}

function EtatDirect() {
  const etat = useNovaEcouteEtat(identite);
  const { theme } = useUnistyles();
  if (!etat) return null;

  const basculer = () => {
    fireAndForget(invokeTauri('nova_ecoute_activer', { active: !etat.ecoute }), { tag: 'NovaEcouteEtatDirect.basculer' });
  };
  const erreur = etat.erreur ?? etat.erreurEnvoi;

  return (
    <ItemGroup>
      <Item
        title={etat.ecoute ? t('nova.ecoute.liveOn') : t('nova.ecoute.liveOff')}
        subtitle={etat.chargement ?? etat.raison ?? undefined}
        detail={etat.modele ? t('nova.ecoute.liveEngine', { modele: etat.modele }) : undefined}
        icon={<Icon name={etat.ecoute ? 'microphone' : 'pause-circle'} size={24} color={etat.ecoute ? theme.colors.accent.blue : theme.colors.text.secondary} />}
        showChevron={false}
      />
      {etat.enAttente > 0 ? (
        <Item title={t('nova.ecoute.liveQueue', { count: etat.enAttente })} icon={<Icon name="clock" size={24} color={theme.colors.text.secondary} />} showChevron={false} />
      ) : null}
      {erreur ? (
        <Item
          title={erreur}
          titleStyle={{ color: theme.colors.status.error }}
          icon={<Icon name="warning" size={24} color={theme.colors.status.error} />}
          showChevron={false}
        />
      ) : null}
      <Item
        title={etat.ecoute ? t('nova.ecoute.stopNow') : t('nova.ecoute.listenNow')}
        icon={<Icon name={etat.ecoute ? 'pause-circle' : 'play'} size={24} color={theme.colors.accent.blue} />}
        onPress={basculer}
        showChevron={false}
      />
    </ItemGroup>
  );
}
