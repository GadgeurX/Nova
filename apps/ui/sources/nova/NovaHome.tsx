import * as React from 'react';
import { View } from 'react-native';

import { isNovaVoiceBuild } from '@/voice/nova/novaVoicePrefs';

import { AskNovaBar } from './AskNovaBar';

/** Nova builds only (`EXPO_PUBLIC_NOVA_VOICE_DEFAULTS=1`): the Ask Nova bar on the phone home. */
export function NovaHomeTop() {
  return isNovaVoiceBuild() ? <AskNovaBar /> : null;
}

/** Nova builds only: the Ask Nova bar above the primary pane of the wide home screen. */
export function NovaHomePrimaryPane(props: Readonly<{ children: React.ReactNode }>) {
  if (!isNovaVoiceBuild()) return <>{props.children}</>;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        <AskNovaBar />
      </View>
      <View style={{ flex: 1 }}>{props.children}</View>
    </View>
  );
}
