import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ban, BarChart3, CalendarDays, Clock3, Coffee, Globe, GraduationCap, Plus } from "lucide-react-native";
import native, { NATIVE_AVAILABLE } from "@/src/lib/native-bridge";
import { appName, FOCUS_APPS, GOAL_LABELS, hoursLabel, selectedGoals, TRADING_APPS, WEBSITE_LABELS, type FocusGoal, type Setup, type WebsiteCategory } from "@/src/lib/setup-model";
import { C, CheckBox, Heading, Note, PrimaryButton, RuleRow, Sheet, Surface, s } from "./ui";
import type { SetupProps } from "./GoalScreens";

export type Editor = "trading-apps" | "trade-limit" | "cooldown" | "hours" | "focus-apps" | "websites" | "session" | "break" | "duration" | null;
type RuleProps = SetupProps & { edit: (field: Editor) => void };
export function TradingRules({ setup, edit }: RuleProps) {
  return <><Heading testID="trading-rules" title={"Set up your\nTrading rules"} subtitle={"Choose how IronLock should help\nyou prevent overtrading."} />
    <View style={styles.cards}>
      <Surface><RuleRow testID="trading-apps-row" icon={GraduationCap} title="Select trading apps" onPress={() => edit("trading-apps")}>
        <View style={styles.appChips}>{setup.tradingApps.slice(0, 3).map(p => <View key={p} style={styles.appBadge}><Text style={styles.appLetter}>{appName(p).slice(0, 1)}</Text></View>)}<View style={styles.plus}><Plus size={19} color={C.muted} /></View></View>
        <Text testID="trading-apps-summary" style={styles.small}>{setup.tradingApps.length} selected</Text>
      </RuleRow></Surface>
      <Surface><RuleRow testID="trade-limit-row" icon={BarChart3} title="Daily trade limit" subtitle={`${setup.dailyTradeLimit} trades per day · self-tracked goal`} onPress={() => edit("trade-limit")} /></Surface>
      <Surface><RuleRow testID="cooldown-row" icon={Clock3} title="Cooldown after trading" subtitle={`${setup.cooldownMinutes} minutes · start manually from your plan`} onPress={() => edit("cooldown")} /></Surface>
      <Surface><RuleRow testID="trading-hours-row" icon={CalendarDays} title="Trading hours" subtitle={hoursLabel(setup)} onPress={() => edit("hours")} /></Surface>
    </View>
    <Note testID="trading-rules-disclosure">Trade limits are personal goals, not broker trade detection. Hours configure your Market Hours preset; they do not automatically start a lock.</Note>
  </>;
}

export function FocusRulesScreen({ setup, focus, setFocus, edit }: RuleProps & { focus: FocusGoal; setFocus: (v: FocusGoal) => void }) {
  const rule = setup.focusRules[focus];
  return <><Heading testID="focus-rules" title={"Set up your\nFocus rules"} subtitle="Choose the apps and websites to block during your focused sessions." />
    <View style={styles.tabs}>{(["study", "productivity", "adult"] as FocusGoal[]).map(g => <Pressable key={g} testID={`focus-tab-${g}`} accessibilityRole="tab" accessibilityState={{ selected: focus === g }} onPress={() => setFocus(g)} style={[styles.tab, focus === g && styles.activeTab]}><Text style={[styles.tabText, focus === g && styles.activeTabText]}>{g === "study" ? "Study" : g === "adult" ? "Adult" : "Productivity"}</Text></Pressable>)}</View>
    <View style={styles.cards}>
      <Surface><RuleRow testID="focus-apps-row" icon={Ban} color={C.red} title="Apps to block" subtitle={rule.blockedApps.length ? rule.blockedApps.map(appName).join(", ") : "No apps selected"} onPress={() => edit("focus-apps")} /></Surface>
      <Surface><RuleRow testID="focus-websites-row" icon={Globe} title="Websites to block" subtitle={rule.blockedWebsites.length ? rule.blockedWebsites.map(c => WEBSITE_LABELS[c]).join(", ") : "No categories selected"} onPress={() => edit("websites")} /></Surface>
      <Surface><RuleRow testID="focus-session-row" icon={Clock3} title="Session duration" subtitle={`${rule.sessionMinutes} minutes`} onPress={() => edit("session")} /></Surface>
      <Surface><RuleRow testID="focus-break-row" icon={Coffee} title="Break duration" subtitle={`${rule.breakMinutes} minutes after a completed session`} onPress={() => edit("break")} /></Surface>
    </View>
    {!selectedGoals(setup).includes(focus) && <Note testID="inactive-focus-profile">{GOAL_LABELS[focus]} is not an enabled goal. These preferences are saved but won’t be applied until you enable it.</Note>}
  </>;
}

