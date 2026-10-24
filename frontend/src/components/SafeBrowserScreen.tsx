import React, { useState, useRef, useCallback, useMemo } from "react";
import { useFocusEffect } from "expo-router";
import { api } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ActivityIndicator,
  Platform,
  Keyboard,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { WebView, WebViewNavigation } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";

import { colors, typography, space, radii } from "@/src/lib/theme";
import {
  checkUrl,
  inputToUrl,
  forceSafeSearch,
  categoryLabel,
  extractHostname,
  SAFE_BROWSER_HOME,
  type FilterDecision,
} from "@/src/lib/url-filter";
import ImpulseBreak from "@/src/components/ImpulseBreak";
import { BROKERS, loadSmartConfig, buildRuleReminders } from "@/src/lib/smart-trading";

const BROKER_DOMAIN_SET = new Set(BROKERS.flatMap((b) => b.domains));
function isTradingBlock(d: FilterDecision): boolean {
  if (d.category === "trading") return true;
  return !!d.matchedDomain && BROKER_DOMAIN_SET.has(d.matchedDomain);
}

interface ImpulseCfg {
  seconds: number;
  breathing: boolean;
  prompts: boolean;
  rules: string[];
}

// NOTE: We previously injected JS to neutralize window.open popups, but this
// caused intermittent Fabric crashes on certain Android WebViews. The
// `onShouldStartLoadWithRequest` interceptor already catches every URL change
// reliably, so the JS injection is redundant.

interface BlockedState {
  url: string;
  decision: FilterDecision;
}

export interface SafeBrowserScreenProps {
  /**
   * When provided, a "Close" pill appears at the left of the URL bar.
   * Used when the browser is opened modally (e.g. from the lock-active screen)
   * and the user needs a way back to the originating context.
   */
  onClose?: () => void;
  /** Optional label shown next to the close icon. */
  closeLabel?: string;
}

