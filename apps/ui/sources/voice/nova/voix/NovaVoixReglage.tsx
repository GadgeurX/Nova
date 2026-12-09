import * as React from 'react';
import { AppState } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';

import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { VoiceLocalTtsSchema } from '@/sync/domains/settings/voiceLocalTtsSettings';
import { t } from '@/text';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { speakWithLocalTtsProvider } from '@/voice/backends/tts/runtime';

import { setNovaVoicePrefs, useNovaVoicePrefs } from '../novaVoicePrefs';
import { choisirVoixNova, NOVA_VOIX_AUTO, NOVA_VOIX_KOKORO, type NovaQualiteVoix, type NovaVoixSysteme } from './novaVoixNova';
import { listerVoixNova, voixSystemeDisponible } from './novaVoixPlateforme';

const AUCUNE_VOIX: ReadonlyArray<NovaVoixSysteme> = Object.freeze([]);

function nomQualite(qualite: NovaQualiteVoix): string {
  switch (qualite) {
    case 'premium':
      return t('nova.voice.voixPremium');
    case 'enhanced':
      return t('nova.voice.voixEnhanced');
    default:
      return t('nova.voice.voixDefault');
  }
}

/** « Voix de Nova »: Kokoro (PC) or an installed Apple voice, with a sample to hear it. */
export function NovaVoixReglage(props: Readonly<{ tts: unknown }>) {
  if (!voixSystemeDisponible()) return null;
  return <Reglage tts={props.tts} />;
}

function Reglage(props: Readonly<{ tts: unknown }>) {
  const { theme } = useUnistyles();
  const preference = useNovaVoicePrefs().voixNova;
  const [voix, setVoix] = React.useState<ReadonlyArray<NovaVoixSysteme>>(AUCUNE_VOIX);
  const [ouvert, setOuvert] = React.useState(false);
  const [arreterEssai, setArreterEssai] = React.useState<(() => void) | null>(null);

  React.useEffect(() => {
    let actif = true;
    // Re-read on opening and on return to the app: a voice may just have been downloaded.
    const relire = () => fireAndForget(listerVoixNova({ relire: true }).then((liste) => {
      if (actif) setVoix(liste);
    }), { tag: 'NovaVoixReglage.lister' });
    relire();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') relire();
    });
    return () => {
      actif = false;
      abonnement.remove();
    };
  }, []);

  const enService = choisirVoixNova(preference, voix);
  const nomEnService = voix.find((v) => v.id === enService)?.nom ?? t('nova.voice.voixKokoro');
  const items: DropdownMenuItem[] = [
    { id: NOVA_VOIX_AUTO, title: t('nova.voice.voixAuto'), subtitle: t('nova.voice.voixAutoSubtitle') },
    { id: NOVA_VOIX_KOKORO, title: t('nova.voice.voixKokoro') },
    ...voix.map((v) => ({ id: v.id, title: v.nom, subtitle: nomQualite(v.qualite) })),
  ];

  const essayer = () => {
    if (arreterEssai) {
      arreterEssai();
      return;
    }
    fireAndForget((async () => {
      try {
        await speakWithLocalTtsProvider({
          text: t('nova.voice.voixEssaiTexte'),
          settings: null,
          tts: VoiceLocalTtsSchema.parse(props.tts ?? {}),
          networkTimeoutMs: 15_000,
          registerPlaybackStopper: (stopper) => {
            setArreterEssai(() => stopper);
            return () => setArreterEssai(null);
          },
          onSpeaking: () => {},
        });
      } finally {
        setArreterEssai(null);
      }
    })(), { tag: 'NovaVoixReglage.essai' });
  };

  return (
    <ItemGroup title={t('nova.voice.voixTitle')} footer={t('nova.voice.voixFooter')}>
      <DropdownMenu
        open={ouvert}
        onOpenChange={setOuvert}
        selectedId={preference}
        items={items}
        onSelect={(id) => setNovaVoicePrefs({ voixNova: id })}
        itemTrigger={{
          title: t('nova.voice.voixTitle'),
          subtitle: preference === NOVA_VOIX_AUTO ? t('nova.voice.voixAutoDetail', { nom: nomEnService }) : undefined,
          icon: <Icon name="speaker-high" size={24} color={theme.colors.accent.blue} />,
          detailFormatter: (choisi) => choisi?.title ?? nomEnService,
          showSelectedSubtitle: false,
        }}
        rowKind="item"
      />
      <Item
        title={arreterEssai ? t('nova.voice.voixEssaiStop') : t('nova.voice.voixEssai')}
        icon={<Icon name={arreterEssai ? 'pause-circle' : 'play'} size={24} color={theme.colors.accent.blue} />}
        onPress={essayer}
        showChevron={false}
      />
    </ItemGroup>
  );
}