export function RulesEditor({ field, close, setup, update, focus }: SetupProps & { field: Editor; close: () => void; focus: FocusGoal }) {
  const [installed, setInstalled] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { if (NATIVE_AVAILABLE) native.getInstalledApps().then(apps => setInstalled(apps.filter(a => a.packageName !== "com.ironlock.app").map(a => ({ id: a.packageName, name: a.appName })))).catch(() => {}); }, []);
  const titles: Record<NonNullable<Editor>, string> = { "trading-apps": "Select trading apps", "trade-limit": "Daily trade goal", cooldown: "Cooldown duration", hours: "Trading hours", "focus-apps": "Apps to block", websites: "Website categories", session: "Session duration", break: "Break duration", duration: "Lock duration" };
  const changeFocus = (patch: Partial<Setup["focusRules"][FocusGoal]>) => update({ focusRules: { ...setup.focusRules, [focus]: { ...setup.focusRules[focus], ...patch } } });
  const toggle = (list: string[], id: string) => list.includes(id) ? list.filter(p => p !== id) : [...list, id];
  let choices: { id: string; label: string; selected: boolean; choose: () => void }[] = [];
  if (field === "trading-apps" || field === "focus-apps") {
    const base = field === "trading-apps" ? TRADING_APPS : FOCUS_APPS;
    const apps = [...base, ...installed.filter(a => !base.some(b => b.id === a.id))];
    const list = field === "trading-apps" ? setup.tradingApps : setup.focusRules[focus].blockedApps;
    choices = apps.map(a => ({ id: a.id, label: a.name, selected: list.includes(a.id), choose: () => field === "trading-apps" ? update({ tradingApps: toggle(list, a.id) }) : changeFocus({ blockedApps: toggle(list, a.id) }) }));
  } else if (field === "websites") {
    choices = (Object.keys(WEBSITE_LABELS) as WebsiteCategory[]).map(id => ({ id, label: WEBSITE_LABELS[id], selected: setup.focusRules[focus].blockedWebsites.includes(id), choose: () => changeFocus({ blockedWebsites: toggle(setup.focusRules[focus].blockedWebsites, id) as WebsiteCategory[] }) }));
  } else {
    const values = field === "trade-limit" ? [1, 2, 3, 5, 10] : field === "cooldown" ? [5, 10, 15, 30, 60] : field === "session" ? [25, 45, 60, 90, 120] : field === "break" ? [5, 10, 15, 20] : [30, 60, 120, 240];
    const current = field === "trade-limit" ? setup.dailyTradeLimit : field === "cooldown" ? setup.cooldownMinutes : field === "session" ? setup.focusRules[focus].sessionMinutes : field === "break" ? setup.focusRules[focus].breakMinutes : setup.lockMinutes;
    choices = values.map(n => ({ id: String(n), label: field === "trade-limit" ? `${n} trades per day` : `${n} minutes`, selected: current === n, choose: () => {
      if (field === "trade-limit") update({ dailyTradeLimit: n });
      else if (field === "cooldown") update({ cooldownMinutes: n });
      else if (field === "session") changeFocus({ sessionMinutes: n });
      else if (field === "break") changeFocus({ breakMinutes: n });
      else if (field === "duration") update({ lockMinutes: n as Setup["lockMinutes"] });
    } }));
  }
  return <Sheet title={field ? titles[field] : "Edit rules"} visible={!!field} onClose={close}>
    {field === "hours" ? <HoursEditor key={`${!!field}`} setup={setup} update={update} close={close} /> : <>
      {choices.map(c => <Pressable testID={`editor-choice-${c.id}`} key={c.id} onPress={c.choose} accessibilityRole="checkbox" accessibilityState={{ checked: c.selected }} style={styles.option}><Text style={[s.rowTitle, s.flex]}>{c.label}</Text><CheckBox checked={c.selected} /></Pressable>)}
      {field === "websites" && <Note testID="website-coverage-note">Category lists cover supported sites, not every website. During a lock, external browsers and app stores are blocked; IronLock’s Safe Browser filters selected sites and always blocks adult, gambling, social and trading sites.</Note>}
      {(field === "focus-apps" || field === "trading-apps") && <Text testID="installed-apps-hint" style={s.rowSubtitle}>{NATIVE_AVAILABLE ? "Installed apps appear below common selections." : "Common Android apps are listed. Installed app discovery is available on Android."}</Text>}
      <PrimaryButton testID="editor-done" title="Done" onPress={close} />
    </>}
  </Sheet>;
}

