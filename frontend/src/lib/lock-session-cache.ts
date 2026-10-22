import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LockStatus } from "@/src/lib/api";
import { monotonicNow, type CountdownAnchor } from "@/src/lib/lock-clock";

type ActiveSession = Extract<LockStatus, { active: true }>;
type Snapshot = { version: 1; processId: string; session: ActiveSession; anchor: CountdownAnchor; clockShift: boolean };
const processId = `${Math.random()}-${monotonicNow()}`;
const prefix = "ironlock.last-verified-lock.v1.";
const memory = new Map<string, Snapshot>();
let writes: Promise<void> = Promise.resolve();

function queue(write: () => Promise<void>) {
  writes = writes.catch(() => {}).then(write);
  return writes;
}
export async function readCachedLock(deviceId: string): Promise<Snapshot | null> {
  if (memory.has(deviceId)) return memory.get(deviceId)!;
  try {
    const raw = await AsyncStorage.getItem(prefix + deviceId);
    if (!raw) return null;
    const value = JSON.parse(raw) as Snapshot;
    if (value.version !== 1 || !value.session?.active || !value.session.session_id
      || !Array.isArray(value.session.categories) || !Array.isArray(value.session.custom_block_packages)
      || !Array.isArray(value.session.whitelist_packages) || !Number.isFinite(value.anchor?.remainingSeconds)
      || !Number.isFinite(value.anchor?.monotonicMs) || !Number.isFinite(value.session.duration_seconds)) return null;
    // performance.now() belongs to one JS process. Across cold starts, resume
    // conservatively from the last verified value, NEVER from device wall time.
    if (value.processId !== processId) value.anchor = { remainingSeconds: Math.max(0, value.anchor.remainingSeconds), monotonicMs: monotonicNow() };
    value.processId = processId;
    memory.set(deviceId, value);
    return value;
  } catch { return null; }
}
export function rememberActiveLock(deviceId: string, session: ActiveSession, anchor: CountdownAnchor) {
  const previous = memory.get(deviceId);
  const value: Snapshot = { version: 1, processId, session, anchor, clockShift: previous?.session.session_id === session.session_id && previous.clockShift };
  memory.set(deviceId, value);
  return queue(() => AsyncStorage.setItem(prefix + deviceId, JSON.stringify(value)));
}
export function rememberClockShift(deviceId: string) {
  const value = memory.get(deviceId);
  if (!value) return Promise.resolve();
  value.clockShift = true;
  return queue(() => AsyncStorage.setItem(prefix + deviceId, JSON.stringify(value)));
}
export function forgetCachedLock(deviceId: string) {
  memory.delete(deviceId);
  return queue(() => AsyncStorage.removeItem(prefix + deviceId));
}