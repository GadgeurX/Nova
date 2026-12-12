import type { NovaCompanionPushToken } from './novaCompanionNative';

type RelayNative = Readonly<{
  keepSingleActivity(): Promise<void>;
  observeActivityPushTokens(): Promise<void>;
  addListener(event: 'onActivityPushToken', listener: (token: NovaCompanionPushToken) => void): { remove(): void };
}>;

type RelayAppState = Readonly<{
  addEventListener(event: 'change', listener: (state: string) => void): { remove(): void };
}>;

/**
 * The PC alone decides what the Live Activity shows (it starts, updates and ends it by push). The
 * app only keeps a single activity and hands the PC its tokens: the push to start token and the
 * update token of the current activity. The native side re-sends the tokens it knows on each
 * observe call, so a token the PC missed while unreachable goes again when the app comes back.
 */
export function startNovaActivityTokenRelay(params: Readonly<{
  native: RelayNative;
  appState: RelayAppState;
  send: (token: NovaCompanionPushToken) => Promise<boolean>;
  onError?: (error: unknown) => void;
}>): () => void {
  const report = params.onError ?? (() => {});
  const tokens = params.native.addListener('onActivityPushToken', (token) => {
    params.send(token).then((ok) => {
      if (!ok) report(new Error(`the PC did not take the ${token.type} token`));
    }, report);
  });
  const refresh = () => {
    params.native.keepSingleActivity()
      .then(() => params.native.observeActivityPushTokens())
      .catch(report);
  };
  refresh();
  const foreground = params.appState.addEventListener('change', (state) => {
    if (state === 'active') refresh();
  });
  return () => {
    foreground.remove();
    tokens.remove();
  };
}
