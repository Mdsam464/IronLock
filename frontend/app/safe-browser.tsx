import { useRouter, Stack } from "expo-router";

import SafeBrowserScreen from "@/src/components/SafeBrowserScreen";

// Standalone variant — used when the browser is opened on top of another
// screen (e.g. from the Lock-Active screen during an active lock). Shows a
// "Done" close pill so the user can return to where they came from.
export default function SafeBrowserRoute() {
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <SafeBrowserScreen
        onClose={() => {
          if (router.canGoBack()) {
            router.back();
          } else {
            // Fallback: route back into the tabs.
            router.replace("/(tabs)");
          }
        }}
        closeLabel="DONE"
      />
    </>
  );
}
