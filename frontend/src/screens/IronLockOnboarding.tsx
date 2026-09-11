/* eslint-disable react/no-unescaped-entities */
import React, { useMemo, useState } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  StatusBar,
  Image,
  Platform,
} from 'react-native';
/* -------------------------------------------------------------------------- */
/*                                  TYPES                                     */
/* -------------------------------------------------------------------------- */
type ScreenIndex = 0 | 1 | 2 | 3 | 4 | 5;
interface IronLockOnboardingProps {
  /**
   * Called when onboarding is completed or skipped.
   *
   * Connect this to your authentication/home navigation.
   */
  onComplete?: () => void;
  /**
   * Optional callback when user selects trading intent.
   */
  onTradingIntentSelected?: () => void;
  /**
   * Optional callback when the Killswitch screen is reached.
   */
  onKillswitchReady?: () => void;
}
/* -------------------------------------------------------------------------- */
/*                                  COLORS                                    */
/* -------------------------------------------------------------------------- */
const COLORS = {
  background: '#FFFFFF',
  surface: '#F6F8FC',
  surfaceBlue: '#EEF5FF',
  surfaceDark: '#101B36',
  text: '#10182D',
  textSecondary: '#536176',
  textMuted: '#96A4B8',
  blue: '#347FF1',
  blueDark: '#2169D8',
  blueLight: '#DCEAFF',
  green: '#28B878',
  greenLight: '#E5F8EF',
  red: '#E94B4B',
  redLight: '#FFF0F0',
  border: '#E2E7EF',
  white: '#FFFFFF',
};
/* -------------------------------------------------------------------------- */
/*                                  HELPERS                                   */
/* -------------------------------------------------------------------------- */
const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);
/* -------------------------------------------------------------------------- */
/*                           REUSABLE COMPONENTS                              */
/* -------------------------------------------------------------------------- */
const LogoHeader = ({
  showSkip = false,
  onSkip,
}: {
  showSkip?: boolean;
  onSkip?: () => void;
}) => {
  return (
    <View style={styles.logoHeader}>
      <View style={styles.brandContainer}>
        <Image
          source={require('../assets/ironlock-logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.brandName}>IRONLOCK</Text>
      </View>
      {showSkip && (
        <Pressable
          onPress={onSkip}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Skip onboarding"
        >
          <Text style={styles.skipTop}>Skip</Text>
        </Pressable>
      )}
    </View>
  );
};
const ProgressBar = ({
  step,
  total = 6,
}: {
  step: number;
  total?: number;
}) => {
  const progress = clamp(step / total, 0, 1);
  return (
    <View
      style={styles.progressTrack}
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: total,
        now: step,
      }}
    >
      <View
        style={[
          styles.progressFill,
          {
            width: `${progress * 100}%`,
          },
        ]}
      />
    </View>
  );
};
const PrimaryButton = ({
  title,
  onPress,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) => {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.primaryButton,
        pressed && !disabled && styles.buttonPressed,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text style={styles.primaryButtonText}>{title}</Text>
    </Pressable>
  );
};
const SecondaryButton = ({
  title,
  onPress,
}: {
  title: string;
  onPress: () => void;
}) => {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.secondaryButton,
        pressed && styles.buttonPressed,
      ]}
    >
      <Text style={styles.secondaryButtonText}>{title}</Text>
    </Pressable>
  );
};
const BottomActions = ({
  primary,
  secondary,
  onPrimary,
  onSecondary,
}: {
  primary: string;
  secondary?: string;
  onPrimary: () => void;
  onSecondary?: () => void;
}) => {
  return (
    <View style={styles.bottomActions}>
      <PrimaryButton title={primary} onPress={onPrimary} />
      {secondary && onSecondary && (
        <SecondaryButton
          title={secondary}
          onPress={onSecondary}
        />
      )}
    </View>
  );
};
const IconBox = ({
  icon,
  tone = 'blue',
}: {
  icon: string;
  tone?: 'blue' | 'red' | 'green' | 'dark';
}) => {
  const background =
    tone === 'red'
      ? COLORS.redLight
      : tone === 'green'
      ? COLORS.greenLight
      : tone === 'dark'
      ? '#202C49'
      : COLORS.blueLight;
  const color =
    tone === 'red'
      ? COLORS.red
      : tone === 'green'
      ? COLORS.green
      : COLORS.blue;
  return (
    <View style={[styles.iconBox, { backgroundColor: background }]}>
      <Text style={[styles.iconText, { color }]}>{icon}</Text>
    </View>
  );
};
const SectionEyebrow = ({ children }: { children: string }) => (
  <Text style={styles.eyebrow}>{children}</Text>
);
const FeatureRow = ({
  icon,
  title,
  description,
}: {
  icon: string;
  title: string;
  description: string;
}) => {
  return (
    <View style={styles.featureRow}>
      <View style={styles.featureIcon}>
        <Text style={styles.featureIconText}>{icon}</Text>
      </View>
      <View style={styles.featureContent}>
        <Text style={styles.featureTitle}>{title}</Text>
        <Text style={styles.featureDescription}>
          {description}
        </Text>
      </View>
    </View>
  );
};
/* -------------------------------------------------------------------------- */
/*                              SCREEN 1                                      */
/* -------------------------------------------------------------------------- */
const WelcomeScreen = ({
  onContinue,
  onSkip,
}: {
  onContinue: () => void;
  onSkip: () => void;
}) => {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <LogoHeader showSkip onSkip={onSkip} />
        <ScrollView
          contentContainerStyle={styles.welcomeContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.heroLogoContainer}>
            <Image
              source={require('../assets/ironlock-logo.png')}
              style={styles.heroLogo}
              resizeMode="contain"
            />
          </View>
          <SectionEyebrow>TRADE WITH A CLEAR HEAD</SectionEyebrow>
          <Text style={styles.heroTitle}>
            Stop emotional trades
            {'\n'}
            before they happen.
          </Text>
          <Text style={styles.heroDescription}>
            IronLock helps traders create distance between
            the impulse to trade and the decision to trade.
          </Text>
          <View style={styles.promiseCard}>
            <View style={styles.promiseIcon}>
              <Text style={styles.promiseIconText}>✓</Text>
            </View>
            <View style={styles.promiseContent}>
              <Text style={styles.promiseTitle}>
                Your discipline, enforced.
              </Text>
              <Text style={styles.promiseText}>
                Lock distracting trading apps and websites
                when your rules say you should stop.
              </Text>
            </View>
          </View>
          <View style={styles.trustRow}>
            <Text style={styles.trustItem}>Private</Text>
            <Text style={styles.trustDot}>•</Text>
            <Text style={styles.trustItem}>No judgment</Text>
            <Text style={styles.trustDot}>•</Text>
            <Text style={styles.trustItem}>Built for traders</Text>
          </View>
        </ScrollView>
        <View style={styles.bottomContainer}>
          <PrimaryButton
            title="CONTINUE"
            onPress={onContinue}
          />
          <Text style={styles.bottomHint}>
            You can continue as a guest.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
};
/* -------------------------------------------------------------------------- */
/*                              SCREEN 2                                      */
/* -------------------------------------------------------------------------- */
const TradingIntentScreen = ({
  onContinue,
  onSkip,
}: {
  onContinue: () => void;
  onSkip: () => void;
}) => {
  const [selected, setSelected] = useState<string | null>(null);
  const options = [
    {
      id: 'emotional',
      icon: '↗',
      title: 'I trade on emotion',
      description:
        'Revenge trades, FOMO and impulsive entries are costing me.',
    },
    {
      id: 'discipline',
      icon: '◎',
      title: 'I want stronger discipline',
      description:
        'I know my rules. I need help actually following them.',
    },
    {
      id: 'focus',
      icon: '◌',
      title: 'I want fewer distractions',
      description:
        'I want trading apps and charts out of reach when I should be focused elsewhere.',
    },
  ];
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <View style={styles.topProgressArea}>
          <ProgressBar step={1} />
        </View>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <SectionEyebrow>LET'S MAKE THIS PERSONAL</SectionEyebrow>
          <Text style={styles.screenTitle}>
            What brings you here?
          </Text>
          <Text style={styles.screenDescription}>
            Pick the one that feels most familiar. We'll
            tailor IronLock around it.
          </Text>
          <View style={styles.intentList}>
            {options.map(option => {
              const isSelected = selected === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setSelected(option.id)}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected: isSelected,
                  }}
                  style={[
                    styles.intentCard,
                    isSelected && styles.intentCardSelected,
                  ]}
                >
                  <IconBox
                    icon={option.icon}
                    tone={isSelected ? 'blue' : 'dark'}
                  />
                  <View style={styles.intentText}>
                    <Text style={styles.intentTitle}>
                      {option.title}
                    </Text>
                    <Text style={styles.intentDescription}>
                      {option.description}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.radio,
                      isSelected && styles.radioSelected,
                    ]}
                  >
                    {isSelected && (
                      <View style={styles.radioDot} />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.reassurance}>
            <Text style={styles.reassuranceText}>
              You can change this later. No setup commitment yet.
            </Text>
          </View>
        </ScrollView>
        <View style={styles.bottomContainer}>
          <PrimaryButton
            title="SHOW ME HOW"
            onPress={onContinue}
            disabled={!selected}
          />
          <Pressable
            onPress={onSkip}
            style={styles.skipBottom}
          >
            <Text style={styles.skipBottomText}>
              Skip for now
            </Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
};
/* -------------------------------------------------------------------------- */
/*                              SCREEN 3                                      */
/* -------------------------------------------------------------------------- */
const EmotionalTradingScreen = ({
  onContinue,
  onSkip,
}: {
  onContinue: () => void;
  onSkip: () => void;
}) => {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <View style={styles.topProgressArea}>
          <ProgressBar step={2} />
        </View>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.warningHero}>
            <View style={styles.warningCircle}>
              <Text style={styles.warningSymbol}>!</Text>
            </View>
          </View>
          <SectionEyebrow>THE REAL PROBLEM</SectionEyebrow>
          <Text style={styles.bigRedText}>
            One emotional trade
          </Text>
          <Text style={styles.screenTitle}>
            can undo hours of discipline.
          </Text>
          <Text style={styles.bodyLarge}>
            The dangerous moment isn't always when you lose.
            It's the moment after the loss — when your brain
            wants to win the money back immediately.
          </Text>
          <View style={styles.emotionCard}>
            <Text style={styles.emotionTitle}>
              The emotional trading loop
            </Text>
            <View style={styles.loopRow}>
              <View style={styles.loopStep}>
                <Text style={styles.loopNumber}>01</Text>
                <Text style={styles.loopText}>Loss</Text>
              </View>
              <Text style={styles.loopArrow}>→</Text>
              <View style={styles.loopStep}>
                <Text style={styles.loopNumber}>02</Text>
                <Text style={styles.loopText}>Frustration</Text>
              </View>
              <Text style={styles.loopArrow}>→</Text>
              <View style={styles.loopStep}>
                <Text style={styles.loopNumber}>03</Text>
                <Text style={styles.loopText}>Revenge</Text>
              </View>
            </View>
            <View style={styles.loopDivider} />
            <Text style={styles.loopBottom}>
              More trades → less patience → bigger mistakes.
            </Text>
          </View>
          <View style={styles.ahaCard}>
            <View style={styles.ahaBadge}>
              <Text style={styles.ahaBadgeText}>THE IRONLOCK IDEA</Text>
            </View>
            <Text style={styles.ahaTitle}>
              Don't rely on willpower.
              {'\n'}
              Remove the decision.
            </Text>
            <Text style={styles.ahaDescription}>
              When your trading window ends, IronLock's
              Killswitch can lock your trading apps and websites.
              The emotional decision disappears before it becomes
              a trade.
            </Text>
          </View>
        </ScrollView>
        <BottomActions
          primary="THAT MAKES SENSE"
          secondary="SKIP"
          onPrimary={onContinue}
          onSecondary={onSkip}
        />
      </View>
    </SafeAreaView>
  );
};
/* -------------------------------------------------------------------------- */
/*                              SCREEN 4                                      */
/* -------------------------------------------------------------------------- */
const OvertradingScreen = ({
  onContinue,
  onSkip,
}: {
  onContinue: () => void;
  onSkip: () => void;
}) => {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <View style={styles.topProgressArea}>
          <ProgressBar step={3} />
        </View>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <SectionEyebrow>THE HIDDEN COST</SectionEyebrow>
          <Text style={styles.bigBlueText}>
            More trades
          </Text>
          <Text style={styles.screenTitle}>
            don't necessarily mean
            {'\n'}
            better trading.
          </Text>
          <Text style={styles.bodyLarge}>
            When emotions take control, traders often respond
            to the last trade instead of following the original
            plan.
          </Text>
          <View style={styles.compareCard}>
            <View style={styles.compareHeader}>
              <Text style={styles.compareHeaderText}>
                EMOTIONAL MODE
              </Text>
              <Text style={styles.compareHeaderText}>
                DISCIPLINED MODE
              </Text>
            </View>
            <View style={styles.compareValues}>
              <View style={styles.compareColumn}>
                <Text style={styles.compareIcon}>×</Text>
                <Text style={styles.compareTitle}>
                  React
                </Text>
                <Text style={styles.compareDescription}>
                  Trade the feeling
                </Text>
              </View>
              <View style={styles.compareArrow}>
                <Text>→</Text>
              </View>
              <View style={styles.compareColumn}>
                <Text
                  style={[
                    styles.compareIcon,
                    { color: COLORS.green },
                  ]}
                >
                  ✓
                </Text>
                <Text style={styles.compareTitle}>
                  Follow
                </Text>
                <Text style={styles.compareDescription}>
                  Trade the plan
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.costList}>
            <FeatureRow
              icon="↗"
              title="FOMO"
              description="Chasing a move because you feel you're missing out."
            />
            <FeatureRow
              icon="!"
              title="Revenge trading"
              description="Trying to immediately recover a previous loss."
            />
            <FeatureRow
              icon="◷"
              title="After-hours checking"
              description="Keeping the brain in trading mode long after the session ends."
            />
            <FeatureRow
              icon="∞"
              title="Overtrading"
              description="Taking another position simply because you can."
            />
          </View>
          <View style={styles.insightCard}>
            <Text style={styles.insightLabel}>
              THE SHIFT
            </Text>
            <Text style={styles.insightText}>
              Discipline becomes easier when the impulsive
              choice isn't available.
            </Text>
          </View>
        </ScrollView>
        <BottomActions
          primary="SHOW ME THE KILLSWITCH"
          secondary="SKIP"
          onPrimary={onContinue}
          onSecondary={onSkip}
        />
      </View>
    </SafeAreaView>
  );
};
/* -------------------------------------------------------------------------- */
/*                              SCREEN 5                                      */
/* -------------------------------------------------------------------------- */
const KillswitchScreen = ({
  onContinue,
  onSkip,
}: {
  onContinue: () => void;
  onSkip: () => void;
}) => {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <View style={styles.topProgressArea}>
          <ProgressBar step={4} />
        </View>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.killswitchHero}>
            <View style={styles.killswitchIconOuter}>
              <View style={styles.killswitchIconInner}>
                <Text style={styles.killswitchIcon}>⚡</Text>
              </View>
            </View>
          </View>
          <SectionEyebrow>YOUR EMOTIONAL TRADING GUARDRAIL</SectionEyebrow>
          <Text style={styles.screenTitle}>
            Meet the Killswitch.
          </Text>
          <Text style={styles.bodyLarge}>
            When you know you shouldn't trade, IronLock can
            make sure you don't.
          </Text>
          <View style={styles.killswitchCard}>
            <Text style={styles.killswitchCardTitle}>
              YOU SET THE RULE
            </Text>
            <View style={styles.ruleRow}>
              <View style={styles.ruleIcon}>
                <Text>◷</Text>
              </View>
              <View>
                <Text style={styles.ruleTitle}>
                  Trading ends at 4:00 PM
                </Text>
                <Text style={styles.ruleDescription}>
                  Your chosen market window
                </Text>
              </View>
            </View>
            <View style={styles.ruleConnector} />
            <Text style={styles.killswitchCardTitle}>
              IRONLOCK ENFORCES IT
            </Text>
            <View style={styles.ruleRow}>
              <View
                style={[
                  styles.ruleIcon,
                  { backgroundColor: COLORS.greenLight },
                ]}
              >
                <Text style={{ color: COLORS.green }}>✓</Text>
              </View>
              <View>
                <Text style={styles.ruleTitle}>
                  Trading apps locked
                </Text>
                <Text style={styles.ruleDescription}>
                  Broker + charts + selected websites
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.ahaCard}>
            <View style={styles.ahaBadge}>
              <Text style={styles.ahaBadgeText}>
                THE AHA MOMENT
              </Text>
            </View>
            <Text style={styles.ahaTitle}>
              You don't need more discipline.
              {'\n'}
              You need fewer chances to break it.
            </Text>
            <Text style={styles.ahaDescription}>
              Killswitch helps prevent emotional trading by
              putting a hard boundary between you and the
              apps you know can trigger an impulse.
            </Text>
          </View>
          <View style={styles.featureList}>
            <FeatureRow
              icon="◷"
              title="Market-hours lock"
              description="Automatically block trading outside your chosen window."
            />
            <FeatureRow
              icon="⚡"
              title="Killswitch"
              description="Cut off access when your trading rule says stop."
            />
            <FeatureRow
              icon="▣"
              title="App + website blocking"
              description="Protect both broker apps and trading websites."
            />
          </View>
        </ScrollView>
        <BottomActions
          primary="THIS IS WHAT I NEED"
          secondary="SKIP"
          onPrimary={onContinue}
          onSecondary={onSkip}
        />
      </View>
    </SafeAreaView>
  );
};
/* -------------------------------------------------------------------------- */
/*                              SCREEN 6                                      */
/* -------------------------------------------------------------------------- */
const LockActivatedScreen = ({
  onComplete,
}: {
  onComplete: () => void;
}) => {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.screen}>
        <View style={styles.topProgressArea}>
          <ProgressBar step={6} />
        </View>
        <ScrollView
          contentContainerStyle={styles.lockContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.lockStatus}>
            <View style={styles.lockPulse}>
              <Text style={styles.lockIcon}>🔒</Text>
            </View>
            <View style={styles.activePill}>
              <View style={styles.activeDot} />
              <Text style={styles.activeText}>
                IRONLOCK READY
              </Text>
            </View>
          </View>
          <SectionEyebrow>ONE LAST THING</SectionEyebrow>
          <Text style={styles.lockTitle}>
            Make the decision
            {'\n'}
            before the emotion.
          </Text>
          <Text style={styles.lockDescription}>
            Your future self shouldn't have to negotiate
            with your current impulse.
          </Text>
          <View style={styles.commitmentCard}>
            <Text style={styles.commitmentQuote}>
              “When I should stop,
              {'\n'}
              I want IronLock to stop me.”
            </Text>
            <View style={styles.commitmentDivider} />
            <View style={styles.commitmentRow}>
              <View style={styles.checkCircle}>
                <Text style={styles.checkText}>✓</Text>
              </View>
              <Text style={styles.commitmentText}>
                Block trading apps
              </Text>
            </View>
            <View style={styles.commitmentRow}>
              <View style={styles.checkCircle}>
                <Text style={styles.checkText}>✓</Text>
              </View>
              <Text style={styles.commitmentText}>
                Block trading websites
              </Text>
            </View>
            <View style={styles.commitmentRow}>
              <View style={styles.checkCircle}>
                <Text style={styles.checkText}>✓</Text>
              </View>
              <Text style={styles.commitmentText}>
                Prevent emotional trading
              </Text>
            </View>
          </View>
          <View style={styles.finalInsight}>
            <Text style={styles.finalInsightIcon}>🛡</Text>
            <View style={styles.finalInsightContent}>
              <Text style={styles.finalInsightTitle}>
                Your edge is staying out.
              </Text>
              <Text style={styles.finalInsightText}>
                IronLock protects the moments when your
                trading plan matters most.
              </Text>
            </View>
          </View>
        </ScrollView>
        <View style={styles.bottomContainer}>
          <PrimaryButton
            title="SET UP MY KILLSWITCH"
            onPress={onComplete}
          />
          <Text style={styles.bottomHint}>
            You can change your rules later.
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
};
/* -------------------------------------------------------------------------- */
/*                         MAIN ONBOARDING CONTROLLER                         */
/* -------------------------------------------------------------------------- */
const IronLockOnboarding: React.FC<
  IronLockOnboardingProps
