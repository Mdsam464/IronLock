// Web preview mock — the AdMob banner is Android/iOS only. Returning
// null keeps the tabs layout render pipeline identical on all platforms
// so callers don't need Platform.select guards.
export function BannerAdView() {
  return null;
}
