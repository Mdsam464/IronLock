// Web preview mock — Google Mobile Ads SDK is Android/iOS only, so the
// web bundle needs a stub that resolves like a no-op. The API surface
// mirrors `useInterstitialAd.ts` exactly so callers don't need
// platform-guarded imports.

import { useCallback } from "react";

export interface UseInterstitialAdResult {
  loaded: boolean;
  loading: boolean;
  show: (source: string) => Promise<"shown" | "capped" | "not_ready" | "error">;
  reload: () => void;
}

export function useInterstitialAd(): UseInterstitialAdResult {
  const show = useCallback(async (): Promise<"not_ready"> => "not_ready", []);
  const reload = useCallback(() => {}, []);
  return { loaded: false, loading: false, show, reload };
}