> = ({
  onComplete,
  onTradingIntentSelected,
  onKillswitchReady,
}) => {
  const [screen, setScreen] = useState<ScreenIndex>(0);
  const next = () => {
    setScreen(current =>
      current < 5
        ? ((current + 1) as ScreenIndex)
        : current,
    );
  };
  const skip = () => {
    onComplete?.();
  };
  const handleTradingIntent = () => {
    onTradingIntentSelected?.();
    next();
  };
  const handleKillswitch = () => {
    onKillswitchReady?.();
    next();
  };
  const renderScreen = useMemo(() => {
    switch (screen) {
      case 0:
        return (
          <WelcomeScreen
            onContinue={next}
            onSkip={skip}
          />
        );
      case 1:
        return (
          <TradingIntentScreen
            onContinue={handleTradingIntent}
            onSkip={skip}
          />
        );
      case 2:
        return (
          <EmotionalTradingScreen
            onContinue={next}
            onSkip={skip}
          />
        );
      case 3:
        return (
          <OvertradingScreen
            onContinue={handleKillswitch}
            onSkip={skip}
          />
        );
      case 4:
        return (
          <KillswitchScreen
            onContinue={next}
            onSkip={skip}
          />
        );
      case 5:
        return (
          <LockActivatedScreen
            onComplete={onComplete ?? (() => {})}
          />
        );
      default:
        return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
  return (
    <>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={COLORS.background}
      />
      {renderScreen}
    </>
  );
};
export default IronLockOnboarding;
/* -------------------------------------------------------------------------- */
/*                                  STYLES                                    */
/* -------------------------------------------------------------------------- */
const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  /* ------------------------------- HEADER -------------------------------- */
  logoHeader: {
    height: 76,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    width: 38,
    height: 38,
    marginRight: 10,
  },
  brandName: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 3,
  },
  skipTop: {
    color: COLORS.textSecondary,
    fontSize: 16,
    fontWeight: '700',
  },
  /* ----------------------------- PROGRESS -------------------------------- */
  topProgressArea: {
    paddingHorizontal: 24,
    paddingTop: 10,
    paddingBottom: 12,
  },
  progressTrack: {
    height: 6,
    width: '100%',
    borderRadius: 100,
    backgroundColor: COLORS.blueLight,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 100,
    backgroundColor: COLORS.blue,
  },
  /* ------------------------------- HERO ---------------------------------- */
  welcomeContent: {
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 30,
  },
  heroLogoContainer: {
    width: 92,
    height: 92,
    borderRadius: 28,
    overflow: 'hidden',
    marginBottom: 34,
  },
  heroLogo: {
    width: '100%',
    height: '100%',
  },
  eyebrow: {
    color: COLORS.textMuted,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 3,
    marginBottom: 16,
  },
  heroTitle: {
    color: COLORS.text,
    fontSize: 39,
    lineHeight: 45,
    fontWeight: '800',
    letterSpacing: -1.2,
    marginBottom: 18,
  },
  heroDescription: {
    color: COLORS.textSecondary,
    fontSize: 19,
    lineHeight: 28,
    marginBottom: 28,
  },
  /* ----------------------------- STANDARD -------------------------------- */
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 160,
  },
  screenTitle: {
    color: COLORS.text,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '800',
    letterSpacing: -0.8,
    marginBottom: 16,
  },
  screenDescription: {
    color: COLORS.textSecondary,
    fontSize: 18,
    lineHeight: 27,
    marginBottom: 30,
  },
  bodyLarge: {
    color: COLORS.textSecondary,
    fontSize: 18,
    lineHeight: 28,
    marginBottom: 26,
  },
  /* ------------------------------ CARDS ---------------------------------- */
  promiseCard: {
    flexDirection: 'row',
    padding: 20,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceBlue,
    borderWidth: 1,
    borderColor: '#D5E5FC',
    marginBottom: 28,
  },
  promiseIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.blue,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  promiseIconText: {
    color: COLORS.white,
    fontSize: 21,
    fontWeight: '800',
  },
  promiseContent: {
    flex: 1,
  },
  promiseTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 5,
  },
  promiseText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 21,
  },
  intentList: {
    gap: 14,
  },
  intentCard: {
    minHeight: 120,
    padding: 18,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    flexDirection: 'row',
    alignItems: 'center',
  },
  intentCardSelected: {
    borderColor: COLORS.blue,
    backgroundColor: COLORS.surfaceBlue,
  },
  intentText: {
    flex: 1,
    marginHorizontal: 14,
  },
  intentTitle: {
    color: COLORS.text,
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '800',
    marginBottom: 5,
  },
  intentDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  iconBox: {
    width: 52,
    height: 52,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: {
    fontSize: 27,
    fontWeight: '700',
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#B7C2D2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: {
    borderColor: COLORS.blue,
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.blue,
  },
  /* ------------------------------ WARNING -------------------------------- */
  warningHero: {
    marginBottom: 28,
  },
  warningCircle: {
    width: 82,
    height: 82,
    borderRadius: 26,
    backgroundColor: COLORS.redLight,
    borderWidth: 1,
    borderColor: '#FFD1D1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningSymbol: {
    color: COLORS.red,
    fontSize: 46,
    fontWeight: '900',
  },
  bigRedText: {
    color: COLORS.red,
    fontSize: 39,
    lineHeight: 44,
    fontWeight: '900',
    letterSpacing: -1,
    marginBottom: 4,
  },
  bigBlueText: {
    color: COLORS.blue,
    fontSize: 42,
    lineHeight: 48,
    fontWeight: '900',
    letterSpacing: -1.2,
    marginBottom: 4,
  },
  emotionCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    marginBottom: 18,
  },
  emotionTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 22,
  },
  loopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  loopStep: {
    alignItems: 'center',
    flex: 1,
  },
  loopNumber: {
    color: COLORS.red,
    fontSize: 12,
    fontWeight: '900',
    marginBottom: 5,
  },
  loopText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  loopArrow: {
    color: COLORS.textMuted,
    fontSize: 20,
  },
  loopDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 18,
  },
  loopBottom: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  /* ------------------------------- AHA ----------------------------------- */
  ahaCard: {
    backgroundColor: COLORS.surfaceBlue,
    borderWidth: 1,
    borderColor: '#BBD4F8',
    borderRadius: 24,
    padding: 22,
    marginBottom: 22,
  },
  ahaBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.blue,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 14,
  },
  ahaBadgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  ahaTitle: {
    color: COLORS.text,
    fontSize: 23,
    lineHeight: 29,
    fontWeight: '800',
    marginBottom: 12,
  },
  ahaDescription: {
    color: COLORS.textSecondary,
    fontSize: 15,
    lineHeight: 23,
  },
  /* ---------------------------- COMPARISON ------------------------------- */
  compareCard: {
    borderRadius: 24,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    marginBottom: 24,
  },
  compareHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  compareHeaderText: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  compareValues: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  compareColumn: {
    flex: 1,
    alignItems: 'center',
  },
  compareIcon: {
    color: COLORS.red,
    fontSize: 30,
    fontWeight: '900',
    marginBottom: 6,
  },
  compareTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 3,
  },
  compareDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  compareArrow: {
    width: 42,
    alignItems: 'center',
  },
  costList: {
    gap: 4,
    marginBottom: 20,
  },
  featureRow: {
    flexDirection: 'row',
    paddingVertical: 13,
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceBlue,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  featureIconText: {
    color: COLORS.blue,
    fontSize: 18,
    fontWeight: '800',
  },
  featureContent: {
    flex: 1,
  },
  featureTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 3,
  },
  featureDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  insightCard: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.blue,
    paddingLeft: 16,
    marginTop: 6,
  },
  insightLabel: {
    color: COLORS.blue,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 2,
    marginBottom: 6,
  },
  insightText: {
    color: COLORS.text,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  /* --------------------------- KILLSWITCH -------------------------------- */
  killswitchHero: {
    alignItems: 'center',
    marginBottom: 30,
  },
  killswitchIconOuter: {
    width: 100,
    height: 100,
    borderRadius: 32,
    backgroundColor: COLORS.surfaceBlue,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#C8DCF9',
  },
  killswitchIconInner: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: COLORS.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  killswitchIcon: {
    fontSize: 31,
    color: COLORS.white,
  },
  killswitchCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 24,
    padding: 22,
    marginBottom: 20,
  },
  killswitchCardTitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 2,
    marginBottom: 14,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ruleIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.blueLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  ruleTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 3,
  },
  ruleDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  ruleConnector: {
    height: 28,
    width: 1,
    backgroundColor: COLORS.border,
    marginLeft: 22,
    marginVertical: 8,
  },
  featureList: {
    marginTop: 3,
  },
  /* ------------------------------ LOCK ----------------------------------- */
  lockContent: {
    paddingHorizontal: 24,
    paddingTop: 35,
    paddingBottom: 170,
  },
  lockStatus: {
    alignItems: 'center',
    marginBottom: 34,
  },
  lockPulse: {
    width: 116,
    height: 116,
    borderRadius: 58,
    backgroundColor: COLORS.surfaceBlue,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#C7DCF9',
  },
  lockIcon: {
    fontSize: 48,
  },
  activePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 100,
    backgroundColor: COLORS.greenLight,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.green,
    marginRight: 7,
  },
  activeText: {
    color: COLORS.green,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  lockTitle: {
    color: COLORS.text,
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '900',
    letterSpacing: -1.2,
    marginBottom: 16,
  },
  lockDescription: {
    color: COLORS.textSecondary,
    fontSize: 18,
    lineHeight: 27,
    marginBottom: 28,
  },
  commitmentCard: {
    backgroundColor: COLORS.surfaceDark,
    borderRadius: 26,
    padding: 24,
    marginBottom: 18,
  },
  commitmentQuote: {
    color: COLORS.white,
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '700',
    marginBottom: 22,
  },
  commitmentDivider: {
    height: 1,
    backgroundColor: '#2C3854',
    marginBottom: 14,
  },
  commitmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 7,
  },
  checkCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
  },
  commitmentText: {
    color: '#E9EEF8',
    fontSize: 15,
    fontWeight: '600',
  },
  finalInsight: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceBlue,
    borderRadius: 22,
    padding: 18,
  },
  finalInsightIcon: {
    fontSize: 28,
    marginRight: 13,
  },
  finalInsightContent: {
    flex: 1,
  },
  finalInsightTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
  },
  finalInsightText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  /* ------------------------------ FOOTER --------------------------------- */
  bottomContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 18 : 14,
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderTopWidth: 1,
    borderTopColor: '#F0F2F6',
  },
  bottomActions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 18 : 14,
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderTopWidth: 1,
    borderTopColor: '#F0F2F6',
  },
  primaryButton: {
    height: 58,
    borderRadius: 30,
    backgroundColor: COLORS.blue,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.blue,
    shadowOffset: {
      width: 0,
      height: 7,
    },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 5,
  },
  primaryButtonText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1.4,
  },
  secondaryButton: {
    height: 54,
    borderRadius: 28,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 9,
  },
  secondaryButtonText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
  },
  buttonPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.9,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  bottomHint: {
    textAlign: 'center',
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 10,
  },
  skipBottom: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  skipBottomText: {
    color: COLORS.textMuted,
    fontSize: 14,
    fontWeight: '700',
  },
  reassurance: {
    alignItems: 'center',
    marginTop: 22,
  },
  reassuranceText: {
    color: COLORS.textMuted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  trustRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  trustItem: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  trustDot: {
    color: COLORS.textMuted,
    marginHorizontal: 9,
  },
});
