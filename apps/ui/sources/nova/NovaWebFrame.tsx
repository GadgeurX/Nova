import * as React from 'react';
import { WebView } from 'react-native-webview';

/** Nova: an HTML page inside the app (native: WebView; web: NovaWebFrame.web.tsx). */
export function NovaWebFrame(props: Readonly<{ url: string; title: string }>) {
  return <WebView source={{ uri: props.url }} style={{ flex: 1 }} accessibilityLabel={props.title} />;
}
