import * as React from 'react';
import { AppState, Pressable, View } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';

import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { readNovaConversationSessionId } from '@/nova/releve/novaConversationSession';
import { useNovaAppPrefs } from '@/nova/novaAppPrefs';
import { storage } from '@/sync/domains/state/storage';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { sendNovaAmbientTurn } from '@/voice/nova/novaSessionDictation';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

import { useNovaCerveauJeton } from './novaCerveauJeton';
import { fetchNovaQuestionsEnAttente, repondreNovaQuestion, type NovaQuestionEnAttente } from './novaQuestionsApi';

/**
 * Nova (Mac and iPhone): the questions the ambient listening was unsure about and that Romain did
 * not confirm aloud. « Répondre » sends the question to the Nova conversation (answer read aloud)
 * and records yes; « Ignorer » records no. Refreshed when shown and when the app comes back.
 */
export function NovaQuestionsEnAttente() {
  const jeton = useNovaCerveauJeton();
  if (!isNovaVoiceBuild() || !jeton) return null;
  return <Liste jeton={jeton} />;
}

function Liste(props: Readonly<{ jeton: string }>) {
  const { theme } = useUnistyles();
  const { artefactsUrl } = useNovaAppPrefs();
  const [questions, setQuestions] = React.useState<ReadonlyArray<NovaQuestionEnAttente>>([]);
  const [jetonRefuse, setJetonRefuse] = React.useState(false);

  const recharger = React.useCallback(() => {
    fireAndForget(fetchNovaQuestionsEnAttente({ artefactsUrl, jeton: props.jeton }).then((resultat) => {
      setJetonRefuse(resultat.kind === 'jeton_refuse');
      // Unreachable PC: the list on screen stays as it was.
      if (resultat.kind === 'ok') setQuestions(resultat.questions);
    }), { tag: 'NovaQuestionsEnAttente.recharger' });
  }, [artefactsUrl, props.jeton]);

  React.useEffect(() => {
    recharger();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') recharger();
    });
    return () => abonnement.remove();
  }, [recharger]);

  const repondre = (question: NovaQuestionEnAttente, oui: boolean) => {
    setQuestions((liste) => liste.filter((q) => q.id !== question.id));
    fireAndForget((async () => {
      if (oui) {
        const sessionId = readNovaConversationSessionId(storage.getState().settings?.voice);
        if (sessionId) await sendNovaAmbientTurn(sessionId, question.texte);
      }
      await repondreNovaQuestion({ artefactsUrl, jeton: props.jeton, id: question.id, oui });
    })(), { tag: 'NovaQuestionsEnAttente.repondre' });
  };

  if (!jetonRefuse && questions.length === 0) return null;
  return (
    <View testID="nova-questions-en-attente" style={{ marginTop: 10, gap: 8 }}>
      <Text style={{ ...Typography.default('semiBold'), fontSize: 13, color: theme.colors.text.secondary }}>
        {t('nova.questions.title')}
      </Text>
      {jetonRefuse ? (
        <Text style={{ ...Typography.default(), fontSize: 13, color: theme.colors.text.secondary }}>
          {t('nova.questions.tokenRefused')}
        </Text>
      ) : null}
      {questions.map((question) => (
        <View
          key={question.id}
          style={{ borderRadius: 10, padding: 10, gap: 8, backgroundColor: theme.colors.surface.inset }}
        >
          <Text numberOfLines={4} style={{ ...Typography.default(), fontSize: 14, color: theme.colors.text.primary }}>
            {question.texte}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
            <Bouton label={t('nova.questions.ignore')} onPress={() => repondre(question, false)} />
            <Bouton label={t('nova.questions.answer')} principal onPress={() => repondre(question, true)} />
          </View>
        </View>
      ))}
    </View>
  );
}

function Bouton(props: Readonly<{ label: string; principal?: boolean; onPress: () => void }>) {
  const { theme } = useUnistyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: props.principal ? 0 : 1,
        borderColor: theme.colors.border.default,
        backgroundColor: props.principal ? theme.colors.accent.blue : 'transparent',
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <Text style={{ ...Typography.default('semiBold'), fontSize: 13, color: props.principal ? '#ffffff' : theme.colors.text.primary }}>
        {props.label}
      </Text>
    </Pressable>
  );
}
