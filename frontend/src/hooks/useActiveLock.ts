import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, type LockStatus } from "@/src/lib/api";
import { getOrCreateDeviceId } from "@/src/lib/device";
import { clockChanged, lockProgress, monotonicNow, remainingAt, type ClockSample, type CountdownAnchor } from "@/src/lib/lock-clock";
import { forgetCachedLock, readCachedLock, rememberActiveLock, rememberClockShift } from "@/src/lib/lock-session-cache";

export type ActiveSession = Extract<LockStatus, { active: true }>;

export function useActiveLock(onInactive: (deviceId: string, completed: boolean, sessionId?: string) => Promise<void>) {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(true);
  const [clockShift, setClockShift] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [quote, setQuote] = useState("Stay the course. The lock holds. So do you.");
  const anchor = useRef<CountdownAnchor | null>(null);
  const previousClock = useRef<ClockSample | null>(null);
  const foreground = useRef(AppState.currentState !== "background");
  const alive = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const sessionId = useRef<string | null>(null);
  const deviceId = useRef<string | null>(null);
  const completed = useRef(false);
  const busy = useRef(false);
  const lastZeroPoll = useRef(0);
  const onInactiveRef = useRef(onInactive);
  onInactiveRef.current = onInactive;

  const refresh = useCallback(async () => {
    if (busy.current || completed.current || !alive.current) return;
    busy.current = true; setSyncing(true);
    const abort = new AbortController(); controller.current = abort;
    const timeout = setTimeout(() => abort.abort(), 15000);
    try {
      const id = await getOrCreateDeviceId();
      deviceId.current = id;
      if (!sessionId.current) {
        const cached = await readCachedLock(id);
        if (!alive.current) return;
        if (cached) {
          sessionId.current = cached.session.session_id;
          anchor.current = cached.anchor;
          setSession(cached.session); setRemaining(remainingAt(cached.anchor, monotonicNow()));
          setClockShift(cached.clockShift);
          setError("Showing the last verified lock. The countdown is provisional until the server reconnects.");
        }
      }
      const status = await api.lockStatus(id, abort.signal);
      if (!alive.current) return;
      setError("");
      if (!status.active) {
        completed.current = true; setFinishing(true);
        await forgetCachedLock(id).catch(() => {});
        await onInactiveRef.current(id, !!sessionId.current || !!status.just_completed, sessionId.current ?? undefined);
        return;
      }
      if (sessionId.current !== status.session_id) setClockShift(false);
      sessionId.current = status.session_id;
      // Every new response gets its own elapsed-time anchor. Old ticks never subtract twice.
      const now = monotonicNow();
      anchor.current = { remainingSeconds: Math.max(0, status.remaining_seconds), monotonicMs: now };
      previousClock.current = { monotonicMs: now, wallMs: Date.now() };
      setSession(status); setRemaining(status.remaining_seconds);
      void rememberActiveLock(id, status, anchor.current).catch(() => {});
    } catch {
      if (alive.current) setError(sessionId.current
        ? "Offline: showing the last verified countdown. Reconnect to confirm the lock status."
        : "Could not contact the server to verify your lock status. Please retry.");
    } finally {
      clearTimeout(timeout); busy.current = false;
      if (alive.current) setSyncing(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    const tick = setInterval(() => {
      const now = monotonicNow();
      const current = { monotonicMs: now, wallMs: Date.now() };
      if (foreground.current && previousClock.current && clockChanged(previousClock.current, current)) {
        setClockShift(true); void refresh();
        if (deviceId.current) void rememberClockShift(deviceId.current).catch(() => {});
      }
      previousClock.current = current;
      if (!anchor.current || completed.current) return;
      const left = remainingAt(anchor.current, now); setRemaining(left);
      // At zero, wait for the server. An unavailable server cannot unlock the device.
      if (left === 0 && now - lastZeroPoll.current >= 5000) { lastZeroPoll.current = now; void refresh(); }
    }, 1000);
    const poll = setInterval(() => { void refresh(); }, 30000);
    const fetchQuote = async () => { try { const result = await api.randomQuote(); if (alive.current && result.quote) setQuote(result.quote); } catch { /* keep last quote */ } };
    void fetchQuote();
    const quotePoll = setInterval(fetchQuote, 60000);
    const appState = AppState.addEventListener("change", state => {
      foreground.current = state === "active";
      previousClock.current = { monotonicMs: monotonicNow(), wallMs: Date.now() };
      if (state === "active") void refresh();
    });
    return () => { alive.current = false; controller.current?.abort(); clearInterval(tick); clearInterval(poll); clearInterval(quotePoll); appState.remove(); };
  }, [refresh]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  return { session, remaining, progress: lockProgress(remaining, session?.duration_seconds ?? 0), error, syncing, clockShift, finishing, quote, refresh };
}