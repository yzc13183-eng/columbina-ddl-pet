const test = require('node:test');
const assert = require('node:assert/strict');
const { WalkEngine } = require('../src/main/walkEngine');

const BOUNDS = {
  workArea: { x: 0, y: 0, width: 1000, height: 600 },
  petWidth: 200,
  petHeight: 240
};

test('WalkEngine bounces at taskbar edges', () => {
  const engine = new WalkEngine(BOUNDS);
  engine.state = 'walk';
  engine._stateTimerMs = 10000;
  engine._vx = 1;
  engine.x = 799;

  const res = engine.tick(200);
  assert.equal(res.x, 800);
  assert.equal(res.facing, 'left');
  assert.equal(res.y, 360);
});

test('WalkEngine stays still and sleeps when paused', () => {
  const engine = new WalkEngine(BOUNDS);
  const beforeX = engine.x;
  engine.setPaused(true);
  const res = engine.tick(500);
  assert.equal(res.state, 'sleep');
  assert.equal(res.x, beforeX);
});

test('WalkEngine moves toward target in free mode', () => {
  const engine = new WalkEngine(BOUNDS);
  engine.setMode('free');
  engine.state = 'walk';
  engine._stateTimerMs = 10000;
  engine.x = 100;
  engine.y = 100;
  engine._freeTarget = { x: 300, y: 100 };

  const res = engine.tick(1000);
  assert.ok(res.x > 100);
  assert.equal(res.y, 100);
  assert.equal(res.facing, 'right');
});
