import { useRouter } from "expo-router";
import IronLockOnboarding from "@/src/screens/IronLockOnboarding";
export default function SetupRules() {
  const router = useRouter();
  return <IronLockOnboarding editOnly onComplete={async () => { router.replace("/(tabs)/settings"); }} onSignIn={() => router.push("/signin-method")} onPremium={() => router.push("/paywall")} />;
}