export default function SafeBrowserScreen({
  onClose,
  closeLabel,
}: SafeBrowserScreenProps) {
  const webviewRef = useRef<WebView>(null);
  const inputRef = useRef<TextInput>(null);

  const [currentUrl, setCurrentUrl] = useState<string>(SAFE_BROWSER_HOME);
  const [urlBarText, setUrlBarText] = useState<string>("");
  const [pageTitle, setPageTitle] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [canGoForward, setCanGoForward] = useState<boolean>(false);
  const [blocked, setBlocked] = useState<BlockedState | null>(null);
  const [editing, setEditing] = useState<boolean>(false);
  const [sessionDomains, setSessionDomains] = useState<string[]>([]);
  const [rulesReady, setRulesReady] = useState(false);
  const [rulesError, setRulesError] = useState(false);
  const [impulseCfg, setImpulseCfg] = useState<ImpulseCfg | null>(null);
  const [impulseAckUrl, setImpulseAckUrl] = useState<string | null>(null);
  const retryRules = useRef<() => Promise<void>>(async () => {});
  useFocusEffect(useCallback(() => {
    let alive = true;
    setRulesReady(false);
    const refreshRules = async () => {
      try {
        const id = await getOrCreateDeviceId();
        const status = await api.lockStatus(id);
        if (!alive) return;
        setSessionDomains(status.active ? status.custom_block_domains ?? [] : []);
        setRulesReady(true);
        setRulesError(false);
      } catch { if (alive) setRulesError(true); /* Retain restrictions until verified. */ }
    };
    const loadImpulse = async () => {
      try {
        const sc = await loadSmartConfig();
        if (!alive) return;
        setImpulseCfg({ seconds: sc.impulseSeconds, breathing: sc.impulseBreathing, prompts: sc.impulsePrompts, rules: buildRuleReminders(sc) });
      } catch { /* non-fatal — fall back to a plain blocked page */ }
    };
    retryRules.current = refreshRules;
    void refreshRules();
    void loadImpulse();
    const timer = setInterval(refreshRules, 15000);
    return () => { alive = false; clearInterval(timer); retryRules.current = async () => {}; };
  }, []));

  const displayHost = useMemo(() => {
    if (!currentUrl) return "";
    return extractHostname(currentUrl);
  }, [currentUrl]);
  const currentDecision = checkUrl(currentUrl, sessionDomains);
  const visibleBlocked = blocked ?? (currentDecision.allowed ? null : { url: currentUrl, decision: currentDecision });

  // ---------- URL bar submit ----------
  const handleSubmit = useCallback(() => {
    if (!rulesReady) return;
    const text = urlBarText.trim();
    if (!text) return;
    let target = inputToUrl(text);
    if (!target) return;
    target = forceSafeSearch(target);

    const decision = checkUrl(target, sessionDomains);
    Keyboard.dismiss();
    setEditing(false);

    if (!decision.allowed) {
      setBlocked({ url: target, decision });
      setCurrentUrl(target);
      return;
    }
    setBlocked(null);
    setCurrentUrl(target);
  }, [urlBarText, sessionDomains, rulesReady]);

  // ---------- WebView interceptor ----------
  const shouldStartLoad = useCallback((req: { url: string }) => {
    if (!rulesReady) return req.url === "about:blank";
    const decision = checkUrl(req.url, sessionDomains);
    if (!decision.allowed) {
      setBlocked({ url: req.url, decision });
      setCurrentUrl(req.url);
      setLoading(false);
      return false;
    }
    return true;
  }, [sessionDomains, rulesReady]);

  // ---------- WebView callbacks ----------
  const onNavStateChange = useCallback((nav: WebViewNavigation) => {
    setCanGoBack(nav.canGoBack);
    setCanGoForward(nav.canGoForward);
    if (nav.url && nav.url !== "about:blank") {
      setCurrentUrl(nav.url);
    }
    if (nav.title) {
      setPageTitle(nav.title);
    }
    setLoading(nav.loading);
  }, []);

  const onLoadProgress = useCallback(
    (e: { nativeEvent: { progress: number } }) => {
      setProgress(e.nativeEvent.progress);
    },
    [],
  );

  const onMessage = useCallback((_e: WebViewMessageEvent) => {
    // Placeholder for future hardening (download intercepts, etc.)
  }, []);

  // ---------- Nav controls ----------
  const goBack = () => {
    if (blocked) {
      setBlocked(null);
      if (canGoBack) webviewRef.current?.goBack();
      return;
    }
    webviewRef.current?.goBack();
  };
  const goForward = () => webviewRef.current?.goForward();
  const reload = () => {
    if (blocked) {
      setBlocked(null);
      return;
    }
    webviewRef.current?.reload();
  };
  const goHome = () => {
    setBlocked(null);
    setImpulseAckUrl(null);
    setUrlBarText("");
    setCurrentUrl(SAFE_BROWSER_HOME);
  };

  // ---------- Render ----------
  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {/* ----- URL bar ----- */}
        <View style={styles.urlBar}>
          {onClose ? (
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              hitSlop={8}
              testID="safe-browser-close"
            >
              <Ionicons name="close" size={18} color={colors.textPrimary} />
              {closeLabel ? (
                <Text style={styles.closeBtnText}>{closeLabel}</Text>
              ) : null}
            </Pressable>
          ) : (
            <View style={styles.brandPill}>
              <Ionicons name="shield-checkmark" size={12} color={colors.brand} />
              <Text style={styles.brandPillText}>SAFE</Text>
            </View>
          )}

          <Pressable
            style={[styles.urlInputWrap, editing && styles.urlInputWrapActive]}
            onPress={() => {
              setUrlBarText(currentUrl);
              setEditing(true);
              setTimeout(() => inputRef.current?.focus(), 50);
            }}
          >
            {editing ? (
              <TextInput
                ref={inputRef}
                style={styles.urlInput}
                value={urlBarText}
                onChangeText={setUrlBarText}
                onSubmitEditing={handleSubmit}
                onBlur={() => setEditing(false)}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                returnKeyType="go"
                placeholder="Search or enter address"
                placeholderTextColor={colors.textTertiary}
                selectTextOnFocus
                selectionColor={colors.brand}
                testID="safe-browser-url-input"
              />
            ) : (
              <View style={styles.urlDisplayRow}>
                <Ionicons
                  name="lock-closed"
                  size={11}
                  color={colors.safe}
                  style={{ marginRight: 6 }}
                />
                <Text style={styles.urlDisplayText} numberOfLines={1}>
                  {displayHost || "Tap to search"}
                </Text>
              </View>
            )}
          </Pressable>

          <Pressable onPress={reload} style={styles.iconBtn} hitSlop={8}>
            <Ionicons
              name={loading ? "close" : "refresh"}
              size={18}
              color={colors.textSecondary}
            />
          </Pressable>
        </View>

        {/* ----- Progress bar ----- */}
        {loading && (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.max(8, progress * 100)}%` },
              ]}
            />
          </View>
        )}

        {/* ----- Web view / Blocked page ----- */}
        <View style={styles.webWrap}>
          {!rulesReady ? (
            <View testID="safe-browser-rules-loading" style={styles.webLoading}>
              <ActivityIndicator color={colors.brand} />
              <Text testID="safe-browser-rules-status" style={styles.urlDisplayText}>{rulesError ? "Could not verify your active lock rules." : "Checking your lock rules…"}</Text>
              {rulesError && <Pressable testID="safe-browser-rules-retry" onPress={() => void retryRules.current()} style={styles.iconBtn}><Text style={styles.urlDisplayText}>Retry</Text></Pressable>}
            </View>
          ) : visibleBlocked ? (
            impulseCfg && isTradingBlock(visibleBlocked.decision) && impulseAckUrl !== visibleBlocked.url ? (
              <ImpulseBreak
                key={visibleBlocked.url}
                seconds={impulseCfg.seconds}
                breathing={impulseCfg.breathing}
                prompts={impulseCfg.prompts}
                rules={impulseCfg.rules}
                siteLabel={extractHostname(visibleBlocked.url)}
                canOpenAnyway={false}
                blockReason="browser"
                onReturn={() => setImpulseAckUrl(visibleBlocked.url)}
              />
            ) : (
              <BlockedPage
                blocked={visibleBlocked}
                onGoHome={goHome}
                onGoBack={canGoBack ? goBack : null}
              />
            )
          ) : Platform.OS === "web" ? (
            <WebPreviewPlaceholder currentUrl={currentUrl} />
          ) : (
            <WebViewErrorBoundary>
              <WebView
                ref={webviewRef}
                source={{ uri: currentUrl }}
                onShouldStartLoadWithRequest={shouldStartLoad}
                onNavigationStateChange={onNavStateChange}
                onLoadProgress={onLoadProgress}
                onMessage={onMessage}
                onError={(e) => {
                  console.warn("[SafeBrowser] WebView error:", e.nativeEvent);
                }}
                onHttpError={(e) => {
                  console.warn("[SafeBrowser] HTTP error:", e.nativeEvent.statusCode);
                }}
                javaScriptEnabled
                domStorageEnabled
                startInLoadingState
                renderLoading={() => (
                  <View style={styles.webLoading}>
                    <ActivityIndicator color={colors.brand} />
                  </View>
                )}
                style={styles.webview}
              />
            </WebViewErrorBoundary>
          )}
        </View>

        {/* ----- Bottom nav bar ----- */}
        <View style={styles.bottomBar}>
          <Pressable
            style={styles.navBtn}
            onPress={goBack}
            disabled={!canGoBack && !blocked}
            hitSlop={8}
            testID="safe-browser-back"
          >
            <Ionicons
              name="chevron-back"
              size={22}
              color={canGoBack || blocked ? colors.textPrimary : colors.textTertiary}
            />
          </Pressable>

          <Pressable
            style={styles.navBtn}
            onPress={goForward}
            disabled={!canGoForward}
            hitSlop={8}
          >
            <Ionicons
              name="chevron-forward"
              size={22}
              color={canGoForward ? colors.textPrimary : colors.textTertiary}
            />
          </Pressable>

          <Pressable style={styles.navBtnPrimary} onPress={goHome} hitSlop={8}>
            <Ionicons name="home" size={20} color={colors.brand} />
          </Pressable>

          <Pressable
            style={styles.navBtn}
            onPress={() => {
              setUrlBarText("");
              setEditing(true);
              setTimeout(() => inputRef.current?.focus(), 50);
            }}
            hitSlop={8}
          >
            <Ionicons name="search" size={20} color={colors.textPrimary} />
          </Pressable>

          <View style={styles.navBtn}>
            {pageTitle ? (
              <Text style={styles.titleHint} numberOfLines={1}>
                {pageTitle}
              </Text>
            ) : (
              <Ionicons name="shield" size={18} color={colors.textTertiary} />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// ----------------------------------------------------------------------
// Web preview placeholder (the real WebView only runs on Android/iOS)
// ----------------------------------------------------------------------
function WebPreviewPlaceholder({ currentUrl }: { currentUrl: string }) {
  const host = extractHostname(currentUrl) || "duckduckgo.com";
  return (
    <View style={styles.previewRoot}>
      <View style={styles.previewIconWrap}>
        <Ionicons name="phone-portrait" size={36} color={colors.brand} />
      </View>
      <Text style={styles.previewHeadline}>Browser Preview Mode</Text>
      <Text style={styles.previewSubtitle}>
        The Safe Browser uses a native WebView that only renders on a real
        Android device. The web preview cannot embed live sites.
      </Text>

      <View style={styles.previewUrlBox}>
        <Text style={styles.previewUrlLabel}>WOULD LOAD</Text>
        <View style={styles.previewUrlRow}>
          <Ionicons name="lock-closed" size={12} color={colors.safe} />
          <Text style={styles.previewUrlText} numberOfLines={1}>
            {host}
          </Text>
        </View>
      </View>

      <View style={styles.previewChecklist}>
        <PreviewItem icon="checkmark-circle" text="URL filter active" />
        <PreviewItem icon="checkmark-circle" text="HTTPS-only enforcement" />
        <PreviewItem icon="checkmark-circle" text="SafeSearch forced" />
        <PreviewItem icon="checkmark-circle" text="Adult / gambling / social blocked" />
      </View>

      <Text style={styles.previewFooter}>
        Hit <Text style={styles.previewFooterStrong}>Publish</Text> in the top-right to
        generate an Android build — the browser will then load real sites.
      </Text>
    </View>
  );
}

function PreviewItem({
  icon,
  text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}) {
  return (
    <View style={styles.previewItemRow}>
      <Ionicons name={icon} size={14} color={colors.safe} />
      <Text style={styles.previewItemText}>{text}</Text>
    </View>
  );
}

// ----------------------------------------------------------------------
// Blocked page
// ----------------------------------------------------------------------
function BlockedPage({
  blocked,
  onGoHome,
  onGoBack,
}: {
  blocked: BlockedState;
  onGoHome: () => void;
  onGoBack: (() => void) | null;
}) {
  const cat = blocked.decision.category ?? "insecure";
  const isInsecure = cat === "insecure";

  const iconName: keyof typeof Ionicons.glyphMap = isInsecure
    ? "warning"
    : "shield-checkmark";

  const headline = isInsecure ? "Blocked" : "Site blocked by IronLock";
  const subtitle = isInsecure
    ? blocked.decision.reason || "This connection is not safe."
    : `${categoryLabel(cat)} — IronLock Safe Browser blocks this category by design.`;

  return (
    <View style={styles.blockedRoot}>
      <View style={styles.blockedIconWrap}>
        <Ionicons name={iconName} size={42} color={colors.nuclear} />
      </View>
      <Text style={styles.blockedHeadline}>{headline}</Text>
      <Text style={styles.blockedSubtitle}>{subtitle}</Text>

      <View style={styles.blockedUrlBox}>
        <Text style={styles.blockedUrlLabel}>URL</Text>
        <Text style={styles.blockedUrlText} numberOfLines={2}>
          {blocked.url}
        </Text>
        {blocked.decision.matchedDomain && (
          <Text style={styles.blockedMatch}>
            matched {blocked.decision.matchedDomain}
          </Text>
        )}
      </View>

      <View style={styles.blockedActions}>
        <Pressable style={styles.primaryBtn} onPress={onGoHome}>
          <Ionicons name="home" size={16} color={colors.bg} />
          <Text style={styles.primaryBtnText}>Back to safe home</Text>
        </Pressable>
        {onGoBack && (
          <Pressable style={styles.secondaryBtn} onPress={onGoBack}>
            <Text style={styles.secondaryBtnText}>Go back</Text>
          </Pressable>
        )}
      </View>

      <Text style={styles.blockedFooter}>
        Safe Browser blocks adult, gambling, and social media sites at all
        times — there is no override.
      </Text>
    </View>
  );
}

// ----------------------------------------------------------------------
// Error boundary \u2014 catches any JS-level WebView crash and shows a friendly
// fallback so the whole app doesn't go down with the browser. Native-level
// crashes (e.g. a Fabric/TurboModule bug) bypass this and need a new build.
// ----------------------------------------------------------------------
interface WebViewErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class WebViewErrorBoundary extends React.Component<
  { children: React.ReactNode },
  WebViewErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): WebViewErrorBoundaryState {
    return { hasError: true, errorMessage: error?.message || "Unknown error" };
  }

  componentDidCatch(error: Error) {
    console.warn("[SafeBrowser] caught error:", error?.message);
  }

  reset = () => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <View style={styles.errorRoot}>
        <View style={styles.errorIconWrap}>
          <Ionicons name="warning" size={36} color={colors.nuclear} />
        </View>
        <Text style={styles.errorHeadline}>Browser engine error</Text>
        <Text style={styles.errorSubtitle}>
          The Safe Browser failed to start on this device. Restart the app and
          try again. If it keeps happening, please re-publish the build.
        </Text>
        <Text style={styles.errorMono} numberOfLines={3}>
          {this.state.errorMessage}
        </Text>
        <Pressable style={styles.errorBtn} onPress={this.reset}>
          <Text style={styles.errorBtnText}>RETRY</Text>
        </Pressable>
      </View>
    );
  }
}

// ----------------------------------------------------------------------
// Styles
// ----------------------------------------------------------------------
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },

  // --- URL bar ---
  urlBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: "#0A0A0A",
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    gap: space.sm,
  },
  brandPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.brandDim,
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  brandPillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1,
    color: colors.brand,
  },
  closeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  closeBtnText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.textPrimary,
    letterSpacing: 0.5,
  },
  urlInputWrap: {
    flex: 1,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space.sm,
    justifyContent: "center",
  },
  urlInputWrapActive: {
    borderColor: colors.borderActive,
    backgroundColor: colors.surfaceElevated,
  },
  urlInput: {
    color: colors.textPrimary,
    fontSize: 14,
    padding: 0,
  },
  urlDisplayRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  urlDisplayText: {
    color: colors.textPrimary,
    fontSize: 13,
    flex: 1,
  },
  iconBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },

  // --- Progress bar ---
  progressTrack: {
    height: 2,
    backgroundColor: colors.border,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.brand,
  },

  // --- WebView ---
  webWrap: { flex: 1, backgroundColor: colors.bg },
  webview: { flex: 1, backgroundColor: colors.bg },
  webLoading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.bg,
  },

  // --- Bottom bar ---
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    backgroundColor: "#0A0A0A",
  },
  navBtn: {
    flex: 1,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
  },
  navBtnPrimary: {
    flex: 1,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  titleHint: {
    color: colors.textTertiary,
    fontSize: 10,
    paddingHorizontal: 8,
  },

  // --- Blocked page ---
  blockedRoot: {
    flex: 1,
    alignItems: "center",
    paddingTop: 64,
    paddingHorizontal: space.lg,
    backgroundColor: colors.bg,
  },
  blockedIconWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.nuclearDim,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.lg,
    borderWidth: 1,
    borderColor: "rgba(255,51,51,0.35)",
  },
  blockedHeadline: {
    ...typography.h1,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: space.sm,
  },
  blockedSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: space.lg,
    maxWidth: 320,
  },
  blockedUrlBox: {
    width: "100%",
    padding: space.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: space.lg,
  },
  blockedUrlLabel: {
    ...typography.label,
    color: colors.textTertiary,
    marginBottom: 4,
  },
  blockedUrlText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontFamily: typography.mono,
  },
  blockedMatch: {
    marginTop: space.sm,
    color: colors.nuclear,
    fontSize: 11,
    fontFamily: typography.mono,
  },
  blockedActions: {
    width: "100%",
    gap: space.sm,
    marginBottom: space.lg,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    backgroundColor: colors.brand,
    borderRadius: radii.pill,
  },
  primaryBtnText: {
    color: colors.bg,
    fontWeight: "800",
    fontSize: 14,
    letterSpacing: 0.5,
  },
  secondaryBtn: {
    paddingVertical: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    backgroundColor: colors.surface,
  },
  secondaryBtnText: {
    color: colors.textSecondary,
    fontWeight: "700",
    fontSize: 13,
  },
  blockedFooter: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: "center",
    maxWidth: 320,
  },

  // --- Web preview placeholder ---
  previewRoot: {
    flex: 1,
    alignItems: "center",
    paddingTop: 48,
    paddingHorizontal: space.lg,
    backgroundColor: colors.bg,
  },
  previewIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.brandDim,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.lg,
    borderWidth: 1,
    borderColor: colors.borderActive,
  },
  previewHeadline: {
    ...typography.h2,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: space.sm,
  },
  previewSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: space.lg,
    maxWidth: 320,
  },
  previewUrlBox: {
    width: "100%",
    padding: space.md,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: space.lg,
  },
  previewUrlLabel: {
    ...typography.label,
    color: colors.textTertiary,
    marginBottom: space.sm,
  },
  previewUrlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  previewUrlText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontFamily: typography.mono,
    flex: 1,
  },
  previewChecklist: {
    width: "100%",
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    gap: space.sm,
    marginBottom: space.lg,
  },
  previewItemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  previewItemText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  previewFooter: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: "center",
    maxWidth: 320,
    lineHeight: 18,
  },
  previewFooterStrong: {
    color: colors.brand,
    fontWeight: "700",
  },

  // --- Error boundary ---
  errorRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
    backgroundColor: colors.bg,
  },
  errorIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.nuclearDim,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.lg,
    borderWidth: 1,
    borderColor: "rgba(255,51,51,0.35)",
  },
  errorHeadline: {
    ...typography.h2,
    color: colors.textPrimary,
    textAlign: "center",
    marginBottom: space.sm,
  },
  errorSubtitle: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: space.md,
    maxWidth: 320,
  },
  errorMono: {
    color: colors.nuclear,
    fontSize: 11,
    fontFamily: typography.mono,
    textAlign: "center",
    marginBottom: space.lg,
    maxWidth: 320,
  },
  errorBtn: {
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.brand,
  },
  errorBtnText: {
    color: colors.bg,
    fontWeight: "800",
    fontSize: 13,
    letterSpacing: 1,
  },
});
