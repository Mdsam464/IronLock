/*
 * Standalone Node validation script for
 *   /app/frontend/src/lib/trial-analytics.ts
 *
 * WHY a Node script (not Jest/Vitest)?
 *   The Expo frontend has no test runner configured (see package.json).
 *   Setting one up for a single-module behavioural check is heavier than
 *   this repo needs, so we:
 *     1) Pre-compile trial-analytics.ts to CommonJS with `tsc`.
 *     2) Intercept `require` for its two external deps and return in-memory
 *        mocks that record all calls.
 *     3) Run the assertions with Node's built-in test runner (`node:test`).
 *
 * How to run:
 *   cd /app/frontend
 *   ./node_modules/.bin/tsc -p tests/tsconfig.test.json
 *   node --test tests/trial-analytics.test.js
 */
"use strict";

const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

// ---------------------------------------------------------------------------
// Require-hook: redirect the two module specifiers used by trial-analytics.ts
// to our local mocks, BEFORE the compiled module is required for the first
// time.
// ---------------------------------------------------------------------------
const REDIRECTS = {
  "@react-native-async-storage/async-storage": path.resolve(
    __dirname,
    "mocks/async-storage.js",
  ),
  "@/src/lib/analytics": path.resolve(__dirname, "mocks/analytics.js"),
};

const _origResolve = Module._resolveFilename;
Module._resolveFilename = function patched(request, parent, ...rest) {
  if (Object.prototype.hasOwnProperty.call(REDIRECTS, request)) {
    return REDIRECTS[request];
  }
  return _origResolve.call(this, request, parent, ...rest);
};

// Now require mocks + module-under-test.
const asyncStorage = require("./mocks/async-storage.js");
const analyticsMock = require("./mocks/analytics.js");
const { trackTrialLifecycle, resetTrialLifecycleDedup } = require(
  "./build/src/lib/trial-analytics.js",
);

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/** Clear both AsyncStorage state and recorded analytics calls between tests. */
function resetAll() {
  asyncStorage.__reset();
  analyticsMock.__reset();
}

/** Count events with a given name in the mock recorder. */
function countEvents(name) {
  return analyticsMock.__events.filter((e) => e.name === name).length;
}

/** Return the last-set user property value for `key`, or undefined. */
function lastUserProp(key) {
  const hits = analyticsMock.__userProps.filter((p) => p.key === key);
  return hits.length ? hits[hits.length - 1].value : undefined;
}

/** Build an ISO string N days from now. */
function isoFromNow(daysFromNow) {
  return new Date(Date.now() + daysFromNow * 24 * 3600 * 1000).toISOString();
}

// ---------------------------------------------------------------------------
// (1) deriveSubscriptionState is private — we verify it transitively via the
//     `subscription_state` user-property that trackTrialLifecycle sets on
//     every call. One test per row of the truth table in the request.
// ---------------------------------------------------------------------------
const derivationCases = [
  {
    name: "tier=lifetime → lifetime",
    status: { active: true, tier: "lifetime" },
    expected: "lifetime",
  },
  {
    name: "active + is_trial → trial",
    status: { active: true, tier: "monthly", is_trial: true },
    expected: "trial",
  },
  {
    name: "active + not trial → active_paid",
    status: { active: true, tier: "monthly", is_trial: false },
    expected: "active_paid",
  },
  {
    name: "inactive + is_trial_expired → expired",
    status: { active: false, tier: null, is_trial_expired: true },
    expected: "expired",
  },
  {
    name: "status=canceled + future current_period_end → canceled_active",
    status: {
      active: true,
      tier: "monthly",
      status: "canceled",
      current_period_end: isoFromNow(5),
    },
    expected: "canceled_active",
  },
  {
    name: "status=canceled + past current_period_end → expired",
    status: {
      active: false,
      tier: null,
      status: "canceled",
      current_period_end: isoFromNow(-5),
    },
    expected: "expired",
  },
  {
    name: "status=on_hold → on_hold",
    status: { active: false, tier: "monthly", status: "on_hold" },
    expected: "on_hold",
  },
  {
    name: "status=grace → grace",
    status: { active: true, tier: "monthly", status: "grace" },
    expected: "grace",
  },
  {
    name: "status=paused → paused",
    status: { active: false, tier: "monthly", status: "paused" },
    expected: "paused",
  },
  {
    name: "status=revoked → revoked",
    status: { active: false, tier: "monthly", status: "revoked" },
    expected: "revoked",
  },
  {
    name: "empty status → free",
    status: { active: false, tier: null },
    expected: "free",
  },
];

test("deriveSubscriptionState (via user-property)", async (t) => {
  for (const c of derivationCases) {
    await t.test(c.name, async () => {
      resetAll();
      await trackTrialLifecycle(c.status);
      assert.equal(
        lastUserProp("subscription_state"),
        c.expected,
        `expected subscription_state="${c.expected}"`,
      );
    });
  }
});

// ---------------------------------------------------------------------------
// (2) trackTrialLifecycle transition detection
// ---------------------------------------------------------------------------
test("transition: trial → canceled_active fires trial_cancelled exactly once", async () => {
  resetAll();
  // First observation: trial
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-3),
    trial_ends_at: isoFromNow(27),
  });
  assert.equal(countEvents("trial_cancelled"), 0, "should not fire on trial-only poll");

  // Second observation: canceled_active (still in trial period, auto-renew OFF)
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    status: "canceled",
    trial_started_at: isoFromNow(-3),
    current_period_end: isoFromNow(27),
  });
  assert.equal(countEvents("trial_cancelled"), 1);

  // Repeat: dedup must hold.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    status: "canceled",
    trial_started_at: isoFromNow(-3),
    current_period_end: isoFromNow(27),
  });
  assert.equal(countEvents("trial_cancelled"), 1, "trial_cancelled must be once-per-install");
});

