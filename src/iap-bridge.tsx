// Talks to Google Play Billing. Only loaded in a real Android build.
import { ErrorCode, useIAP } from 'expo-iap';
import { useEffect, useState } from 'react';

export const PRO_SKU = 'pro_unlock';

export type IapState = {
  price: string | null;
  busy: boolean;
  error: string | null;
  buy: () => void;
  restore: () => void;
};

export default function IapBridge(props: { onState: (s: IapState) => void; onOwned: () => void }) {
  const { onState, onOwned } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { connected, products, availablePurchases, fetchProducts, requestPurchase, getAvailablePurchases, finishTransaction } =
    useIAP({
      onPurchaseSuccess: async (purchase) => {
        setBusy(false);
        if (purchase.productId !== PRO_SKU) return;
        try {
          // Confirms delivery to Google. Without it the purchase is refunded after 3 days.
          await finishTransaction({ purchase, isConsumable: false });
          onOwned();
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      },
      onPurchaseError: (e) => {
        setBusy(false);
        if (e.code === ErrorCode.UserCancelled || e.code === ErrorCode.PurchaseInProgress) return;
        setError(e.message);
      },
      onError: (e) => setError(e.message),
    });

  useEffect(() => {
    if (!connected) return;
    void fetchProducts({ skus: [PRO_SKU], type: 'in-app' }).catch(() => undefined);
    // Brings Pro back automatically after a reinstall on the same Google account.
    void getAvailablePurchases().catch(() => undefined);
  }, [connected, fetchProducts, getAvailablePurchases]);

  const owned = availablePurchases.some((p) => p.productId === PRO_SKU);
  useEffect(() => {
    if (owned) onOwned();
  }, [owned, onOwned]);

  const price = products.find((p) => p.id === PRO_SKU)?.displayPrice ?? null;

  useEffect(() => {
    onState({
      price,
      busy,
      error,
      buy: () => {
        if (!connected) {
          setError('Could not reach Google Play. Check your connection and try again.');
          return;
        }
        setBusy(true);
        setError(null);
        void Promise.resolve(
          requestPurchase({ request: { apple: { sku: PRO_SKU }, google: { skus: [PRO_SKU] } }, type: 'in-app' }),
        ).catch((e: unknown) => {
          setBusy(false);
          setError(e instanceof Error ? e.message : String(e));
        });
      },
      restore: () => {
        setError(null);
        void getAvailablePurchases().catch(() => undefined);
      },
    });
  }, [onState, price, busy, error, connected, requestPurchase, getAvailablePurchases]);

  return null;
}
