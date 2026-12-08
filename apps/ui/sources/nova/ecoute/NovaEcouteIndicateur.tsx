import * as React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { useNovaEcouteActive } from './useNovaEcouteActive';

/**
 * Nova (Mac) : point rouge en haut à droite du pet tant que l'écoute ambiante tourne. Posé sur la
 * même boîte que le pet, sans capter la souris.
 */
export function NovaEcouteIndicateur(props: Readonly<{ style: StyleProp<ViewStyle> }>): React.ReactElement | null {
  const active = useNovaEcouteActive();
  if (!active) return null;
  return (
    <View pointerEvents="none" style={[props.style, styles.boite]} testID="nova-ecoute-indicateur">
      <View style={styles.point} accessibilityLabel="Écoute ambiante active" />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  boite: {
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
  },
  point: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 2,
    marginRight: 2,
    backgroundColor: theme.colors.status.error,
    borderWidth: 1.5,
    borderColor: theme.colors.surface.base,
  },
}));
