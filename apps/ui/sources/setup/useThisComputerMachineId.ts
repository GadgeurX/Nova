import * as React from 'react';

import { isTauriDesktop } from '@/utils/platform/tauri';

import { desktopSetupCoordinator, resolveThisComputerServiceForActiveRelay } from './desktopSetupCoordinator';

/**
 * The machine id of the daemon on this computer that answers for the app's relay, from the one
 * ambient desktop inspection. `null` off the desktop app and until that inspection has answered.
 */
export function useThisComputerMachineId(): string | null {
    const desktop = React.useMemo(() => isTauriDesktop(), []);
    const inspection = React.useSyncExternalStore(
        desktopSetupCoordinator.subscribe,
        desktopSetupCoordinator.readInspectionSnapshot,
        desktopSetupCoordinator.readInspectionSnapshot,
    );
    return desktop ? resolveThisComputerServiceForActiveRelay(inspection)?.facts.auth.machineId ?? null : null;
}
