import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/src/lib/api";
import { appName } from "@/src/lib/setup-model";
import { formatDuration } from "@/src/lib/time";
import type { ActiveSession } from "@/src/hooks/useActiveLock";
import { C, Note, Sheet } from "@/src/screens/onboarding/ui";
import { categoryName } from "./ActiveLockArtwork";

export function ActiveLockRules({ session, visible, onClose }: { session: ActiveSession | null; visible: boolean; onClose: () => void }) {
  const [preset, setPreset] = useState<Record<string, { package?: string; name?: string; domain?: string }[]>>({});
  useEffect(() => { let alive = true; api.presetBlocklist().then(data => { if (alive) setPreset(data); }).catch(() => {}); return () => { alive = false; }; }, []);
  const names = new Map(Object.values(preset).flat().filter(p => p.package).map(p => [p.package!, p.name ?? p.package!]));
  const packages = [...new Set([...(session?.custom_block_packages ?? []), ...(session?.categories ?? []).flatMap(c => (preset[c] ?? []).flatMap(p => p.package ? [p.package] : []))])];
  const domains = [...new Set([...(session?.custom_block_domains ?? []), ...(session?.categories ?? []).flatMap(c => (preset[c] ?? []).flatMap(p => p.domain ? [p.domain] : []))])];
  return <Sheet title="Active lock rules" visible={visible} onClose={onClose}>
    {session && <>
      <Note testID="active-rules-readonly">These are the active session’s saved rules. They cannot be edited, paused or shortened here.</Note>
      <RuleDetail testID="active-rules-duration" label="Committed duration" value={formatDuration(session.duration_seconds)} />
      <RuleDetail testID="active-rules-end" label="Server end time" value={new Date(session.ends_at).toLocaleString()} />
      <RuleDetail testID="active-rules-categories" label="Blocked categories" value={session.categories.length ? session.categories.map(categoryName).join(", ") : "Custom app / website rules"} />
      <RuleDetail testID="active-rules-packages" label={`Blocked apps (${packages.length})`} value={packages.map(p => names.get(p) ?? appName(p)).join("\n") || "No app packages selected"} />
      <RuleDetail testID="active-rules-domains" label={`Blocked website domains (${domains.length})`} value={domains.join("\n") || "No additional domains in this session"} />
      <RuleDetail testID="active-rules-whitelist" label="Allowed essential apps" value={session.whitelist_packages.map(p => names.get(p) ?? appName(p)).join("\n") || "No custom whitelist"} />
      <Note testID="active-rules-browser-note">Safe Browser also keeps its standard adult, gambling, social and trading-site filters. Device Settings protections remain controlled by the native lock service.</Note>
    </>}
  </Sheet>;
}
function RuleDetail({ label, value, testID }: { label: string; value: string; testID: string }) {
  return <View style={styles.detail}><Text style={styles.label}>{label}</Text><Text testID={testID} style={styles.value}>{value}</Text></View>;
}
const styles = StyleSheet.create({ detail: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border }, label: { color: C.muted, fontSize: 12, marginBottom: 5, fontWeight: "600" }, value: { color: C.navy, fontSize: 14, lineHeight: 21 } });