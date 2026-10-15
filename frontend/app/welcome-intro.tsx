// Preserve old links without mounting the retired welcome or a second navigator.
import { Redirect } from "expo-router";
export default function WelcomeIntro() { return <Redirect href="/onboarding-intro" />; }