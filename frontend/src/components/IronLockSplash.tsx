import React, { useEffect, useRef } from "react";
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

export default function IronLockSplash() {
  const { width, height } = useWindowDimensions();
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const rotation = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1400,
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
    pulseAnimation.start();
    return () => {
      rotation.stop();
      pulseAnimation.stop();
    };
  }, [spin, pulse]);
  const spinValue = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });
  const logoScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.025],
  });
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
        <Animated.View
          style={[
            styles.heroArea,
            {
              transform: [{ scale: logoScale }],
            },
          ]}
        >
          {/* Orbital system */}
          <Animated.View
            style={[
              styles.orbitSystem,
              {
                transform: [{ rotate: spinValue }],
              },
            ]}
          >
            <Svg
              width={width * 0.64}
              height={width * 0.42}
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
              <Circle
                cx="74"
                cy="195"
                r="12"
                fill="#247DF4"
              />
              <Circle
                cx="527"
                cy="195"
                r="12"
                fill="#247DF4"
              />
              <Circle
                cx="462"
                cy="105"
                r="11"
                fill="#247DF4"
              />
            </Svg>
          </Animated.View>
          {/* Shield */}
          <View style={styles.shieldContainer}>
            <Svg
              width={width * 0.36}
              height={width * 0.40}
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
                  M150 10
                  C115 34 78 48 43 57
                  L43 166
                  C43 235 82 282 150 318
                  C218 282 257 235 257 166
                  L257 57
                  C222 48 185 34 150 10
                  Z
                "
                fill="url(#shieldEdge)"
              />
              {/* Inner shield */}
              <Path
                d="
                  M150 30
                  C116 52 87 63 62 69
                  L62 164
                  C62 220 92 258 150 291
                  C208 258 238 220 238 164
                  L238 69
                  C213 63 184 52 150 30
                  Z
                "
                fill="url(#shieldGradient)"
              />
              {/* Shield highlight */}
              <Path
                d="
                  M150 30
                  C116 52 87 63 62 69
                  L62 110
                  C101 99 128 87 150 72
                  C172 87 199 99 238 110
                  L238 69
                  C213 63 184 52 150 30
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
          {/* Floating glass layers */}
          <View style={styles.platform}>
            <View style={styles.platformTop} />
            <View style={styles.platformBlue} />
            <View style={styles.platformMiddle} />
            <View style={styles.platformBottom} />
          </View>
        </Animated.View>
        {/* ================================================= */}
        {/* MESSAGE */}
        {/* ================================================= */}
        <View style={styles.message}>
          <Text style={styles.messageText}>
            Block distractions.
          </Text>
          <Text style={styles.messageText}>
            Build a better you.
          </Text>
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
  heroArea: {
    position: "absolute",
    top: "39%",
    width: 500,
    height: 500,
    alignItems: "center",
    justifyContent: "center",
  },
  orbitSystem: {
    position: "absolute",
    width: 500,
    height: 330,
    alignItems: "center",
    justifyContent: "center",
  },
  shieldContainer: {
    position: "absolute",
    top: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  /* ===================================================== */
  /* PLATFORM */
  /* ===================================================== */
  platform: {
    position: "absolute",
    bottom: 18,
    width: 320,
    height: 95,
    alignItems: "center",
  },
  platformTop: {
    position: "absolute",
    top: 0,
    width: 290,
    height: 46,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.90)",
    transform: [{ perspective: 400 }, { rotateX: "45deg" }],
    shadowColor: "#257EF5",
    shadowOffset: {
      width: 0,
      height: 8,
    },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 8,
  },
  platformBlue: {
    position: "absolute",
    top: 27,
    width: 315,
    height: 37,
    borderRadius: 9,
    backgroundColor: "#2392F5",
    opacity: 0.85,
  },
  platformMiddle: {
    position: "absolute",
    top: 52,
    width: 290,
    height: 35,
    borderRadius: 9,
    backgroundColor: "#D9E9FF",
  },
  platformBottom: {
    position: "absolute",
    top: 72,
    width: 270,
    height: 28,
    borderRadius: 8,
    backgroundColor: "#F1F7FF",
    shadowColor: "#7BAEF4",
    shadowOffset: {
      width: 0,
      height: 7,
    },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 5,
  },
  /* ===================================================== */
  /* MESSAGE */
  /* ===================================================== */
  message: {
    position: "absolute",
    top: "70.5%",
    alignItems: "center",
  },
  messageText: {
    fontSize: 29,
    lineHeight: 47,
    fontWeight: "400",
    color: "#435977",
    letterSpacing: 0.5,
  },
  /* ===================================================== */
  /* LOADER */
  /* ===================================================== */
  loader: {
    position: "absolute",
    bottom: "13%",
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
