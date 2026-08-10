// Web stub — never initialize ads on web/Expo Go.
export function initializeAds(): Promise<boolean> {
  return Promise.resolve(false);
}

export function resetAdsBootstrap(): void {
  /* noop */
}
