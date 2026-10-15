// IronLock Safe Browser — URL filter.
//
// Philosophy:
//   The Safe Browser ALWAYS blocks harmful categories (adult, gambling,
//   social_media) — independent of whether a Hard Lock is active. The point is
//   that "open this URL in IronLock Browser" is always safe.
//
// Implementation:
//   - Curated domain set (covers the top sites in each category).
//   - Hostname is normalized: lowercased, www. stripped, port stripped.
//   - Match is exact OR suffix (so `m.pornhub.com`, `de.pornhub.com`, etc. all hit).
//   - Force HTTPS-only by rejecting http:// schemes.
//   - Inject SafeSearch params on Google / Bing / DuckDuckGo / YouTube.

export type BlockCategory = "adult" | "gambling" | "social_media" | "trading" | "insecure" | "focus";

export interface FilterDecision {
  allowed: boolean;
  category?: BlockCategory;
  reason?: string;
  matchedDomain?: string;
}

// ---------- Blocked domains ----------
// These are checked as suffix matches: blocking `pornhub.com` also blocks
// `www.pornhub.com`, `m.pornhub.com`, `de.pornhub.com`, etc.

const ADULT_DOMAINS: string[] = [
  "pornhub.com",
  "xvideos.com",
  "xnxx.com",
  "redtube.com",
  "youporn.com",
  "xhamster.com",
  "onlyfans.com",
  "stripchat.com",
  "chaturbate.com",
  "spankbang.com",
  "tnaflix.com",
  "brazzers.com",
  "bangbros.com",
  "naughtyamerica.com",
  "realitykings.com",
  "manyvids.com",
  "fansly.com",
  "myfreecams.com",
  "cam4.com",
  "livejasmin.com",
  "bongacams.com",
  "tube8.com",
  "porntrex.com",
  "porn.com",
  "eporner.com",
  "thumbzilla.com",
  "porndig.com",
  "sex.com",
  "javhd.com",
  "fapdu.com",
  "porn300.com",
  "hclips.com",
  "drtuber.com",
  "pornone.com",
  "porngo.com",
  "txxx.com",
  "hqporner.com",
  "fapality.com",
  "iwank.tv",
  "porntube.com",
  "anysex.com",
  "fapvid.com",
  "porndoe.com",
  "fux.com",
  "fapster.xxx",
  "f95zone.to",
];

const GAMBLING_DOMAINS: string[] = [
  "bet365.com",
  "dafabet.com",
  "1xbet.com",
  "pokerstars.com",
  "draftkings.com",
  "fanduel.com",
  "betway.com",
  "parimatch.com",
  "888casino.com",
  "888sport.com",
  "888poker.com",
  "williamhill.com",
  "ladbrokes.com",
  "betfair.com",
  "unibet.com",
  "bovada.lv",
  "betmgm.com",
  "caesars.com",
  "ggpoker.com",
  "partypoker.com",
  "stake.com",
  "casino.com",
  "betonline.ag",
  "mybookie.ag",
  "leovegas.com",
  "mr.green",
  "mrgreen.com",
  "casumo.com",
  "rivers.com",
  "borgata.com",
  "winzo.com",
  "rummycircle.com",
  "junglee.com",
  "10cric.com",
  "khelo24bet.com",
];

const SOCIAL_MEDIA_DOMAINS: string[] = [
  "facebook.com",
  "fb.com",
  "messenger.com",
  "instagram.com",
  "instagr.am",
  "tiktok.com",
  "tikt.ok",
  "twitter.com",
  "x.com",
  "t.co",
  "snapchat.com",
  "snap.com",
  "reddit.com",
  "redd.it",
  "youtube.com",
  "youtu.be",
  "m.youtube.com",
  "linkedin.com",
  "pinterest.com",
  "pin.it",
  "discord.com",
  "discordapp.com",
  "whatsapp.com",
  "wa.me",
  "telegram.org",
  "t.me",
  "tumblr.com",
  "twitch.tv",
  "quora.com",
  "9gag.com",
  "vk.com",
  "weibo.com",
  "threads.net",
  "bsky.app",
  "mastodon.social",
  "truthsocial.com",
];

