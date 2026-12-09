import * as React from 'react';
import { AppState, Pressable } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';

import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Switch } from '@/components/ui/forms/Switch';
import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { Modal } from '@/modal';
import { t } from '@/text';
import { invokeTauri, isTauriDesktop } from '@/utils/platform/tauri';
import { fireAndForget } from '@/utils/system/fireAndForget';

import {
  ecrireNovaEcouteReglages,
  lireNovaEcouteReglages,
  sensibiliteDepuisSeuils,
  SENSIBILITES,
  type NovaEcouteReglages,
  type NovaModeleBatterie,
  type NovaPlageHoraire,
  type NovaSensibilite,
} from '../novaEcouteApi';
import { EchecLecture } from './NovaPassagesVue';
import { finDePause, lirePlageSaisie, typeDeJours, type NovaChoixPause, type NovaTypeDeJours } from './novaEcouteEcranLogique';
import { accepteParLePC } from './novaEcouteRetour';

type Acces = Readonly<{ artefactsUrl: string; jeton: string }>;

const CONSERVATIONS: ReadonlyArray<number | null> = [null, 7, 30, 90, 365];

/** The listening settings, stored on the PC and shared by the Mac and the iPhone. */
export function NovaEcouteReglagesVue(props: Acces & Readonly<{ entete: React.ReactElement }>) {
  const { artefactsUrl, jeton } = props;
  const { theme } = useUnistyles();
  const [reglages, setReglages] = React.useState<NovaEcouteReglages | null>(null);
  const [echec, setEchec] = React.useState<'jeton_refuse' | 'injoignable' | null>(null);
  const [menu, setMenu] = React.useState<'pause' | 'batterie' | 'sensibilite' | 'conservation' | null>(null);

  const relire = React.useCallback(() => {
    fireAndForget(lireNovaEcouteReglages({ artefactsUrl, jeton }).then((resultat) => {
      if (resultat.kind === 'ok') {
        setEchec(null);
        setReglages(resultat.reglages);
      } else {
        // The settings on screen stay as they were.
        setEchec(resultat.kind === 'jeton_refuse' ? 'jeton_refuse' : 'injoignable');
      }
    }), { tag: 'NovaEcouteReglagesVue.relire' });
  }, [artefactsUrl, jeton]);

  React.useEffect(() => {
    relire();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') relire();
    });
    return () => abonnement.remove();
  }, [relire]);

  const ecrire = React.useCallback((changements: Partial<NovaEcouteReglages>) => {
    fireAndForget((async () => {
      const resultat = await ecrireNovaEcouteReglages({ artefactsUrl, jeton, changements });
      if (!accepteParLePC(resultat) || resultat.kind !== 'ok') return;
      setReglages(resultat.reglages);
      // The Mac's listening applies it now instead of at its next check.
      if (isTauriDesktop()) await invokeTauri('nova_ecoute_relire_reglages').catch(() => undefined);
    })(), { tag: 'NovaEcouteReglagesVue.ecrire' });
  }, [artefactsUrl, jeton]);

  if (!reglages) {
    return (
      <ItemList>
        {props.entete}
        <EchecLecture echec={echec} />
      </ItemList>
    );
  }

  const enPause = reglages.pause_jusqu_a !== null && new Date(reglages.pause_jusqu_a).getTime() > Date.now();
  const sensibilite = sensibiliteDepuisSeuils(reglages.seuil_parler, reglages.seuil_carte);
  const icone = (nom: React.ComponentProps<typeof Icon>['name']) => <Icon name={nom} size={24} color={theme.colors.accent.blue} />;

  const pauseItems: DropdownMenuItem[] = [
    ...(enPause ? [{ id: 'reprendre', title: t('nova.ecoute.resume') }] : []),
    { id: '15min', title: t('nova.ecoute.pause15') },
    { id: '1h', title: t('nova.ecoute.pause1h') },
    { id: '2h', title: t('nova.ecoute.pause2h') },
    { id: 'demain', title: t('nova.ecoute.pauseTomorrow') },
  ];
  const batterieItems: DropdownMenuItem[] = [
    { id: 'hybride', title: t('nova.ecoute.batteryHybrid'), subtitle: t('nova.ecoute.batteryHybridSubtitle') },
    { id: 'parakeet', title: t('nova.ecoute.batteryParakeet'), subtitle: t('nova.ecoute.batteryParakeetSubtitle') },
    { id: 'whisper', title: t('nova.ecoute.batteryWhisper'), subtitle: t('nova.ecoute.batteryWhisperSubtitle') },
  ];
  const sensibiliteItems: DropdownMenuItem[] = [
    { id: 'reservee', title: t('nova.ecoute.sensitivityReserved'), subtitle: t('nova.ecoute.sensitivityReservedSubtitle') },
    { id: 'normale', title: t('nova.ecoute.sensitivityNormal') },
    { id: 'reactive', title: t('nova.ecoute.sensitivityReactive'), subtitle: t('nova.ecoute.sensitivityReactiveSubtitle') },
  ];
  const conservationItems: DropdownMenuItem[] = CONSERVATIONS.map((jours) => ({
    id: jours === null ? 'sans' : String(jours),
    title: jours === null ? t('nova.ecoute.retentionForever') : t('nova.ecoute.retentionDays', { count: jours }),
  }));

  const ajouterPlage = () => {
    fireAndForget((async () => {
      const saisie = await Modal.prompt(t('nova.ecoute.addHours'), t('nova.ecoute.hoursPrompt'), { placeholder: '08:00-19:30', confirmText: t('common.add') });
      if (typeof saisie !== 'string' || !saisie.trim()) return;
      if (!lirePlageSaisie(saisie, 'tous')) {
        Modal.alert(t('nova.ecoute.hoursInvalid'));
        return;
      }
      const choisir = (jours: NovaTypeDeJours) => {
        const plage = lirePlageSaisie(saisie, jours);
        if (plage) ecrire({ plages: [...reglages.plages, plage] });
      };
      Modal.alert(t('nova.ecoute.groupHours'), undefined, [
        { text: t('nova.ecoute.daysAll'), onPress: () => choisir('tous') },
        { text: t('nova.ecoute.daysWeek'), onPress: () => choisir('semaine') },
        { text: t('nova.ecoute.daysWeekend'), onPress: () => choisir('weekend') },
        { text: t('common.cancel'), style: 'cancel' },
      ]);
    })(), { tag: 'NovaEcouteReglagesVue.plage' });
  };

  const ajouterTexte = (titre: string, message: string, cle: 'wifi_ecoute' | 'lieux_exclus' | 'applis_exclues') => {
    fireAndForget((async () => {
      const saisie = await Modal.prompt(titre, message, { confirmText: t('common.add') });
      const valeur = typeof saisie === 'string' ? saisie.trim() : '';
      if (valeur && !reglages[cle].includes(valeur)) ecrire({ [cle]: [...reglages[cle], valeur] });
    })(), { tag: 'NovaEcouteReglagesVue.ajouter' });
  };

  const retirer = (cle: 'wifi_ecoute' | 'lieux_exclus' | 'applis_exclues', valeur: string) =>
    ecrire({ [cle]: reglages[cle].filter((v) => v !== valeur) });

  return (
    <ItemList>
      {props.entete}
      <EchecLecture echec={echec} />
      <ItemGroup>
        <Item
          title={t('nova.ecoute.title')}
          subtitle={t('nova.ecoute.allowedSubtitle')}
          icon={icone('microphone')}
          rightElement={<Switch value={reglages.ecoute_autorisee} onValueChange={(valeur) => ecrire({ ecoute_autorisee: valeur })} />}
          showChevron={false}
        />
        <DropdownMenu
          open={menu === 'pause'}
          onOpenChange={(ouvert) => setMenu(ouvert ? 'pause' : null)}
          selectedId={null}
          items={pauseItems}
          onSelect={(id) => ecrire({ pause_jusqu_a: id === 'reprendre' ? null : finDePause(id as NovaChoixPause) })}
          itemTrigger={{
            title: t('nova.ecoute.pause'),
            subtitle: enPause && reglages.pause_jusqu_a ? t('nova.ecoute.pausedUntil', { heure: heureCourte(reglages.pause_jusqu_a) }) : undefined,
            icon: icone('pause-circle'),
            showSelectedDetail: false,
          }}
          rowKind="item"
        />
        <DropdownMenu
          open={menu === 'sensibilite'}
          onOpenChange={(ouvert) => setMenu(ouvert ? 'sensibilite' : null)}
          selectedId={sensibilite}
          items={sensibiliteItems}
          onSelect={(id) => ecrire(SENSIBILITES[id as NovaSensibilite])}
          itemTrigger={{
            title: t('nova.ecoute.sensitivity'),
            icon: icone('sliders-horizontal'),
            detailFormatter: (choisi) => choisi?.title ?? t('nova.ecoute.sensitivityCustom'),
            showSelectedSubtitle: false,
          }}
          rowKind="item"
        />
        <DropdownMenu
          open={menu === 'batterie'}
          onOpenChange={(ouvert) => setMenu(ouvert ? 'batterie' : null)}
          selectedId={reglages.modele_batterie}
          items={batterieItems}
          onSelect={(id) => ecrire({ modele_batterie: id as NovaModeleBatterie })}
          itemTrigger={{ title: t('nova.ecoute.groupBattery'), icon: icone('lightning'), showSelectedSubtitle: false }}
          rowKind="item"
        />
        <DropdownMenu
          open={menu === 'conservation'}
          onOpenChange={(ouvert) => setMenu(ouvert ? 'conservation' : null)}
          selectedId={reglages.conservation_jours === null ? 'sans' : String(reglages.conservation_jours)}
          items={conservationItems}
          onSelect={(id) => ecrire({ conservation_jours: id === 'sans' ? null : Number(id) })}
          itemTrigger={{ title: t('nova.ecoute.retention'), subtitle: t('nova.ecoute.retentionFooter'), icon: icone('clock'), showSelectedSubtitle: false }}
          rowKind="item"
        />
      </ItemGroup>

      <ItemGroup title={t('nova.ecoute.groupHours')} footer={t('nova.ecoute.hoursFooter')}>
        {reglages.plages.map((plage, index) => (
          <Item
            key={`${plage.debut}-${plage.fin}-${plage.jours.join('')}-${index}`}
            title={`${plage.debut} – ${plage.fin}`}
            subtitle={nomDesJours(plage)}
            rightElement={<BoutonRetirer nom={`${plage.debut} – ${plage.fin}`} onPress={() => ecrire({ plages: reglages.plages.filter((_, i) => i !== index) })} />}
            showChevron={false}
          />
        ))}
        <Item title={t('nova.ecoute.addHours')} icon={icone('plus')} onPress={ajouterPlage} showChevron={false} />
      </ItemGroup>

      <ItemGroup title={t('nova.ecoute.groupWifi')}>
        <ListeDeValeurs titre={t('nova.ecoute.listenOn')} valeurs={reglages.wifi_ecoute} retirer={(v) => retirer('wifi_ecoute', v)} />
        <Item title={t('nova.ecoute.addNetwork')} subtitle={t('nova.ecoute.listenOn')} icon={icone('wifi-high')} onPress={() => ajouterTexte(t('nova.ecoute.listenOn'), t('nova.ecoute.networkPrompt'), 'wifi_ecoute')} showChevron={false} />
        <ListeDeValeurs titre={t('nova.ecoute.neverOn')} valeurs={reglages.lieux_exclus} retirer={(v) => retirer('lieux_exclus', v)} />
        <Item title={t('nova.ecoute.addNetwork')} subtitle={t('nova.ecoute.neverOn')} icon={icone('wifi-high')} onPress={() => ajouterTexte(t('nova.ecoute.neverOn'), t('nova.ecoute.networkPrompt'), 'lieux_exclus')} showChevron={false} />
      </ItemGroup>

      <ItemGroup title={t('nova.ecoute.groupApps')} footer={t('nova.ecoute.appsFooter')}>
        {reglages.applis_exclues.map((appli) => (
          <Item key={appli} title={appli} rightElement={<BoutonRetirer nom={appli} onPress={() => retirer('applis_exclues', appli)} />} showChevron={false} />
        ))}
        <Item title={t('nova.ecoute.addApp')} icon={icone('plus')} onPress={() => ajouterTexte(t('nova.ecoute.addApp'), t('nova.ecoute.appPrompt'), 'applis_exclues')} showChevron={false} />
      </ItemGroup>
    </ItemList>
  );
}

function ListeDeValeurs(props: Readonly<{ titre: string; valeurs: ReadonlyArray<string>; retirer: (valeur: string) => void }>) {
  return (
    <>
      {props.valeurs.map((valeur) => (
        <Item key={valeur} title={valeur} subtitle={props.titre} rightElement={<BoutonRetirer nom={valeur} onPress={() => props.retirer(valeur)} />} showChevron={false} />
      ))}
    </>
  );
}

function BoutonRetirer(props: Readonly<{ nom: string; onPress: () => void }>) {
  const { theme } = useUnistyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('nova.ecoute.remove', { nom: props.nom })}
      hitSlop={10}
      onPress={props.onPress}
    >
      <Icon name="minus-circle" size={22} color={theme.colors.status.error} />
    </Pressable>
  );
}

function nomDesJours(plage: NovaPlageHoraire): string {
  switch (typeDeJours(plage.jours)) {
    case 'tous':
      return t('nova.ecoute.daysAll');
    case 'semaine':
      return t('nova.ecoute.daysWeek');
    case 'weekend':
      return t('nova.ecoute.daysWeekend');
    default:
      return t('nova.ecoute.daysOther');
  }
}

function heureCourte(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}
