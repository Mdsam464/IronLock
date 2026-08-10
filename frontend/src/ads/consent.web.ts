// Web stub — never call the native SDK, never show consent forms.
export function ensureAdConsent(): Promise<boolean> {
  return Promise.resolve(false);
}

export async function showPrivacyOptionsForm(): Promise<void> {
  /* noop on web */
}

export async function shouldShowPrivacyOptions(): Promise<boolean> {
  return false;
}
