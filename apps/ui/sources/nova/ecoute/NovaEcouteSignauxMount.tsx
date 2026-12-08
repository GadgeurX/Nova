import * as React from 'react';

import { demarrerSignauxEcoute } from './novaEcouteSignaux';

/** Nova (Mac) : branche les signaux de la voix vers l'écoute ambiante ; rien ailleurs. */
export function NovaEcouteSignauxMount(): null {
  React.useEffect(() => demarrerSignauxEcoute(), []);
  return null;
}
