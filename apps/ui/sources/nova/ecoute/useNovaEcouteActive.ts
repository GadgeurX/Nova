import * as React from 'react';

import { invokeTauri, isTauriDesktop, listenTauriEvent } from '@/utils/platform/tauri';
import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

type EtatEcoute = Readonly<{ ecoute?: boolean }> | null;

/** Nova (Mac) : l'écoute ambiante tourne-t-elle ? Suit l'événement `nova-ecoute-etat` de l'app. */
export function useNovaEcouteActive(): boolean {
  const [active, setActive] = React.useState(false);
  React.useEffect(() => {
    if (!isNovaVoiceBuild() || !isTauriDesktop()) return;
    let fini = false;
    let arreter: (() => void) | null = null;
    void invokeTauri<EtatEcoute>('nova_ecoute_etat')
      .then((etat) => { if (!fini) setActive(etat?.ecoute === true); })
      .catch(() => undefined);
    void listenTauriEvent<EtatEcoute>('nova-ecoute-etat', (etat) => setActive(etat?.ecoute === true)).then((fin) => {
      if (fini) fin();
      else arreter = fin;
    });
    return () => {
      fini = true;
      arreter?.();
    };
  }, []);
  return active;
}
