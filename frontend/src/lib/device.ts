import { storage } from "@/src/utils/storage";

const DEVICE_ID_KEY = "ironlock_device_id";

function generateId(): string {
  // RFC4122-ish UUID v4 fallback (no native UUID dep).
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await storage.secureGet(DEVICE_ID_KEY, "");
  if (existing && typeof existing === "string" && existing.length > 8) {
    return existing;
  }
  const id = generateId();
  await storage.secureSet(DEVICE_ID_KEY, id);
  return id;
}

export async function getDeviceId(): Promise<string | null> {
  const v = await storage.secureGet(DEVICE_ID_KEY, "");
  return typeof v === "string" && v.length > 8 ? v : null;
}
