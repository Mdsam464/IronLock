// Personal Trading Limits — per-day session/time state + daily-status model.
//
// Sessions are counted by the user tapping Start/End (works everywhere). Time
// in trading apps is measured from real broker-app usage on Android when the
// usage-access permission is granted (native), otherwise it falls back to the
// in-app session timer. Trade-count / loss enforcement is intentionally left
// to future broker integrations.
import AsyncStorage from "@react-native-async-storage/async-storage";

function dkey(prefix: string, d: Date = new Date()): string {
  return `ironlock.plan.${prefix}.${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export interface DailyState {
  sessionsUsed: number;
  activeStart: number; // ms epoch, 0 when no session is running
  accumMs: number; // completed session time today
}

export async function loadDailyState(): Promise<DailyState> {
  try {
    const [s, a, m] = await Promise.all([
      AsyncStorage.getItem(dkey("sessions")),
      AsyncStorage.getItem(dkey("activeStart")),
      AsyncStorage.getItem(dkey("accumMs")),
    ]);
    return { sessionsUsed: Number(s) || 0, activeStart: Number(a) || 0, accumMs: Number(m) || 0 };
  } catch {
    return { sessionsUsed: 0, activeStart: 0, accumMs: 0 };
  }
}

async function save(state: DailyState): Promise<DailyState> {
  try {
    await Promise.all([
      AsyncStorage.setItem(dkey("sessions"), String(state.sessionsUsed)),
      AsyncStorage.setItem(dkey("activeStart"), String(state.activeStart)),
      AsyncStorage.setItem(dkey("accumMs"), String(state.accumMs)),
    ]);
  } catch { /* non-fatal */ }
  return state;
}

export async function startSession(): Promise<DailyState> {
  const s = await loadDailyState();
  if (s.activeStart > 0) return s; // already running
  return save({ ...s, sessionsUsed: s.sessionsUsed + 1, activeStart: Date.now() });
}

export async function endSession(): Promise<DailyState> {
  const s = await loadDailyState();
  if (s.activeStart <= 0) return s;
  const add = Math.max(0, Date.now() - s.activeStart);
  return save({ ...s, activeStart: 0, accumMs: s.accumMs + add });
}

// Minutes spent in sessions so far today (includes a running session).
export function sessionMinutes(s: DailyState, now: number = Date.now()): number {
  const live = s.activeStart > 0 ? Math.max(0, now - s.activeStart) : 0;
  return Math.floor((s.accumMs + live) / 60000);
}

// -------- Stop-time helpers --------
export function stopTimeToday(stop: string | null, now: Date = new Date()): Date | null {
  if (!stop) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(stop);
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d;
}

export function minutesUntilStop(stop: string | null, now: Date = new Date()): number | null {
  const t = stopTimeToday(stop, now);
  if (!t) return null;
  return Math.round((t.getTime() - now.getTime()) / 60000);
}

export function formatClock(stop: string | null): string {
  const t = stopTimeToday(stop);
  if (!t) return "";
  return t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function humanMinutes(mins: number): string {
  if (mins <= 0) return "0m";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}
