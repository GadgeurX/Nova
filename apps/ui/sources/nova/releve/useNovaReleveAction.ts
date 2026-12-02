import * as React from 'react';
import { usePathname } from 'expo-router';

import { useNavigateToSession } from '@/hooks/session/useNavigateToSession';
import { fireAndForget } from '@/utils/system/fireAndForget';

import { useNovaReleveStore, type NovaReleveSource } from './novaReleve';
import { startNovaReleveFlow } from './startNovaReleveFlow';

function showsSession(pathname: string | null | undefined, sessionId: string): boolean {
  const escaped = sessionId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`/session/${escaped}(?:[/?#]|$)`).test(String(pathname ?? ''));
}

/** "Résumer et repartir" for the Nova conversation `sessionId`: the running flag (whole app) and the start. */
export function useNovaReleveAction(sessionId: string | null): Readonly<{
  running: boolean;
  start: (source: NovaReleveSource) => void;
}> {
  const navigateToSession = useNavigateToSession();
  const pathname = usePathname();
  const pathnameRef = React.useRef(pathname);
  pathnameRef.current = pathname;
  const running = useNovaReleveStore((state) => state.sessionId !== null);

  const start = React.useCallback((source: NovaReleveSource) => {
    if (!sessionId) return;
    fireAndForget(startNovaReleveFlow({
      sessionId,
      source,
      onSwitched: (result) => {
        // The screen still shows the old conversation: it moves to the new one.
        if (!showsSession(pathnameRef.current, result.ancienneSession)) return;
        fireAndForget(navigateToSession(result.nouvelleSession), { tag: 'NovaReleve.navigate' });
      },
    }), { tag: 'NovaReleve.start' });
  }, [navigateToSession, sessionId]);

  return { running, start };
}

/** Whether the old conversation `sessionId` is being handed over right now (its input stays blocked). */
export function useIsNovaReleveRunningFor(sessionId: string): boolean {
  return useNovaReleveStore((state) => state.sessionId !== null && state.sessionId === sessionId);
}
