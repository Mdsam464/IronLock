import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { C } from "../onboarding/ui";

export const P = { ...C, bg: "#F3F9FF", ink: "#10132F", secondary: "#505D78", cyan: "#59DDFF", deep: "#031232", mint: "#E6F8F1", ice: "#E7F3FF", lavender: "#F0EDFF", pink: "#FFECF1" };
export type IconName = ComponentProps<typeof Ionicons>["name"];

export function Heading({ children, id, center = false }: { children: ReactNode; id: string; center?: boolean }) {
  return <Text testID={id} accessibilityRole="header" style={[u.heading, center && u.center]}>{children}</Text>;
}
export function Body({ children, id, center = false }: { children: ReactNode; id: string; center?: boolean }) {
  return <Text testID={id} style={[u.body, center && u.center]}>{children}</Text>;
}
export function IconBadge({ icon, color = P.blue, background = P.ice, round = false }: { icon: IconName; color?: string; background?: string; round?: boolean }) {
  return <View accessible={false} style={[u.icon, { backgroundColor: background }, round && u.round]}><Ionicons name={icon} color={color} size={26} /></View>;
}
export function Card({ children, style, id }: { children: ReactNode; style?: StyleProp<ViewStyle>; id: string }) {
  return <View testID={id} style={[u.card, style]}>{children}</View>;
}
export function Feature({ id, icon, title, detail, color, detailId }: { id: string; icon: IconName; title: string; detail: string; color?: string; detailId?: string }) {
  return <Card id={id} style={u.feature}><IconBadge icon={icon} color={color} /><View style={u.flex}><Text testID={`${id}-title`} style={u.cardTitle}>{title}</Text><Body id={detailId || `${id}-detail`}>{detail}</Body></View></Card>;
}
export function CheckLine({ text, id }: { text: string; id: string }) {
  return <View style={u.checkRow}><Ionicons name="checkmark-circle" size={19} color={P.green} /><Text testID={id} style={u.checkText}>{text}</Text></View>;
}
export const u = StyleSheet.create({
  heading: { color: P.ink, fontSize: 27, lineHeight: 33, fontWeight: "800", letterSpacing: -0.6, marginBottom: 8 },
  body: { color: P.secondary, fontSize: 15, lineHeight: 21 }, center: { textAlign: "center" },
  flex: { flex: 1, minWidth: 0 }, stack: { gap: 12 }, intro: { marginBottom: 23 },
  card: { backgroundColor: P.white, borderRadius: 17, padding: 15, borderWidth: 1, borderColor: "#EDF3FC" },
  feature: { flexDirection: "row", alignItems: "flex-start", gap: 13 },
  icon: { width: 46, height: 46, borderRadius: 13, alignItems: "center", justifyContent: "center" }, round: { borderRadius: 24 },
  cardTitle: { color: P.ink, fontSize: 16, lineHeight: 22, fontWeight: "700", marginBottom: 4 },
  checkRow: { flexDirection: "row", gap: 9, alignItems: "flex-start", marginVertical: 4 }, checkText: { flex: 1, color: P.text, fontSize: 14, lineHeight: 20 },
});