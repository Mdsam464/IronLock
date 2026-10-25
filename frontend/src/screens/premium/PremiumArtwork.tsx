import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from "react-native";
import { useState, type ReactNode } from "react";
import { C } from "../onboarding/ui";

export const PANELS = [
  { image: require("@/src/assets/premium/premium-01.png"), crop: [8, 33, 306, 558], title: "Unlock a More Focused You", cta: [24, 497, 291, 543] },
  { image: require("@/src/assets/premium/premium-02.png"), crop: [322, 33, 617, 561], title: "Get the most out of IronLock", cta: [332, 516, 606, 555] },
  { image: require("@/src/assets/premium/premium-03.png"), crop: [635, 33, 925, 561], title: "Designed for every use case", cta: [647, 514, 914, 554] },
  { image: require("@/src/assets/premium/premium-04.png"), crop: [941, 33, 1229, 561], title: "How your 7-day free trial works", cta: [954, 524, 1217, 557] },
  { image: require("@/src/assets/premium/premium-05.png"), crop: [1247, 33, 1532, 561], title: "We'll remind you before your trial ends", cta: [1258, 523, 1518, 557] },
  { image: require("@/src/assets/premium/premium-06.png"), crop: [10, 612, 304, 1007], title: "Choose a plan", cta: [22, 958, 294, 997] },
  { image: require("@/src/assets/premium/premium-07.png"), crop: [323, 612, 625, 1007], title: "Compare plans", cta: [333, 957, 616, 997] },
  { image: require("@/src/assets/premium/premium-08.png"), crop: [642, 612, 928, 1007], title: "No commitment. Cancel anytime.", cta: [655, 961, 916, 998] },
  { image: require("@/src/assets/premium/premium-09.png"), crop: [944, 612, 1228, 1007], title: "Frequently asked questions", cta: [954, 954, 1219, 994] },
  { image: require("@/src/assets/premium/premium-10.png"), crop: [1247, 612, 1528, 1007], title: "You're all set!", cta: [1263, 942, 1512, 984] },
];
type Rect = number[];
type Position = (rect: Rect) => ViewStyle;
export type ArtHelpers = { position: Position; scale: number; Field: (props: { rect: Rect; text: string; id: string; size?: number; bold?: boolean; color?: string; background?: string; center?: boolean }) => ReactNode; Hit: (props: { rect: Rect; id: string; label: string; onPress: () => void; selected?: boolean; children?: ReactNode }) => ReactNode };

export function PremiumArtwork({ page, busy, back, skip, next, ctaLabel, replaceCta, children }: {
  page: number; busy: boolean; back: () => void; skip: () => void; next: () => void; ctaLabel: string; replaceCta?: boolean;
  children: (helpers: ArtHelpers) => ReactNode;
}) {
  const panel = PANELS[page - 1];
  const [loaded, setLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [imageAttempt, setImageAttempt] = useState(0);
  const { width } = useWindowDimensions();
  const w = Math.min(width - 16, 400), scale = w / (panel.crop[2] - panel.crop[0]);
  const position: Position = r => ({ position: "absolute", left: (r[0] - panel.crop[0]) * scale, top: (r[1] - panel.crop[1]) * scale, width: (r[2] - r[0]) * scale, height: (r[3] - r[1]) * scale });
  const Field: ArtHelpers["Field"] = ({ rect, text, id, size = 11, bold = false, color = C.muted, background, center = false }) => <View style={[position(rect), { backgroundColor: background }]}><Text testID={id} style={{ fontSize: size * scale, lineHeight: (size + 2) * scale, fontWeight: bold ? "700" : "400", color, textAlign: center ? "center" : "left" }}>{text}</Text></View>;
  const Hit: ArtHelpers["Hit"] = ({ rect, id, label, onPress, selected, children: body }) => <Pressable testID={id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled: busy || !loaded }} disabled={busy || !loaded} onPress={onPress} style={({ pressed }) => [position(rect), s.hit, pressed && s.pressed]}>{body}</Pressable>;
  return <View testID={`premium-panel-${page}`} style={[s.panel, { width: w, height: (panel.crop[3] - panel.crop[1]) * scale }]}>
    <Image key={imageAttempt} testID={`premium-artwork-${page}`} source={panel.image} style={s.image} resizeMode="contain" accessible accessibilityLabel={panel.title} onLoad={() => { setLoaded(true); setImageError(false); }} onError={() => { setLoaded(false); setImageError(true); }} />
    {imageError && <View style={s.imageError}><Text testID="premium-image-error" style={s.imageErrorText}>Artwork couldn't load. Retry, or continue free below.</Text><Pressable testID="premium-image-retry" accessibilityRole="button" onPress={() => { setImageError(false); setImageAttempt(v => v + 1); }} style={s.imageRetry}><Text style={s.imageRetryText}>Retry artwork</Text></Pressable></View>}
    <View testID={loaded ? "premium-art-ready" : "premium-art-loading"} pointerEvents="none" style={s.loadMarker}>{!loaded && <ActivityIndicator color={C.blue} />}</View>
    {page === 1 ? <Hit rect={[256, 33, 301, 77]} id="premium-art-skip" label="Skip Premium" onPress={skip} /> : <Hit rect={[panel.crop[0], panel.crop[1], panel.crop[0] + 44, panel.crop[1] + 44]} id="premium-art-back" label="Previous Premium screen" onPress={back} />}
    {loaded && children({ position, scale, Field, Hit })}
    <Hit rect={panel.cta} id="premium-next" label={ctaLabel} onPress={next}>
      {loaded && replaceCta && <View style={s.ctaCover}><Text testID="premium-next-label" style={[s.ctaText, { fontSize: 13 * scale }]}>{ctaLabel}</Text></View>}
    </Hit>
  </View>;
}

const s = StyleSheet.create({ panel: { alignSelf: "center" }, image: { width: "100%", height: "100%" }, imageError: { position: "absolute", top: "35%", left: 20, right: 20, padding: 18, borderRadius: 16, backgroundColor: C.white, zIndex: 2 }, imageErrorText: { color: C.text, fontSize: 15, lineHeight: 22 }, imageRetry: { minHeight: 44, justifyContent: "center", alignItems: "center" }, imageRetryText: { color: C.blue, fontWeight: "700" }, loadMarker: { position: "absolute", top: "45%", alignSelf: "center", width: 1, height: 1 }, hit: { minHeight: 44, minWidth: 44, justifyContent: "center" }, pressed: { opacity: 0.65, backgroundColor: "#1677FF18" }, ctaCover: { marginHorizontal: 12, backgroundColor: "#0782FF", alignItems: "center", justifyContent: "center", paddingVertical: 3 }, ctaText: { color: C.white, fontWeight: "500", textAlign: "center" } });