// Trading — brokers + crypto exchanges + charting apps. Blocking these
// via the Safe Browser (and DNS sinkhole) closes the "just log in on the
// web" bypass path for traders trying to over-trade around an app block.
const TRADING_DOMAINS: string[] = [
  // Stock brokers — US
  "robinhood.com",
  "webull.com",
  "etrade.com",
  "fidelity.com",
  "schwab.com",
  "tdameritrade.com",
  "interactivebrokers.com",
  "m1.com",
  "public.com",
  "sofi.com",
  "cash.app",
  // Stock brokers — EU / UK / Global
  "trading212.com",
  "etoro.com",
  "freetrade.io",
  "degiro.com",
  "home.saxo",
  "revolut.com",
  // Stock brokers — India
  "zerodha.com",
  "kite.zerodha.com",
  "groww.in",
  "upstox.com",
  "angelone.in",
  "icicidirect.com",
  "hdfcsec.com",
  "hdfcsky.com",
  "dhan.co",
  "fyers.in",
  "indmoney.com",
  "5paisa.com",
  "kotaksecurities.com",
  "neo.kotaksecurities.com",
  "nuvamawealth.com",
  "edelweiss.in",
  "sharekhan.com",
  "motilaloswal.com",
  "iifl.com",
  "paytmmoney.com",
  // Crypto exchanges
  "coinbase.com",
  "binance.com",
  "binance.us",
  "kraken.com",
  "crypto.com",
  "kucoin.com",
  "gemini.com",
  "bybit.com",
  "okx.com",
  "gate.io",
  "mexc.com",
  "bitfinex.com",
  "bitstamp.net",
  "wazirx.com",
  "coindcx.com",
  "coinswitch.co",
  "zebpay.com",
  "delta.exchange",
  "bitbns.com",
  // Forex / CFD
  "oanda.com",
  "forex.com",
  "ig.com",
  "plus500.com",
  "xm.com",
  "pepperstone.com",
  "fxtm.com",
  "metatrader4.com",
  "metatrader5.com",
  "mql5.com",
  // Charting / market data (fuels over-trading)
  "tradingview.com",
  "investing.com",
  "finance.yahoo.com",
  "bloomberg.com",
  "moneycontrol.com",
  "seekingalpha.com",
  "marketwatch.com",
];

const BLOCKLIST: { category: BlockCategory; domains: Set<string> }[] = [
  { category: "adult", domains: new Set(ADULT_DOMAINS) },
  { category: "gambling", domains: new Set(GAMBLING_DOMAINS) },
  { category: "social_media", domains: new Set(SOCIAL_MEDIA_DOMAINS) },
  { category: "trading", domains: new Set(TRADING_DOMAINS) },
];

// ---------- Core helpers ----------

/**
 * Extract hostname from a URL string. Returns "" if not parseable.
 * Strips port, lowercases, removes leading "www.".
 */
