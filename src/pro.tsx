import { requireOptionalNativeModule } from 'expo';
import { createContext, useCallback, useContext, useState, type ComponentType, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { installedFromPlay } from 'unseen-engine';

import type { IapState } from './iap-bridge';
import { getSettings, updateSettings } from './settings';

/** True only in a real Android build that contains the billing code. */
export const hasBilling = Platform.OS === 'android' && requireOptionalNativeModule('ExpoIap') !== null;

/** Buying only works in the copy the Play Store installed. Other copies get a test switch. */
export const canBuy = hasBilling && installedFromPlay();

type Bridge = ComponentType<{ onState: (s: IapState) => void; onOwned: () => void }>;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const IapBridge: Bridge | null = hasBilling ? (require('./iap-bridge').default as Bridge) : null;

const idle: IapState = { price: null, busy: false, error: null, buy: () => {}, restore: () => {} };
const Ctx = createContext<IapState>(idle);

export function ProProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<IapState>(idle);
  const onOwned = useCallback(() => {
    if (!getSettings().pro) updateSettings({ pro: true });
  }, []);
  return (
    <Ctx.Provider value={state}>
      {IapBridge ? <IapBridge onState={setState} onOwned={onOwned} /> : null}
      {children}
    </Ctx.Provider>
  );
}

export function usePurchase(): IapState {
  return useContext(Ctx);
}
