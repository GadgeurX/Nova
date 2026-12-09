import * as React from 'react';
import { Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { RoundButton } from '@/components/ui/buttons/RoundButton';
import { EmptyState } from '@/components/ui/empty/EmptyState';
import { Icon } from '@/components/ui/icons/Icon';
import { FlashList } from '@/components/ui/lists/flashListCompat/FlashListCompat';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { Modal } from '@/modal';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { corrigerNovaPassage, lireNovaPassages, type NovaCorrection, type NovaFait, type NovaPassage } from '../novaEcouteApi';
import { appliquerCorrection } from './novaEcouteEcranLogique';
import { accepteParLePC, dateCourte } from './novaEcouteRetour';
import { useNovaListePaginee } from './useNovaListePaginee';

type Acces = Readonly<{ artefactsUrl: string; jeton: string }>;

/** What was heard, newest first, each passage with its speaker and the facts drawn from it. */
export function NovaPassagesVue(props: Acces & Readonly<{ entete: React.ReactElement }>) {
  const { artefactsUrl, jeton } = props;
  const lire = React.useCallback(async (avant: string | null) => {
    const page = await lireNovaPassages({ artefactsUrl, jeton, avant });
    return page.kind === 'ok' ? { kind: 'ok' as const, elements: page.passages, suite: page.suite } : page;
  }, [artefactsUrl, jeton]);
  const liste = useNovaListePaginee(lire);
  const { modifier } = liste;

  const corriger = React.useCallback(async (correction: NovaCorrection) => {
    const reponse = await corrigerNovaPassage({ artefactsUrl, jeton, correction });
    if (accepteParLePC(reponse)) modifier((passages) => appliquerCorrection(passages, correction));
  }, [artefactsUrl, jeton, modifier]);

  const renderItem = React.useCallback(({ item }: { item: NovaPassage }) => <LignePassage passage={item} corriger={corriger} />, [corriger]);

  return (
    <FlashList
      data={liste.elements as NovaPassage[]}
      keyExtractor={cleDePassage}
      renderItem={renderItem}
      ListHeaderComponent={(
        <View>
          {props.entete}
          <EchecLecture echec={liste.echec} />
        </View>
      )}
      ListEmptyComponent={liste.premierChargement || liste.echec ? null : (
        <EmptyState icon={<Icon name="microphone" size={28} />} title={t('nova.ecoute.emptyPassages')} />
      )}
      ListFooterComponent={liste.plusAncien ? (
        <View style={styles.pied}>
          <RoundButton size="small" display="inverted" title={t('nova.ecoute.loadMore')} loading={liste.chargementPlus} onPress={liste.chargerPlus} />
        </View>
      ) : null}
    />
  );
}

function cleDePassage(passage: NovaPassage): string {
  return passage.id;
}

export function EchecLecture(props: Readonly<{ echec: 'jeton_refuse' | 'injoignable' | null }>) {
  if (!props.echec) return null;
  return (
    <Text style={styles.avertissement} accessibilityRole="alert">
      {props.echec === 'jeton_refuse' ? t('nova.questions.tokenRefused') : t('nova.ecoute.unreachable')}
    </Text>
  );
}

const LignePassage = React.memo(function LignePassage(props: Readonly<{ passage: NovaPassage; corriger: (c: NovaCorrection) => Promise<void> }>) {
  const { passage, corriger } = props;
  const { theme } = useUnistyles();
  const locuteur = passage.locuteur.estRomain
    ? t('nova.ecoute.speakerMe')
    : passage.locuteur.nom ?? t('nova.ecoute.speakerUnknown');

  const ouvrirActions = () => {
    Modal.alert(passage.texte, undefined, [
      { text: t('nova.ecoute.actionEditText'), onPress: () => fireAndForget(corrigerTexte(passage, corriger), { tag: 'NovaPassagesVue.texte' }) },
      passage.locuteur.estRomain
        ? { text: t('nova.ecoute.actionNotMe'), onPress: () => fireAndForget(corriger({ type: 'locuteur', passageId: passage.id, cEtaitMoi: false }), { tag: 'NovaPassagesVue.pasMoi' }) }
        : { text: t('nova.ecoute.actionItWasMe'), onPress: () => fireAndForget(corriger({ type: 'locuteur', passageId: passage.id, cEtaitMoi: true }), { tag: 'NovaPassagesVue.moi' }) },
      ...(passage.pourNova ? [] : [{ text: t('nova.ecoute.actionForNova'), onPress: () => fireAndForget(corriger({ type: 'pour_nova', passageId: passage.id }), { tag: 'NovaPassagesVue.pourNova' }) }]),
      { text: t('nova.ecoute.actionDeletePassage'), style: 'destructive' as const, onPress: () => fireAndForget(supprimerPassage(passage, corriger), { tag: 'NovaPassagesVue.supprimer' }) },
      { text: t('common.cancel'), style: 'cancel' as const },
    ]);
  };

  return (
    <View style={styles.ligne}>
      <View style={styles.entete}>
        <Text style={styles.meta} numberOfLines={1}>
          {[dateCourte(passage.debut), locuteur, passage.pourNova ? t('nova.ecoute.forNova') : null, passage.corrige ? t('nova.ecoute.edited') : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <Pressable
          onPress={ouvrirActions}
          accessibilityRole="button"
          accessibilityLabel={t('nova.ecoute.moreActions')}
          hitSlop={12}
          style={({ pressed }) => [styles.actions, pressed ? styles.presse : null]}
        >
          <Icon name="dots-three" size={20} color={theme.colors.text.secondary} />
        </Pressable>
      </View>
      <Text style={styles.texte} selectable>{passage.texte}</Text>
      {passage.faits.map((fait) => <LigneFait key={fait.id} fait={fait} corriger={corriger} />)}
    </View>
  );
});

function LigneFait(props: Readonly<{ fait: NovaFait; corriger: (c: NovaCorrection) => Promise<void> }>) {
  const { theme } = useUnistyles();
  const supprimer = () => {
    fireAndForget((async () => {
      const ok = await Modal.confirm(t('nova.ecoute.deleteFactTitle'), props.fait.enonce, { confirmText: t('common.delete'), destructive: true });
      if (ok) await props.corriger({ type: 'supprimer_fait', faitId: props.fait.id });
    })(), { tag: 'NovaPassagesVue.supprimerFait' });
  };
  return (
    <View style={styles.fait}>
      <Icon name="lightbulb" size={14} color={theme.colors.text.secondary} />
      <Text style={styles.faitTexte}>{props.fait.enonce}</Text>
      <Pressable
        onPress={supprimer}
        accessibilityRole="button"
        accessibilityLabel={t('nova.ecoute.deleteFact')}
        hitSlop={12}
        style={({ pressed }) => [styles.actions, pressed ? styles.presse : null]}
      >
        <Icon name="x" size={16} color={theme.colors.text.secondary} />
      </Pressable>
    </View>
  );
}

async function corrigerTexte(passage: NovaPassage, corriger: (c: NovaCorrection) => Promise<void>): Promise<void> {
  const saisi = await Modal.prompt(t('nova.ecoute.actionEditText'), undefined, { defaultValue: passage.texte, confirmText: t('common.save') });
  const texte = typeof saisi === 'string' ? saisi.trim() : '';
  if (texte && texte !== passage.texte) await corriger({ type: 'texte', passageId: passage.id, texte });
}

async function supprimerPassage(passage: NovaPassage, corriger: (c: NovaCorrection) => Promise<void>): Promise<void> {
  const ok = await Modal.confirm(t('nova.ecoute.deletePassageTitle'), t('nova.ecoute.deletePassageBody'), { confirmText: t('common.delete'), destructive: true });
  if (ok) await corriger({ type: 'supprimer_passage', passageId: passage.id });
}

const styles = StyleSheet.create((theme) => ({
  ligne: {
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 12,
    gap: 6,
    borderRadius: 12,
    backgroundColor: theme.colors.surface.elevated,
  },
  entete: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  meta: {
    ...Typography.default(),
    flex: 1,
    fontSize: 12,
    color: theme.colors.text.secondary,
  },
  actions: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  presse: {
    opacity: 0.6,
  },
  texte: {
    ...Typography.default(),
    fontSize: 15,
    color: theme.colors.text.primary,
  },
  fait: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  faitTexte: {
    ...Typography.default(),
    flex: 1,
    fontSize: 13,
    color: theme.colors.text.secondary,
  },
  pied: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  avertissement: {
    ...Typography.default(),
    marginHorizontal: 16,
    marginBottom: 10,
    fontSize: 13,
    color: theme.colors.status.error,
  },
}));
