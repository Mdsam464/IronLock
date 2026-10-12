import React, { useEffect, useMemo, useRef } from "react";
import {
  Animated,
  Easing,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

const NAVY = "#0D1832";
const MUTED = "#52627A";

/* The "O" in IRONLOCK rendered as a ring with a padlock keyhole inside. */
function OGlyph({ height }: { height: number }) {
  return (
    <Svg width={height * 0.82} height={height} viewBox="0 0 82 100">
      {/* O ring */}
      <Ellipse cx="41" cy="50" rx="40" ry="49" fill={NAVY} />
      <Ellipse cx="41" cy="50" rx="20" ry="28" fill="#FFFFFF" />
      {/* keyhole */}
      <Circle cx="41" cy="43" r="9" fill={NAVY} />
      <Path d="M35 46 L47 46 L49.5 70 L32.5 70 Z" fill={NAVY} />
    </Svg>
  );
}

/* Open-book style base: a downward chevron (V) with a blue top tier, a
   lighter lower tier, and a soft shadow — all with rounded corners. */
function BookBase({ w }: { w: number }) {
  return (
    <Svg width={w} height={w * 0.42} viewBox="0 0 340 140">
      <Defs>
        <LinearGradient id="bookBlue" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#5AA6FF" />
          <Stop offset="1" stopColor="#1E6FEA" />
        </LinearGradient>
      </Defs>
      {/* bottom shadow chevron */}
      <Path
        d="M46 92 L170 116 L294 92 L294 100 L170 124 L46 100 Z"
        fill="#DCEAFF"
        stroke="#DCEAFF"
        strokeWidth="16"
        strokeLinejoin="round"
        opacity={0.6}
      />
      {/* lower light tier */}
      <Path
        d="M40 70 L170 98 L300 70 L300 92 L170 120 L40 92 Z"
        fill="#E9F2FF"
        stroke="#E9F2FF"
        strokeWidth="18"
        strokeLinejoin="round"
      />
      {/* upper blue tier */}
      <Path
        d="M70 36 L170 62 L270 36 L270 66 L170 92 L70 66 Z"
        fill="url(#bookBlue)"
        stroke="#2E86F6"
        strokeWidth="18"
        strokeLinejoin="round"
      />
      {/* glossy top edge */}
      <Path
        d="M70 36 L170 62 L270 36 L270 44 L170 70 L70 44 Z"
        fill="#93C2FF"
        strokeLinejoin="round"
        opacity={0.55}
      />
    </Svg>
  );
}

export default function IronLockSplash() {
  const { width, height } = useWindowDimensions();
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const orbit = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const rotation = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const orbitAnimation = Animated.loop(
      Animated.timing(orbit, {
        toValue: 1,
        duration: 3600,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const pulseAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1200,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1200,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    rotation.start();
    orbitAnimation.start();
    pulseAnimation.start();
    return () => {
      rotation.stop();
      orbitAnimation.stop();
      pulseAnimation.stop();
    };
  }, [spin, pulse, orbit]);
  const spinValue = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });
  const logoScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.025],
  });
  /*
   * Horizontal-plane orbit for the spheres. The ring stays fixed; each
   * sphere travels along a flat (wide, short) ellipse — sweeping across
   * the FRONT (bottom, larger + brighter) and the BACK (top, smaller +
   * fainter) so it reads as orbiting in a horizontal plane, not tumbling
   * vertically.
   */
  const ORBIT_STEPS = 24;
  const orbitInput = useMemo(
    () => Array.from({ length: ORBIT_STEPS + 1 }, (_, i) => i / ORBIT_STEPS),
    []
  );
  const orbitRX = width * 0.315;
  const orbitRY = width * 0.11;
  const sphereSize = Math.round(width * 0.06);
  const spheres = useMemo(() => {
    const make = (phase: number) => {
      const tx: number[] = [];
      const ty: number[] = [];
      const sc: number[] = [];
      const op: number[] = [];
      for (let i = 0; i <= ORBIT_STEPS; i++) {
        const th = 2 * Math.PI * (i / ORBIT_STEPS + phase);
        tx.push(Math.round(orbitRX * Math.cos(th) * 100) / 100);
        ty.push(Math.round(orbitRY * Math.sin(th) * 100) / 100);
        const front = (Math.sin(th) + 1) / 2; // 1 at bottom/front, 0 at top/back
        sc.push(0.58 + 0.42 * front);
        op.push(0.4 + 0.6 * front);
      }
      return { tx, ty, sc, op };
    };
    return [0, 1 / 3, 2 / 3].map(make);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);
  /*
   * The original artwork is approximately 832 x 1800.
   * Everything below scales from the device width.
   */
  const scale = Math.min(width / 832, height / 1800);
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* ================================================= */}
        {/* BACKGROUND DECORATION */}
        {/* ================================================= */}
        <View style={styles.backgroundTopCircle} />
        <View style={styles.dotGrid}>
          {[0, 1, 2].map((row) =>
            [0, 1, 2].map((column) => (
              <View
                key={`${row}-${column}`}
                style={[
                  styles.dot,
                  {
                    left: column * 34,
                    top: row * 34,
                  },
                ]}
              />
            ))
          )}
        </View>
        {/* ================================================= */}
        {/* TOP LOGO + BRAND */}
        {/* ================================================= */}
        <View
          style={[
            styles.brandArea,
            {
              transform: [{ scale }],
            },
          ]}
        >
          {/* IronLock mark */}
          <View style={styles.logoMark}>
            <View style={styles.logoBarTop} />
            <View style={styles.logoBarBottom} />
          </View>
          <View style={styles.brandRow}>
            <Text style={styles.brandName}>IRONL</Text>
            <OGlyph height={66} />
            <Text style={styles.brandName}>CK</Text>
          </View>
          <Text style={styles.tagline}>
            THE NUCLEAR DISCIPLINE ENGINE
          </Text>
        </View>
        {/* ================================================= */}
        {/* CENTER HERO */}
        {/* ================================================= */}
        <View style={styles.centerStack}>
        <Animated.View
          style={[
            styles.heroArea,
            {
              transform: [{ scale: logoScale }],
            },
          ]}
        >
          <View style={styles.shieldStack}>
          {/* Orbital rings (static — the horizontal plane the spheres travel in) */}
          <View style={styles.orbitSystem}>
            <Svg
              width={width * 0.72}
              height={width * 0.48}
              viewBox="0 0 600 390"
            >
              <Defs>
                <LinearGradient
                  id="orbitBlue"
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="1"
                >
                  <Stop
                    offset="0"
                    stopColor="#8BC0FF"
                    stopOpacity="0.25"
                  />
                  <Stop
                    offset="0.5"
                    stopColor="#227CF5"
                    stopOpacity="0.95"
                  />
                  <Stop
                    offset="1"
                    stopColor="#8AB9FF"
                    stopOpacity="0.15"
                  />
                </LinearGradient>
                <RadialGradient id="sphere" cx="35%" cy="30%" r="75%">
                  <Stop offset="0" stopColor="#9CC6FF" />
                  <Stop offset="0.5" stopColor="#3A8BF7" />
                  <Stop offset="1" stopColor="#1E62E0" />
                </RadialGradient>
              </Defs>
              <Ellipse
                cx="300"
                cy="195"
                rx="265"
                ry="105"
                fill="none"
                stroke="url(#orbitBlue)"
                strokeWidth="4"
              />
              <Ellipse
                cx="300"
                cy="195"
                rx="240"
                ry="85"
                fill="none"
                stroke="#78AEFF"
                strokeOpacity="0.32"
                strokeWidth="3"
              />
            </Svg>
          </View>
          {/* Shield */}
          <View style={styles.shieldContainer}>
            <Svg
              width={width * 0.46}
              height={width * 0.48}
              viewBox="0 0 300 330"
            >
              <Defs>
                <LinearGradient
                  id="shieldGradient"
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="1"
                >
                  <Stop
                    offset="0"
                    stopColor="#2389FF"
                  />
                  <Stop
                    offset="0.55"
                    stopColor="#146DF0"
                  />
                  <Stop
                    offset="1"
                    stopColor="#124CCF"
                  />
                </LinearGradient>
                <LinearGradient
                  id="shieldEdge"
                  x1="0"
                  y1="0"
                  x2="1"
                  y2="1"
                >
                  <Stop
                    offset="0"
                    stopColor="#63B7FF"
                  />
                  <Stop
                    offset="1"
                    stopColor="#2272F2"
                  />
                </LinearGradient>
              </Defs>
              {/* Outer shield */}
              <Path
                d="
                  M150 8
                  C112 33 72 48 33 57
                  L33 168
                  C33 238 78 286 150 322
                  C222 286 267 238 267 168
                  L267 57
                  C228 48 188 33 150 8
                  Z
                "
                fill="url(#shieldEdge)"
              />
              {/* Inner shield */}
              <Path
                d="
                  M150 28
                  C112 51 79 63 52 69
                  L52 166
                  C52 222 86 260 150 293
                  C214 260 248 222 248 166
                  L248 69
                  C221 63 188 51 150 28
                  Z
                "
                fill="url(#shieldGradient)"
              />
              {/* Shield highlight */}
              <Path
                d="
                  M150 28
                  C112 51 79 63 52 69
                  L52 112
                  C92 100 122 88 150 72
                  C178 88 208 100 248 112
                  L248 69
                  C221 63 188 51 150 28
                  Z
                "
                fill="#5DB2FF"
                opacity={0.18}
              />
              {/* Lock body */}
              <Rect
                x="101"
                y="148"
                width="98"
                height="83"
                rx="12"
                fill="#FFFFFF"
              />
              {/* Lock shackle */}
              <Path
                d="
                  M120 151
                  L120 119
                  C120 76 180 76 180 119
                  L180 151
                "
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="18"
                strokeLinecap="round"
              />
              {/* Keyhole */}
              <Circle
                cx="150"
                cy="183"
                r="12"
                fill="#1767E8"
              />
              <Path
                d="M144 187 L156 187 L158 207 L142 207 Z"
                fill="#1767E8"
              />
            </Svg>
          </View>

          {/* Orbiting spheres — horizontal plane, drawn in front of the shield */}
          <View pointerEvents="none" style={styles.orbitSpheres}>
            {spheres.map((s, idx) => {
              const translateX = orbit.interpolate({ inputRange: orbitInput, outputRange: s.tx });
              const translateY = orbit.interpolate({ inputRange: orbitInput, outputRange: s.ty });
              const scaleS = orbit.interpolate({ inputRange: orbitInput, outputRange: s.sc });
              const op = orbit.interpolate({ inputRange: orbitInput, outputRange: s.op });
              return (
                <Animated.View
                  key={idx}
                  style={[
                    styles.sphere,
                    {
                      width: sphereSize,
                      height: sphereSize,
                      borderRadius: sphereSize / 2,
                      opacity: op,
                      transform: [{ translateX }, { translateY }, { scale: scaleS }],
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.sphereHighlight,
                      {
                        width: sphereSize * 0.34,
                        height: sphereSize * 0.34,
                        borderRadius: sphereSize * 0.17,
                        top: sphereSize * 0.18,
                        left: sphereSize * 0.2,
                      },
                    ]}
                  />
                </Animated.View>
              );
            })}
          </View>
          </View>

          {/* Soft shield shadow */}
          <View style={styles.shieldShadow} />

          {/* Book base (V / open-book) directly below the shield */}
          <BookBase w={width * 0.82} />
        </Animated.View>

        {/* MESSAGE */}
        <View style={styles.message}>
          <Text style={styles.messageText}>
            Block distractions.
          </Text>
          <Text style={styles.messageText}>
            Build a better you.
          </Text>
        </View>
        </View>
        {/* ================================================= */}
        {/* LOADING INDICATOR */}
        {/* ================================================= */}
        <Animated.View
          style={[
            styles.loader,
            {
              transform: [{ rotate: spinValue }],
            },
          ]}
        >
          <Svg width={70} height={70} viewBox="0 0 70 70">
            <Circle
              cx="35"
              cy="35"
              r="27"
              fill="none"
              stroke="#E5EEF9"
              strokeWidth="7"
            />
            <Path
              d="
                M35 8
                A27 27 0 0 1 59 22
              "
              fill="none"
              stroke="#1677F2"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <Path
              d="
                M59 22
                A27 27 0 0 1 57 25
              "
              fill="none"
              stroke="#7DB2FF"
              strokeWidth="7"
              strokeLinecap="round"
            />
          </Svg>
        </Animated.View>
        {/* ================================================= */}
        {/* BOTTOM ABSTRACT WAVES */}
        {/* ================================================= */}
        <View style={styles.bottomLeftWave}>
          <Svg
            width={width * 0.55}
            height={height * 0.20}
            viewBox="0 0 450 300"
          >
            <Defs>
              <LinearGradient
                id="bottomLeft"
                x1="0"
                y1="0"
                x2="1"
                y2="1"
              >
                <Stop
                  offset="0"
                  stopColor="#E0EDFF"
                />
                <Stop
                  offset="1"
                  stopColor="#BBD8FF"
                />
              </LinearGradient>
            </Defs>
            <Path
              d="
                M0 0
                C80 45 125 105 180 170
                C225 223 286 257 450 300
                L0 300 Z
              "
              fill="url(#bottomLeft)"
            />
          </Svg>
        </View>
        <View style={styles.bottomRightWave}>
          <Svg
            width={width * 0.70}
            height={height * 0.25}
            viewBox="0 0 600 360"
          >
            <Defs>
              <LinearGradient
                id="bottomRight"
                x1="0"
                y1="0"
                x2="1"
                y2="1"
              >
                <Stop
                  offset="0"
                  stopColor="#DCEAFF"
                />
                <Stop
                  offset="1"
                  stopColor="#B6D5FF"
                />
              </LinearGradient>
            </Defs>
            <Path
              d="
                M600 0
                C490 20 435 105 370 165
                C300 230 215 247 0 360
                L600 360 Z
              "
              fill="url(#bottomRight)"
            />
            <Path
              d="
                M600 105
                C495 125 445 190 370 245
                C290 303 210 315 115 360
              "
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity="0.65"
              strokeWidth="3"
            />
          </Svg>
        </View>
      </View>
    </SafeAreaView>
  );
}
/* ========================================================= */
/* STYLES */
/* ========================================================= */
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  container: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
  },
  /* ===================================================== */
  /* BACKGROUND */
  /* ===================================================== */
  backgroundTopCircle: {
    position: "absolute",
    width: 270,
    height: 270,
    borderRadius: 135,
    backgroundColor: "#E4EFFF",
    top: -155,
    left: -105,
  },
  dotGrid: {
    position: "absolute",
    right: 42,
    top: 25,
    width: 90,
    height: 100,
  },
  dot: {
    position: "absolute",
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#8AB9FF",
  },
  /* ===================================================== */
  /* BRAND */
  /* ===================================================== */
  brandArea: {
    position: "absolute",
    top: "16%",
    width: 832,
    alignItems: "center",
  },
  logoMark: {
    width: 120,
    height: 80,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 25,
  },
  logoBarTop: {
    width: 120,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#1479F3",
    marginBottom: 14,
  },
  logoBarBottom: {
    width: 72,
    height: 17,
    borderRadius: 9,
    backgroundColor: "#518AF5",
  },
  brandName: {
    color: NAVY,
    fontSize: 76,
    lineHeight: 80,
    fontWeight: "900",
    letterSpacing: 5,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  brandO: {
    color: NAVY,
  },
  tagline: {
    marginTop: 25,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "600",
    letterSpacing: 4,
    color: MUTED,
  },
  /* ===================================================== */
  /* HERO */
  /* ===================================================== */
  centerStack: {
    position: "absolute",
    top: "36%",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  heroArea: {
    alignItems: "center",
    justifyContent: "flex-start",
  },
  shieldStack: {
    width: 300,
    height: 200,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  orbitSystem: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  orbitSpheres: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  sphere: {
    position: "absolute",
    backgroundColor: "#3A8BF7",
    shadowColor: "#1E62E0",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 5,
    elevation: 4,
  },
  sphereHighlight: {
    position: "absolute",
    backgroundColor: "#D4E6FF",
    opacity: 0.9,
  },
  shieldContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
  /* ===================================================== */
  /* SHIELD SHADOW + BOOK BASE */
  /* ===================================================== */
  shieldShadow: {
    alignSelf: "center",
    marginTop: -6,
    marginBottom: 2,
    width: 150,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#C6DBFF",
    opacity: 0.5,
  },
  platform: {
    position: "absolute",
    bottom: 10,
    width: 340,
    height: 130,
    alignItems: "center",
  },
  baseTopFace: {
    position: "absolute",
    top: 6,
    width: 208,
    height: 22,
    borderRadius: 12,
    backgroundColor: "#CFE3FF",
  },
  baseUpper: {
    position: "absolute",
    top: 14,
    width: 208,
    height: 50,
    borderRadius: 16,
    backgroundColor: "#2E86F6",
    shadowColor: "#257EF5",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 8,
  },
  baseLower: {
    position: "absolute",
    top: 48,
    width: 300,
    height: 52,
    borderRadius: 18,
    backgroundColor: "#E7F1FF",
  },
  baseShadow: {
    position: "absolute",
    top: 90,
    width: 322,
    height: 34,
    borderRadius: 18,
    backgroundColor: "#DCEAFF",
    opacity: 0.7,
  },
  /* ===================================================== */
  /* MESSAGE */
  /* ===================================================== */
  message: {
    marginTop: 16,
    alignItems: "center",
  },
  messageText: {
    fontSize: 26,
    lineHeight: 40,
    fontWeight: "400",
    color: "#435977",
    letterSpacing: 0.5,
  },
  /* ===================================================== */
  /* LOADER */
  /* ===================================================== */
  loader: {
    position: "absolute",
    bottom: "7%",
    width: 70,
    height: 70,
    alignItems: "center",
    justifyContent: "center",
  },
  /* ===================================================== */
  /* BOTTOM WAVES */
  /* ===================================================== */
  bottomLeftWave: {
    position: "absolute",
    bottom: -3,
    left: -2,
  },
  bottomRightWave: {
    position: "absolute",
    bottom: -3,
    right: -2,
  },
});