export function extractHostname(url: string): string {
  if (!url) return "";
  let host = "";
  try {
    // URL parser handles most cases incl. unicode + IDN.
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // Fallback regex for partial inputs.
    const m = url.match(/^(?:https?:\/\/)?([^/?#\s:]+)/i);
    host = m ? m[1].toLowerCase() : "";
  }
  return host.replace(/^www\./, "");
}

/**
 * True if `host` exactly equals OR is a subdomain of `parent`.
 *  - matchesDomain("m.pornhub.com", "pornhub.com") === true
 *  - matchesDomain("pornhubclone.com", "pornhub.com") === false
 */
function matchesDomain(host: string, parent: string): boolean {
  if (!host || !parent) return false;
  if (host === parent) return true;
  return host.endsWith("." + parent);
}

/**
 * Main filter: decides whether a URL is allowed to load.
 *
 * Order of checks:
 *   1. Empty / about:blank → allow
 *   2. Allowed schemes only (https, about, data for blocked page) → otherwise reject
 *   3. http:// → reject as "insecure"
 *   4. Hostname matched against blocklist → reject with category
 *   5. Otherwise allow
 */
export function checkUrl(rawUrl: string, sessionDomains: string[] = []): FilterDecision {
  if (!rawUrl || rawUrl === "about:blank") {
    return { allowed: true };
  }

  const lower = rawUrl.toLowerCase().trim();

  // Internal scheme allow-list.
  if (
    lower.startsWith("about:") ||
    lower.startsWith("data:") ||
    lower.startsWith("blob:")
  ) {
    return { allowed: true };
  }

  // Reject anything weird (intent://, file://, javascript:, market://, etc.)
  if (
    lower.startsWith("intent:") ||
    lower.startsWith("file:") ||
    lower.startsWith("ftp:") ||
    lower.startsWith("javascript:") ||
    lower.startsWith("market:") ||
    lower.startsWith("tel:") ||
    lower.startsWith("sms:") ||
    lower.startsWith("mailto:")
  ) {
    return {
      allowed: false,
      category: "insecure",
      reason: "Unsupported link type",
    };
  }

  // Force HTTPS.
  if (lower.startsWith("http://")) {
    return {
      allowed: false,
      category: "insecure",
      reason: "Insecure (http://) connections are not allowed",
    };
  }

  // Must be https from here on.
  if (!lower.startsWith("https://")) {
    return {
      allowed: false,
      category: "insecure",
      reason: "Only HTTPS URLs are allowed",
    };
  }

  const host = extractHostname(rawUrl);
  if (!host) {
    return { allowed: false, category: "insecure", reason: "Invalid URL" };
  }

  // Block check.
  for (const domain of sessionDomains) {
    if (matchesDomain(host, domain)) return { allowed: false, category: "focus", matchedDomain: domain, reason: "Blocked by your focus rules" };
  }
  for (const group of BLOCKLIST) {
    for (const domain of group.domains) {
      if (matchesDomain(host, domain)) {
        return {
          allowed: false,
          category: group.category,
          matchedDomain: domain,
          reason: categoryLabel(group.category),
        };
      }
    }
  }

  return { allowed: true };
}

export function categoryLabel(cat: BlockCategory): string {
  switch (cat) {
    case "focus":
      return "Your focus rules";
    case "adult":
      return "Adult content";
    case "gambling":
      return "Gambling";
    case "social_media":
      return "Social media";
    case "trading":
      return "Trading";
    case "insecure":
      return "Insecure connection";
  }
}

// ---------- Input normalization (URL bar → loadable URL) ----------

const DUCKDUCKGO_SEARCH = "https://duckduckgo.com/?q=";

/**
 * Convert a URL-bar input into a loadable URL.
 *  - Bare domains ("github.com") → "https://github.com"
 *  - Anything with a space, or no dot → DuckDuckGo search
 *  - URLs missing scheme → prepend https://
 *  - Already-valid URLs → returned as-is (lowercased scheme)
 */
export function inputToUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";

  // Already a full URL.
  if (/^https?:\/\//i.test(trimmed)) {
    // Force https.
    return trimmed.replace(/^http:\/\//i, "https://");
  }

  // Looks like a domain/host (no space, has a dot).
  const looksLikeDomain =
    !/\s/.test(trimmed) && /^[^\s]+\.[a-z]{2,}([/?#].*)?$/i.test(trimmed);

  if (looksLikeDomain) {
    return "https://" + trimmed;
  }

  // Treat as search query.
  return DUCKDUCKGO_SEARCH + encodeURIComponent(trimmed);
}

// ---------- SafeSearch enforcement ----------

/**
 * Force SafeSearch on supported search engines by appending query params.
 * Returns the (possibly mutated) URL.
 */
export function forceSafeSearch(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");

  // Google
  if (host === "google.com" || host.endsWith(".google.com")) {
    u.searchParams.set("safe", "active");
    return u.toString();
  }
  // Bing
  if (host === "bing.com" || host.endsWith(".bing.com")) {
    u.searchParams.set("adlt", "strict");
    return u.toString();
  }
  // DuckDuckGo
  if (host === "duckduckgo.com" || host.endsWith(".duckduckgo.com")) {
    // kp=1 = strict, kp=-2 = off; we force strict.
    u.searchParams.set("kp", "1");
    return u.toString();
  }
  // Yandex
  if (host === "yandex.com" || host.endsWith(".yandex.com") || host === "yandex.ru") {
    u.searchParams.set("family", "yes");
    return u.toString();
  }

  return rawUrl;
}

// ---------- Default home ----------
export const SAFE_BROWSER_HOME = "https://duckduckgo.com/?kp=1";
