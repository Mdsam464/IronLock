import { activeTimerLabel, clockChanged, lockProgress, remainingAt } from "../frontend/src/lib/lock-clock";

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

function test_reanchor_no_double_subtract() {
  const oldAnchor = { remainingSeconds: 100, monotonicMs: 0 };
  const beforePoll = remainingAt(oldAnchor, 30000);
  assert(beforePoll === 70, `expected 70 before poll, got ${beforePoll}`);

  const freshAnchor = { remainingSeconds: 70, monotonicMs: 30000 };
  const afterPoll = remainingAt(freshAnchor, 31000);
  assert(afterPoll === 69, `expected 69 after poll re-anchor, got ${afterPoll}`);
}

function test_clamps_and_labels() {
  assert(remainingAt({ remainingSeconds: -10, monotonicMs: 0 }, 5000) === 0, "negative remaining must clamp to 0");
  assert(lockProgress(50, 0) === 0, "duration=0 progress must be 0");
  assert(lockProgress(200, 100) === 0, "remaining > duration must clamp to 0 progress");
  assert(lockProgress(-5, 100) === 100, "negative remaining should clamp to 100 progress");
  assert(activeTimerLabel(-1) === "00:00:00", "timer label clamps negatives");
  assert(activeTimerLabel(3661) === "01:01:01", "timer formats long hours");
}

function test_clock_jitter_vs_jump() {
  const previous = { monotonicMs: 100000, wallMs: 500000 };
  const jitter = { monotonicMs: 101000, wallMs: 501800 };
  assert(clockChanged(previous, jitter) === false, "small jitter should not flag clock change");

  const jump = { monotonicMs: 101000, wallMs: 521500 };
  assert(clockChanged(previous, jump) === true, "large jump should flag clock change");
}

function run() {
  test_reanchor_no_double_subtract();
  test_clamps_and_labels();
  test_clock_jitter_vs_jump();
  console.log("lock_clock_runtime_spec: all assertions passed");
}

run();
