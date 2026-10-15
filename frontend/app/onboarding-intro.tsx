import { useRouter } from "expo-router";
import IronLockOnboarding from "@/src/screens/IronLockOnboarding";
import { saveOnboarding } from "@/src/lib/onboarding-store";

export default function OnboardingIntro() {
  const router = useRouter();
  return <IronLockOnboarding
    onSignIn={() => router.push("/signin-method")}
    onPremium={() => router.push("/paywall")}
    onComplete={async () => {
      // Storage failure deliberately prevents navigation/repeating first launch.
      await saveOnboarding({ completed: true });
      router.replace("/(tabs)");
    }}
  />;
}