test("transition: trial → expired (status=canceled) fires BOTH trial_cancelled and trial_expired", async () => {
  resetAll();
  // Poll 1: in trial.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-30),
    trial_ends_at: isoFromNow(1),
  });
  // Poll 2: trial has run out AND user had turned off auto-renew.
  await trackTrialLifecycle({
    active: false,
    tier: null,
    is_trial: false,
    is_trial_expired: true,
    status: "canceled",
    current_period_end: isoFromNow(-1),
    trial_started_at: isoFromNow(-31),
  });
  assert.equal(countEvents("trial_cancelled"), 1, "trial_cancelled expected");
  assert.equal(countEvents("trial_expired"), 1, "trial_expired expected");
});

test("transition: trial → active_paid fires trial_converted exactly once", async () => {
  resetAll();
  // Poll 1: trial (persists start_ts).
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-4),
    trial_ends_at: isoFromNow(26),
  });
  // Poll 2: converted.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
  });
  assert.equal(countEvents("trial_converted"), 1);
  // Poll 3 (still paid): must not re-fire.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
  });
  assert.equal(countEvents("trial_converted"), 1, "trial_converted must be once-per-install");
});

test("transition: active_paid → canceled_active fires subscription_cancelled", async () => {
  resetAll();
  // Poll 1: paid (stamps paid_start_ts, sets prev=active_paid).
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
  });
  assert.equal(countEvents("subscription_cancelled"), 0);
  // Poll 2: paid user turns off auto-renew.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
    status: "canceled",
    current_period_end: isoFromNow(20),
  });
  assert.equal(countEvents("subscription_cancelled"), 1);
  // Poll 3: still canceled_active — must not re-fire.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
    status: "canceled",
    current_period_end: isoFromNow(19),
  });
  assert.equal(
    countEvents("subscription_cancelled"),
    1,
    "subscription_cancelled must be once-per-install",
  );
});

test("transition: canceled_active → active_paid fires subscription_renewed", async () => {
  resetAll();
  // Bootstrap paid.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
  });
  // Cancel.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
    status: "canceled",
    current_period_end: isoFromNow(20),
  });
  // Renew.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
  });
  assert.equal(countEvents("subscription_renewed"), 1);
  // Repeat should not re-fire.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
  });
  assert.equal(countEvents("subscription_renewed"), 1);
});

test("grace state observed for the first time fires grace_period_entered", async () => {
  resetAll();
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
    status: "grace",
  });
  assert.equal(countEvents("grace_period_entered"), 1);
  // Repeat with same state: no re-fire.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: false,
    status: "grace",
  });
  assert.equal(countEvents("grace_period_entered"), 1);
});

test("on_hold state observed for the first time fires on_hold_entered", async () => {
  resetAll();
  await trackTrialLifecycle({
    active: false,
    tier: "monthly",
    is_trial: false,
    status: "on_hold",
  });
  assert.equal(countEvents("on_hold_entered"), 1);
  await trackTrialLifecycle({
    active: false,
    tier: "monthly",
    is_trial: false,
    status: "on_hold",
  });
  assert.equal(countEvents("on_hold_entered"), 1);
});

test("repeated identical polls do NOT re-fire any once-per-install event", async () => {
  resetAll();
  const trial = {
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-28),
    // 2 days remaining → will fire the 3-day nudge.
    trial_ends_at: isoFromNow(2),
  };
  await trackTrialLifecycle(trial);
  await trackTrialLifecycle(trial);
  await trackTrialLifecycle(trial);
  assert.equal(countEvents("trial_expiring_soon_3d"), 1);
  assert.equal(countEvents("trial_expiring_soon_7d"), 0);
  // trial_active_ping is once-per-UTC-day → three same-day polls == 1.
  assert.equal(countEvents("trial_active_ping"), 1);
});

// ---------------------------------------------------------------------------
// (3) Test-device flag propagation
// ---------------------------------------------------------------------------
test("is_test_device=true propagates to setUserProperty", async () => {
  resetAll();
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    is_test_device: true,
    trial_started_at: isoFromNow(-1),
    trial_ends_at: isoFromNow(29),
  });
  const hits = analyticsMock.__userProps.filter(
    (p) => p.key === "is_test_device" && p.value === "true",
  );
  assert.equal(hits.length >= 1, true, "expected is_test_device=true user-property");
});

test("is_test_device NOT set when API does not send the flag", async () => {
  resetAll();
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-1),
    trial_ends_at: isoFromNow(29),
  });
  const hits = analyticsMock.__userProps.filter((p) => p.key === "is_test_device");
  assert.equal(hits.length, 0, "must not set is_test_device when absent");
});

// ---------------------------------------------------------------------------
// Bonus safety: resetTrialLifecycleDedup wipes flags so a subsequent poll
// re-emits `trial_converted`. Guards against future refactors silently
// breaking the dev-tools reset path.
// ---------------------------------------------------------------------------
test("resetTrialLifecycleDedup allows once-per-install events to re-fire", async () => {
  resetAll();
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-4),
    trial_ends_at: isoFromNow(26),
  });
  await trackTrialLifecycle({ active: true, tier: "monthly", is_trial: false });
  assert.equal(countEvents("trial_converted"), 1);

  await resetTrialLifecycleDedup();
  // A fresh trial → convert cycle should be able to fire again.
  await trackTrialLifecycle({
    active: true,
    tier: "monthly",
    is_trial: true,
    trial_started_at: isoFromNow(-2),
    trial_ends_at: isoFromNow(28),
  });
  await trackTrialLifecycle({ active: true, tier: "monthly", is_trial: false });
  assert.equal(countEvents("trial_converted"), 2);
});
