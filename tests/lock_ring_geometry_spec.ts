import { LOCK_RING, remainingRingGeometry, remainingRingRatio } from "../frontend/src/lib/lock-ring";

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

function close(actual: number, expected: number, tolerance = 0.001) {
  return Math.abs(actual - expected) <= tolerance;
}

function test_ratio_clamps() {
  assert(remainingRingRatio(100, 100) === 1, "100/100 should be full remaining");
  assert(remainingRingRatio(75, 100) === 0.75, "75/100 should be 75% remaining");
  assert(remainingRingRatio(50, 100) === 0.5, "50/100 should be 50% remaining");
  assert(remainingRingRatio(25, 100) === 0.25, "25/100 should be 25% remaining");
  assert(remainingRingRatio(0, 100) === 0, "0/100 should be empty remaining");

  assert(remainingRingRatio(-10, 100) === 0, "negative remaining must clamp to 0");
  assert(remainingRingRatio(120, 100) === 1, "remaining > duration must clamp to 1");
  assert(remainingRingRatio(10, 0) === 0, "duration=0 must clamp to 0");
  assert(remainingRingRatio(10, -1) === 0, "negative duration must clamp to 0");
  assert(remainingRingRatio(Number.NaN, 100) === 0, "NaN remaining must clamp to 0");
  assert(remainingRingRatio(10, Number.NaN) === 0, "NaN duration must clamp to 0");
}

function test_head_quadrants_clockwise_elapsed() {
  const g100 = remainingRingGeometry(1);
  assert(close(g100.headX, LOCK_RING.cx), "100% remaining head should start at 12 o'clock x");
  assert(close(g100.headY, LOCK_RING.cy - LOCK_RING.radius), "100% remaining head should start at 12 o'clock y");

  const g75 = remainingRingGeometry(0.75);
  assert(close(g75.headX, LOCK_RING.cx + LOCK_RING.radius), "75% remaining head should move to 3 o'clock x");
  assert(close(g75.headY, LOCK_RING.cy), "75% remaining head should move to 3 o'clock y");

  const g50 = remainingRingGeometry(0.5);
  assert(close(g50.headX, LOCK_RING.cx), "50% remaining head should move to 6 o'clock x");
  assert(close(g50.headY, LOCK_RING.cy + LOCK_RING.radius), "50% remaining head should move to 6 o'clock y");

  const g25 = remainingRingGeometry(0.25);
  assert(close(g25.headX, LOCK_RING.cx - LOCK_RING.radius), "25% remaining head should move to 9 o'clock x");
  assert(close(g25.headY, LOCK_RING.cy), "25% remaining head should move to 9 o'clock y");
}

function test_sector_presence_and_endpoints() {
  const full = remainingRingGeometry(1);
  assert(full.remaining === 1, "full remaining value should be 1");
  assert(full.sector === "", "full remaining should not need clipping path");

  const zero = remainingRingGeometry(0);
  assert(zero.remaining === 0, "zero remaining value should be 0");
  assert(zero.sector === "", "zero remaining should render no clip sector");

  const mid = remainingRingGeometry(0.5);
  assert(mid.sector.startsWith("M "), "partial remaining should provide sector path");
}

function run() {
  test_ratio_clamps();
  test_head_quadrants_clockwise_elapsed();
  test_sector_presence_and_endpoints();
  console.log("lock_ring_geometry_spec: all assertions passed");
}

run();