function HoursEditor({ setup, update, close }: SetupProps & { close: () => void }) {
  const h = setup.tradingHours;
  const format = (a: number, b: number) => `${String(a).padStart(2, "0")}:${String(b).padStart(2, "0")}`;
  const [start, setStart] = useState(format(h.openHour, h.openMinute));
  const [end, setEnd] = useState(format(h.closeHour, h.closeMinute));
  const [weekends, setWeekends] = useState(h.includeWeekends);
  const [error, setError] = useState("");
  const save = () => {
    if (![start, end].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || start === end) { setError("Enter different start and end times in 24-hour HH:MM format."); return; }
    const [openHour, openMinute] = start.split(":").map(Number); const [closeHour, closeMinute] = end.split(":").map(Number);
    update({ tradingHours: { openHour, openMinute, closeHour, closeMinute, includeWeekends: weekends } }); close();
  };
  return <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.cards}>
    <Text style={s.rowSubtitle}>Your device’s local time. Overnight windows are supported. This configures a manually activated Market Hours lock.</Text>
    <Text style={s.rowTitle}>Starts at (24-hour)</Text><TextInput testID="trading-start-time" accessibilityLabel="Trading start time" value={start} onChangeText={setStart} placeholder="09:15" placeholderTextColor={C.muted} maxLength={5} style={styles.input} />
    <Text style={s.rowTitle}>Ends at (24-hour)</Text><TextInput testID="trading-end-time" accessibilityLabel="Trading end time" value={end} onChangeText={setEnd} placeholder="15:30" placeholderTextColor={C.muted} maxLength={5} style={styles.input} />
    <Pressable testID="trading-include-weekends" accessibilityRole="checkbox" accessibilityState={{ checked: weekends }} onPress={() => setWeekends(v => !v)} style={styles.option}><Text style={[s.rowTitle, s.flex]}>Include weekends</Text><CheckBox checked={weekends} /></Pressable>
    {!!error && <Note testID="trading-hours-error" danger>{error}</Note>}
    <PrimaryButton testID="trading-hours-save" title="Save hours" onPress={save} />
  </KeyboardAvoidingView>;
}
const styles = StyleSheet.create({ cards: { gap: 10 }, appChips: { flexDirection: "row", gap: 8, marginTop: 7 }, appBadge: { width: 29, height: 29, borderRadius: 7, backgroundColor: C.pale, alignItems: "center", justifyContent: "center" }, appLetter: { color: C.blue, fontWeight: "900", fontSize: 18 }, plus: { width: 29, height: 29, alignItems: "center", justifyContent: "center", backgroundColor: C.bg, borderRadius: 7 }, small: { color: C.muted, fontSize: 11, marginTop: 3 }, tabs: { flexDirection: "row", backgroundColor: C.pale, borderRadius: 14, padding: 3, gap: 3, marginBottom: 16 }, tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 11 }, activeTab: { backgroundColor: C.blue }, tabText: { color: C.text, fontSize: 12, fontWeight: "600" }, activeTabText: { color: C.white }, option: { minHeight: 52, padding: 14, flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.white, borderRadius: 12 }, input: { minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.white, color: C.navy, fontSize: 18, paddingHorizontal: 14 } });