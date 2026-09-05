// BroadcastSection — admin-only widget for sending a push notification
// to every device with a registered FCM token.
//
// Composed inside app/admin.tsx. Guards, rate limits, and audience count
// are enforced by the backend (see /api/admin/broadcast-*). This UI is a
// thin wrapper that:
//   * Shows the live audience size.
//   * Lets an admin type a title (max 64) + body (max 240) + optional
//     deeplink.
//   * Renders a preview approximating what Android's tray will show.
//   * Requires a two-step confirmation to prevent accidental sends.
//   * Displays the last N broadcasts with their send stats.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { api } from "@/src/lib/api";
import { colors, space, radii, typography } from "@/src/lib/theme";
import { mixpanel } from "@/src/lib/mixpanel";

const MAX_TITLE = 64;
const MAX_BODY = 240;
const MAX_DEEPLINK = 256;

type HistoryItem = {
  id: string;
  created_at: string;
  sent_by: string;
  title: string;
  body: string;
  deeplink: string | null;
  eligible_devices: number;
  success_count: number;
  failure_count: number;
  invalid_tokens_pruned: number;
};

export function BroadcastSection() {
  const [audience, setAudience] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [deeplink, setDeeplink] = useState("");
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const refreshAudience = useCallback(async () => {
    try {
      const r = await api.adminBroadcastAudience();
      setAudience(r.eligible_devices);
    } catch { /* leave last known */ }
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const r = await api.adminBroadcastHistory(10);
      setHistory(r.items || []);
    } catch { /* silent */ }
    finally { setHistoryLoading(false); }
  }, []);

  useEffect(() => {
    void refreshAudience();
    void refreshHistory();
  }, [refreshAudience, refreshHistory]);

  const titleTooLong = title.length > MAX_TITLE;
  const bodyTooLong = body.length > MAX_BODY;
  const deeplinkTooLong = deeplink.length > MAX_DEEPLINK;
  const canSend = useMemo(
    () =>
      !sending &&
      title.trim().length > 0 &&
      body.trim().length > 0 &&
      !titleTooLong &&
      !bodyTooLong &&
      !deeplinkTooLong,
    [sending, title, body, titleTooLong, bodyTooLong, deeplinkTooLong],
  );

  const doSend = useCallback(async () => {
    setSending(true);
    try {
      mixpanel.track("admin_broadcast_send_attempted", {
        title_len: title.trim().length,
        body_len: body.trim().length,
        has_deeplink: !!deeplink.trim(),
      });
      const r = await api.adminBroadcastPush({
        title: title.trim(),
        body: body.trim(),
        deeplink: deeplink.trim() || undefined,
      });
      mixpanel.track("admin_broadcast_send_success", {
        success_count: r.success_count,
        failure_count: r.failure_count,
        pruned: r.invalid_tokens_pruned,
      });
      Alert.alert(
        "Broadcast sent",
        `Delivered to ${r.success_count} of ${r.eligible_devices} eligible devices.` +
          (r.failure_count ? `\nFailed: ${r.failure_count}.` : "") +
          (r.invalid_tokens_pruned ? `\nPruned ${r.invalid_tokens_pruned} dead tokens.` : ""),
      );
      // Reset form + refresh side panels.
      setTitle("");
      setBody("");
      setDeeplink("");
      void refreshAudience();
      void refreshHistory();
    } catch (e: any) {
      mixpanel.track("admin_broadcast_send_failed", {
        message: String(e?.message).slice(0, 100),
        status: e?.status,
      });
      // Rate-limit response has structured detail.
      const detail = e?.detail;
      if (detail && detail.reason === "rate_limited") {
        Alert.alert(
          "Please slow down",
          detail.message || "You need to wait a bit before broadcasting again.",
        );
      } else {
        Alert.alert("Broadcast failed", e?.message || "Please try again in a moment.");
      }
    } finally {
      setSending(false);
    }
  }, [title, body, deeplink, refreshAudience, refreshHistory]);

  const confirmSend = useCallback(() => {
    Alert.alert(
      `Send to ${audience ?? "?"} devices?`,
      `Title: "${title.trim()}"\nBody: "${body.trim()}"${deeplink.trim() ? `\nDeeplink: ${deeplink.trim()}` : ""}\n\nThis cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Send", style: "destructive", onPress: () => void doSend() },
      ],
    );
  }, [audience, title, body, deeplink, doSend]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Ionicons name="megaphone" size={18} color={colors.brand} />
        <Text style={styles.headerText}>Broadcast Push</Text>
        <View style={{ flex: 1 }} />
        <View style={styles.audienceChip}>
          <Ionicons name="people" size={11} color={colors.brand} />
          <Text style={styles.audienceText}>
            {audience == null ? "…" : audience.toLocaleString()} devices
          </Text>
        </View>
      </View>

      <Text style={styles.hint}>
        Sends an FCM push to every device with a registered token. One broadcast
        per admin every 60s.
      </Text>

      {/* Title */}
      <Text style={styles.label}>TITLE</Text>
      <TextInput
        style={[styles.input, titleTooLong && styles.inputErr]}
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. Your streak is on fire 🔥"
        placeholderTextColor={colors.textTertiary}
        maxLength={MAX_TITLE + 20}
        testID="admin-broadcast-title"
      />
      <Text style={[styles.counter, titleTooLong && styles.counterErr]}>
        {title.length}/{MAX_TITLE}
      </Text>

      {/* Body */}
      <Text style={styles.label}>BODY</Text>
      <TextInput
        style={[styles.input, styles.inputMultiline, bodyTooLong && styles.inputErr]}
        value={body}
        onChangeText={setBody}
        placeholder="e.g. Complete a lock session today to keep your 3-day streak alive."
        placeholderTextColor={colors.textTertiary}
        multiline
        numberOfLines={3}
        maxLength={MAX_BODY + 40}
        testID="admin-broadcast-body"
      />
      <Text style={[styles.counter, bodyTooLong && styles.counterErr]}>
        {body.length}/{MAX_BODY}
      </Text>

      {/* Deeplink */}
      <Text style={styles.label}>DEEPLINK (OPTIONAL)</Text>
      <TextInput
        style={[styles.input, deeplinkTooLong && styles.inputErr]}
        value={deeplink}
        onChangeText={setDeeplink}
        placeholder="ironlock://open/stats"
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={MAX_DEEPLINK + 20}
        testID="admin-broadcast-deeplink"
      />

      {/* Preview */}
      {(!!title.trim() || !!body.trim()) && (
        <View style={styles.preview}>
          <View style={styles.previewIcon}>
            <Ionicons name="shield-checkmark" size={16} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.previewApp}>IRONLOCK · now</Text>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {title.trim() || "Notification title"}
            </Text>
            <Text style={styles.previewBody} numberOfLines={2}>
              {body.trim() || "Notification body will appear here."}
            </Text>
          </View>
        </View>
      )}

      <Pressable
        style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
        onPress={confirmSend}
        disabled={!canSend}
        testID="admin-broadcast-send"
      >
        {sending ? (
          <ActivityIndicator color={colors.bg} />
        ) : (
          <>
            <Ionicons name="send" size={16} color={colors.bg} />
            <Text style={styles.sendBtnText}>SEND BROADCAST</Text>
          </>
        )}
      </Pressable>

      {/* History */}
      <Text style={[styles.label, { marginTop: space.xl }]}>RECENT BROADCASTS</Text>
      {historyLoading ? (
        <ActivityIndicator color={colors.brand} style={{ marginVertical: space.md }} />
      ) : history.length === 0 ? (
        <Text style={styles.emptyHistory}>No broadcasts yet.</Text>
      ) : (
        <View style={styles.historyList}>
          {history.map((h) => (
            <View key={h.id} style={styles.historyRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.historyTitle} numberOfLines={1}>{h.title}</Text>
                <Text style={styles.historyMeta}>
                  {new Date(h.created_at).toLocaleString()} · by{" "}
                  {h.sent_by.split("@")[0]}
                </Text>
              </View>
              <View style={styles.historyStats}>
                <Text style={styles.historyStatOk}>{h.success_count}</Text>
                {h.failure_count > 0 && (
                  <Text style={styles.historyStatFail}>·{h.failure_count} fail</Text>
                )}
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: space.lg,
    marginTop: space.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  headerText: {
    ...typography.h3,
    color: colors.textPrimary,
    fontWeight: "800",
    fontSize: 16,
  },
  audienceChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brand + "1A",
    borderWidth: 1,
    borderColor: colors.brand + "44",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  audienceText: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: space.md,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginTop: space.md,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    color: colors.textPrimary,
    fontSize: 14,
    padding: 12,
  },
  inputMultiline: {
    minHeight: 72,
    textAlignVertical: "top",
  },
  inputErr: {
    borderColor: colors.nuclear,
  },
  counter: {
    color: colors.textTertiary,
    fontSize: 11,
    marginTop: 4,
    textAlign: "right",
  },
  counterErr: { color: colors.nuclear },
  preview: {
    flexDirection: "row",
    gap: 10,
    padding: space.md,
    backgroundColor: "#151515",
    borderRadius: radii.sm,
    marginTop: space.md,
  },
  previewIcon: {
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: colors.brand + "22",
    alignItems: "center",
    justifyContent: "center",
  },
  previewApp: {
    color: colors.textTertiary,
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: "700",
    marginBottom: 2,
  },
  previewTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  previewBody: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
  sendBtn: {
    marginTop: space.md,
    backgroundColor: colors.brand,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: radii.pill,
  },
  sendBtnDisabled: {
    opacity: 0.4,
  },
  sendBtnText: {
    color: colors.bg,
    fontWeight: "800",
    letterSpacing: 1.5,
    fontSize: 13,
  },
  historyList: {
    marginTop: 4,
    gap: 6,
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
  },
  historyTitle: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  historyMeta: {
    color: colors.textTertiary,
    fontSize: 10,
    marginTop: 1,
  },
  historyStats: {
    alignItems: "flex-end",
  },
  historyStatOk: {
    color: colors.brand,
    fontSize: 12,
    fontWeight: "800",
  },
  historyStatFail: {
    color: colors.nuclear,
    fontSize: 10,
    marginTop: 1,
  },
  emptyHistory: {
    color: colors.textTertiary,
    fontSize: 12,
    fontStyle: "italic",
    marginTop: 4,
  },
});
