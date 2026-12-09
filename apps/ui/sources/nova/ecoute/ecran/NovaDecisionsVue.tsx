import * as React from 'react';
import { View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { EmptyState } from '@/components/ui/empty/EmptyState';
import { Icon } from '@/components/ui/icons/Icon';
import { FlashList } from '@/components/ui/lists/flashListCompat/FlashListCompat';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { Modal } from '@/modal';
import { t } from '@/text';

import {
  confirmerNovaDecision,
  corrigerNovaDecision,
  corrigerNovaPassage,
  lireNovaDecisions,
  type NovaDecision,
} from '../novaEcouteApi';
import { EchecLecture } from './NovaPassagesVue';
import { accepteParLePC, dateCourte } from './novaEcouteRetour';
import { useNovaListePaginee } from './useNovaListePaginee';

type Acces = Readonly<{ artefactsUrl: string; jeton: string }>;
type Actions = Readonly<{
  confirmer: (d: NovaDecision) => Promise<void>;
  corriger: (d: NovaDecision) => Promise<void>;
  supprimer: (d: NovaDecision) => Promise<void>;
}>;

/** Decisions and commitments drawn from captured conversations, to confirm, correct or delete. */
export function NovaDecisionsVue(props: Acces & Readonly<{ entete: React.ReactElement }>) {
  const { artefactsUrl, jeton } = props;
  const lire = React.useCallback(async (avant: string | null) => {
    const page = await lireNovaDecisions({ artefactsUrl, jeton, avant });
    return page.kind === 'ok' ? { kind: 'ok' as const, elements: page.decisions, suite: page.suite } : page;
  }, [artefactsUrl, jeton]);
  const liste = useNovaListePaginee(lire);
  const { modifier } = liste;

  const actions = React.useMemo<Actions>(() => {
    const remplacer = (nouvelle: NovaDecision) =>
      modifier((decisions) => decisions.map((d) => (d.id === nouvelle.id ? nouvelle : d)));
    return {
      confirmer: async (decision) => {
        const reponse = await confirmerNovaDecision({ artefactsUrl, jeton, id: decision.id });
        if (accepteParLePC(reponse) && reponse.kind === 'ok') remplacer(reponse.decision);
      },
      corriger: async (decision) => {
        const saisi = await Modal.prompt(t('nova.ecoute.correct'), undefined, { defaultValue: decision.enonce, confirmText: t('common.save') });
        const enonce = typeof saisi === 'string' ? saisi.trim() : '';
        if (!enonce || enonce === decision.enonce) return;
        const reponse = await corrigerNovaDecision({ artefactsUrl, jeton, id: decision.id, enonce });
        if (accepteParLePC(reponse) && reponse.kind === 'ok') remplacer(reponse.decision);
      },
      supprimer: async (decision) => {
        const ok = await Modal.confirm(t('nova.ecoute.deleteDecisionTitle'), decision.enonce, { confirmText: t('common.delete'), destructive: true });
        if (!ok) return;
        const reponse = await corrigerNovaPassage({ artefactsUrl, jeton, correction: { type: 'supprimer_fait', faitId: decision.id } });
        if (accepteParLePC(reponse)) modifier((decisions) => decisions.filter((d) => d.id !== decision.id));
      },
    };
  }, [artefactsUrl, jeton, modifier]);

  const renderItem = React.useCallback(({ item }: { item: NovaDecision }) => <LigneDecision decision={item} actions={actions} />, [actions]);

  return (
    <FlashList
      data={liste.elements as NovaDecision[]}
      keyExtractor={cleDeDecision}
      renderItem={renderItem}
      ListHeaderComponent={(
        <View>
          {props.entete}
          <EchecLecture echec={liste.echec} />
        </View>
      )}
      ListEmptyComponent={liste.premierChargement || liste.echec ? null : (
        <EmptyState icon={<Icon name="list-checks" size={28} />} title={t('nova.ecoute.emptyDecisions')} />
      )}
      ListFooterComponent={liste.plusAncien ? (
        <View style={styles.pied}>
          <RoundButton size="small" display="inverted" title={t('nova.ecoute.loadMore')} loading={liste.chargementPlus} onPress={liste.chargerPlus} />
        </View>
      ) : null}
    />
  );
}

function cleDeDecision(decision: NovaDecision): string {
  return decision.id;
}

/** How sure Nova is, in words: an uncertain one reads in the conditional. */
function etatDe(d: NovaDecision): string | null {
  switch (d.statut) {
    case 'incertaine':
      return d.type === 'engagement' ? t('nova.ecoute.uncertainCommitment') : t('nova.ecoute.uncertainDecision');
    case 'en_attente_condition':
      return d.condition ? t('nova.ecoute.waitingFor', { condition: d.condition.texte }) : t('nova.ecoute.statusWaiting');
    case 'faite':
      return t('nova.ecoute.statusDone');
    case 'annulee':
      return t('nova.ecoute.statusCancelled');
    case 'remplacee':
      return t('nova.ecoute.statusReplaced');
    default:
      return d.confirme ? t('nova.ecoute.confirmed') : null;
  }
}

const LigneDecision = React.memo(function LigneDecision(props: Readonly<{ decision: NovaDecision; actions: Actions }>) {
  const { decision: d, actions } = props;
  const { theme } = useUnistyles();
  const incertaine = d.statut === 'incertaine';
  const meta = [
    dateCourte(d.le),
    d.type === 'engagement' ? t('nova.ecoute.typeCommitment') : t('nova.ecoute.typeDecision'),
    d.qui,
    d.ditPar ? t('nova.ecoute.saidBy', { nom: d.ditPar }) : null,
    d.echeance ? t('nova.ecoute.dueOn', { date: dateCourte(d.echeance) }) : null,
    d.certitude !== null ? t('nova.ecoute.certainty', { pourcent: Math.round(d.certitude * 100) }) : null,
  ].filter(Boolean).join(' · ');
  const etat = etatDe(d);
  // A condition is met by a later word or message, never by Confirm.
  const confirmable = !d.confirme && d.statut !== 'en_attente_condition';

  return (
    <View style={styles.ligne}>
      <Text style={styles.meta} numberOfLines={2}>{meta}</Text>
      {etat ? (
        <Text style={[styles.etat, incertaine ? styles.etatIncertain : null]}>{etat}</Text>
      ) : null}
      <Text style={[styles.enonce, incertaine ? styles.enonceIncertain : null]} selectable>{d.enonce}</Text>
      {d.enonceOrigine ? (
        <Text style={styles.secondaire}>{t('nova.ecoute.originally', { texte: d.enonceOrigine })}</Text>
      ) : null}
      {d.citation ? (
        <View style={styles.citation}>
          <Icon name="quotes" size={14} color={theme.colors.text.secondary} />
          <Text style={styles.secondaire} selectable>{d.citation}</Text>
        </View>
      ) : null}
      <View style={styles.boutons}>
        {confirmable ? (
          <RoundButton size="small" title={t('nova.ecoute.confirm')} action={() => actions.confirmer(d)} />
        ) : null}
        <RoundButton size="small" display="inverted" title={t('nova.ecoute.correct')} action={() => actions.corriger(d)} />
        <RoundButton size="small" display="inverted" title={t('common.delete')} action={() => actions.supprimer(d)} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create((theme) => ({
  ligne: {
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 12,
    gap: 6,
    borderRadius: 12,
    backgroundColor: theme.colors.surface.elevated,
  },
  meta: {
    ...Typography.default(),
    fontSize: 12,
    color: theme.colors.text.secondary,
  },
  etat: {
    ...Typography.default('semiBold'),
    fontSize: 12,
    color: theme.colors.text.secondary,
  },
  etatIncertain: {
    color: theme.colors.state.warning.foreground,
  },
  enonce: {
    ...Typography.default('semiBold'),
    fontSize: 15,
    color: theme.colors.text.primary,
  },
  enonceIncertain: {
    ...Typography.default('italic'),
  },
  secondaire: {
    ...Typography.default(),
    flex: 1,
    fontSize: 13,
    color: theme.colors.text.secondary,
  },
  citation: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  boutons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  pied: {
    alignItems: 'center',
    paddingVertical: 16,
  },
}));
