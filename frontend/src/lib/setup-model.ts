export type Goal = "trading" | "study" | "productivity" | "adult";
export type FocusGoal = Exclude<Goal, "trading">;
export type WebsiteCategory = "social_media" | "entertainment" | "news" | "adult";
export type FocusRules = { blockedApps: string[]; blockedWebsites: WebsiteCategory[]; sessionMinutes: number; breakMinutes: number };
export type Setup = {
  version: 1; primaryGoal: Goal; additionalGoals: Goal[]; tradingApps: string[];
  dailyTradeLimit: number; cooldownMinutes: number;
  tradingHours: { openHour: number; openMinute: number; closeHour: number; closeMinute: number; includeWeekends: boolean };
  focusRules: Record<FocusGoal, FocusRules>; lockMinutes: 30 | 60 | 120 | 240;
};
export const GOAL_LABELS: Record<Goal, string> = { trading: "Trading discipline", study: "Study focus", productivity: "Productivity", adult: "Adult content protection" };
export const WEBSITE_LABELS: Record<WebsiteCategory, string> = { social_media: "Social media", entertainment: "Entertainment", news: "News", adult: "Adult websites" };
export const TRADING_APPS = [
  { id: "com.robinhood.android", name: "Robinhood", domains: ["robinhood.com"] },
  { id: "com.zerodha.kite3", name: "Zerodha Kite", domains: ["zerodha.com"] },
  { id: "com.nextbillion.groww", name: "Groww", domains: ["groww.in"] },
  { id: "in.upstox.app", name: "Upstox", domains: ["upstox.com"] },
  { id: "com.tradingview.tradingviewapp", name: "TradingView", domains: ["tradingview.com"] },
];
export const FOCUS_APPS = [
  { id: "com.instagram.android", name: "Instagram" }, { id: "com.facebook.katana", name: "Facebook" },
  { id: "com.google.android.youtube", name: "YouTube" }, { id: "com.zhiliaoapp.musically", name: "TikTok" },
  { id: "com.reddit.frontpage", name: "Reddit" }, { id: "com.king.candycrushsaga", name: "Candy Crush" },
];
export function defaultSetup(): Setup {
  const focus = (): FocusRules => ({ blockedApps: FOCUS_APPS.slice(0, 3).map(a => a.id), blockedWebsites: ["social_media", "entertainment"], sessionMinutes: 60, breakMinutes: 10 });
  return { version: 1, primaryGoal: "trading", additionalGoals: ["study", "productivity"], tradingApps: TRADING_APPS.slice(0, 3).map(a => a.id), dailyTradeLimit: 3, cooldownMinutes: 15,
    tradingHours: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30, includeWeekends: false },
    focusRules: { study: focus(), productivity: focus(), adult: { blockedApps: [], blockedWebsites: ["adult"], sessionMinutes: 60, breakMinutes: 10 } }, lockMinutes: 120 };
}
export const selectedGoals = (s: Setup): Goal[] => [s.primaryGoal, ...s.additionalGoals.filter(g => g !== s.primaryGoal)];
export function setupIntent(s: Setup) {
  const goals = selectedGoals(s);
  return goals.includes("trading") ? goals.length > 1 ? "both" as const : "trading" as const : "productivity" as const;
}
export const appName = (id: string) => [...TRADING_APPS, ...FOCUS_APPS].find(a => a.id === id)?.name ?? id;
export function hoursLabel(s: Setup) {
  const h = s.tradingHours;
  const time = (hour: number, minute: number) => `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  return `${time(h.openHour, h.openMinute)} – ${time(h.closeHour, h.closeMinute)}\n${h.includeWeekends ? "Every day" : "Weekdays"} · device time`;
}