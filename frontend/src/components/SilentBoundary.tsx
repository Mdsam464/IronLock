// SilentBoundary — a React error boundary that renders NOTHING when its
// children throw. Perfect for optional widgets like WatchAdCard: if the
// AdMob SDK misbehaves and the render throws, the user just doesn't see
// the card, the Dashboard keeps working, and Crashlytics logs the error.
//
// Prefer <ErrorBoundary> when you need to surface a user-facing "try
// again" panel; use <SilentBoundary> for genuinely non-essential UI.

import React from "react";
import { addBreadcrumb } from "@/src/lib/crash-reporter";
import { crashlyticsRecordError } from "@/src/lib/crashlytics";

interface Props {
  children: React.ReactNode;
  /** Human-readable label — logged when the boundary trips so we can
   *  correlate crashes in Crashlytics with the section that failed. */
  label: string;
}

interface State { hasError: boolean }

export class SilentBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    addBreadcrumb(`SilentBoundary[${this.props.label}] tripped`);
    try { crashlyticsRecordError(error, `SilentBoundary/${this.props.label}`); } catch { /* noop */ }
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}
