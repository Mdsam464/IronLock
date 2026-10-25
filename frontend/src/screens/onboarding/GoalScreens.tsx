import { Pressable, StyleSheet, Text, View } from "react-native";
import { BarChart3, BriefcaseBusiness, GraduationCap, ShieldBan, type LucideIcon } from "lucide-react-native";
import { C, CheckBox, Heading, Note, Surface, s } from "./ui";
import { GOAL_LABELS, type Goal, type Setup } from "@/src/lib/setup-model";
export const GOALS: { id: Goal; icon: LucideIcon; desc: string }[] = [
  { id: "trading", icon: BarChart3, desc: "Stop overtrading and trade by plan." },
  { id: "study", icon: GraduationCap, desc: "Protect study sessions and reduce distractions." },
  { id: "productivity", icon: BriefcaseBusiness, desc: "Get meaningful work done." },
  { id: "adult", icon: ShieldBan, desc: "Block explicit content and set healthy boundaries." },
];
export type SetupProps = { setup: Setup; update: (patch: Partial<Setup>) => void };

export function PrimaryGoal({ setup, update }: SetupProps) {
  return <><Heading testID="primary-goal" title={"What do you want\nto control?"} subtitle={"Choose your primary goal.\nWe’ll personalize IronLock around your needs."} />
    <View style={styles.grid}>{GOALS.map(({ id, icon: Icon, desc }) => <Pressable key={id} testID={`primary-goal-${id}`} accessibilityRole="radio" aria-checked={setup.primaryGoal === id} accessibilityState={{ checked: setup.primaryGoal === id }}
      onPress={() => update({ primaryGoal: id, additionalGoals: setup.additionalGoals.filter(g => g !== id) })} style={({ pressed }) => [styles.goal, setup.primaryGoal === id && styles.active, pressed && s.pressed]}>
      <Icon size={31} color={id === "adult" ? C.red : C.blue} strokeWidth={2.2} />
      {setup.primaryGoal === id && <View style={styles.check}><CheckBox checked round /></View>}
      <Text testID={`primary-goal-${id}-label`} style={styles.title}>{GOAL_LABELS[id]}</Text><Text style={styles.description}>{desc}</Text>
    </Pressable>)}</View></>;
}
export function AdditionalGoals({ setup, update }: SetupProps) {
  return <><Heading testID="additional-goals" title={"You can add more\ngoals anytime"} subtitle={"Select additional goals (optional).\nYou can enable or disable them later in Settings."} />
    <Surface>{GOALS.filter(g => g.id !== setup.primaryGoal).map(({ id, icon: Icon }) => {
      const checked = setup.additionalGoals.includes(id);
      return <Pressable key={id} testID={`additional-goal-${id}`} accessibilityRole="checkbox" aria-checked={checked} accessibilityState={{ checked }} style={({ pressed }) => [styles.additional, pressed && s.pressed]}
        onPress={() => update({ additionalGoals: checked ? setup.additionalGoals.filter(g => g !== id) : [...setup.additionalGoals, id] })}>
        <Icon color={id === "adult" ? C.red : C.blue} size={28} /><Text style={[s.rowTitle, s.flex]}>{GOAL_LABELS[id]}</Text><CheckBox checked={checked} />
      </Pressable>;
    })}</Surface>
    <Note testID="additional-goals-info">You can use multiple goals together. Each focus goal keeps its own rules. Trading hours are saved for your Market Hours lock.</Note>
  </>;
}
const styles = StyleSheet.create({ grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 }, goal: { flexBasis: "46%", flexGrow: 1, minHeight: 173, borderRadius: 17, padding: 16, borderWidth: 1, borderColor: C.white, backgroundColor: C.white }, active: { borderColor: C.blue, backgroundColor: C.pale }, check: { position: "absolute", right: 11, top: 11 }, title: { color: C.navy, fontSize: 16, lineHeight: 20, fontWeight: "700", marginTop: 13 }, description: { color: C.muted, fontSize: 12.5, lineHeight: 17, marginTop: 4 }, additional: { minHeight: 72, padding: 18, flexDirection: "row", alignItems: "center", gap: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border } });