// Web / Expo Go stub for the rewarded-ad hook. Never fires a real ad;
// callers can gate any UI on `loaded === false` so nothing is shown.

export interface RewardedShowClaim {
  nonce: string;
  deviceId: string;
}

export interface UseRewardedAdResult {
  loaded: boolean;
  loading: boolean;
  show: (claim: RewardedShowClaim) => Promise<boolean>;
  reload: () => void;
}

export function useRewardedAd(): UseRewardedAdResult {
  return {
    loaded: false,
    loading: false,
    show: async () => false,
    reload: () => {},
  };
}
