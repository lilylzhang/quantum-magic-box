const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync('v1.1-index.html', 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) throw new Error('no script');

const ctx = new Proxy({}, {
  get(target, prop) {
    if (prop === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (prop === 'measureText') return () => ({ width: 0 });
    if (!(prop in target)) target[prop] = function () {};
    return target[prop];
  },
  set(target, prop, value) { target[prop] = value; return true; }
});

const elements = new Map();
function makeEl(id) {
  return {
    id, textContent: '', value: '', disabled: false, innerHTML: '', className: '', scrollTop: 0,
    style: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); },
    addEventListener() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 340 }; },
    getContext() { return ctx; },
    setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture() { return false; },
    onclick: null, oninput: null, onchange: null
  };
}
function getEl(id) {
  if (!elements.has(id)) elements.set(id, makeEl(id));
  return elements.get(id);
}

const sandbox = {
  console,
  document: {
    getElementById: getEl,
    createElement: () => makeEl(''),
    addEventListener() {}
  },
  crypto: {
    getRandomValues(arr) {
      for (let i = 0; i < arr.length; i++) arr[i] = (Math.random() * 0xffffffff) >>> 0;
      return arr;
    }
  },
  requestAnimationFrame() { return 0; },
  setInterval() { return 1; },
  clearInterval() {},
  location: { reload() {} },
  Date,
  Math,
  Number,
  String,
  Uint32Array
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const apiCode = `
globalThis.__api = {
  state, createBox, issueBoxes, wanderT, initChart, pushChartPoint, drawChart,
  setBounds, collapseBox, beginDeploy, confirmDeploy, selectBox
};
`;
vm.runInContext(m[1] + apiCode, sandbox, { filename: 'v1.1-inline.js' });
const api = sandbox.__api;
const s = api.state;
const measureBtn = getEl('measureBtn');

// 1. Boot state
assert.strictEqual(s.boxes.length, 2, 'boot should issue 2 boxes');
getEl('chartCanvas').width = 600;
getEl('chartCanvas').height = 340;

// 2. Off-centre generation + envelope bounds
for (let i = 0; i < 500; i++) {
  const b = api.createBox();
  assert(b.lo >= 0 && b.hi <= 1000, 'envelope in range');
  assert(b.hi - b.lo >= 160 && b.hi - b.lo <= 380, 'width');
  const rel = (b.target - b.lo) / (b.hi - b.lo);
  assert(rel <= 0.31 || rel >= 0.69, 'target must start off-centre, rel=' + rel);
}

// 3. Hidden T wanders but never exits its envelope
let moved = false;
let minSeen = Infinity, maxSeen = -Infinity;
for (let i = 0; i < 500; i++) {
  const b = api.createBox();
  const start = b.currentT;
  for (let k = 0; k < 2000; k++) {
    api.wanderT(b, 220);
    assert(b.currentT >= b.lo && b.currentT <= b.hi, 'T escaped envelope');
    minSeen = Math.min(minSeen, (b.currentT - b.lo) / (b.hi - b.lo));
    maxSeen = Math.max(maxSeen, (b.currentT - b.lo) / (b.hi - b.lo));
  }
  if (b.currentT !== start) moved = true;
}
assert(moved, 'T should move');
assert(minSeen < 0.1 && maxSeen > 0.9, 'T should roam the envelope');

// 4. Deployment gate + collapse confirmation
const b = s.boxes[0];
api.selectBox(b.id);
assert.strictEqual(b.status, 'super');
assert.strictEqual(measureBtn.disabled, true, 'measure locked before deploy');
api.beginDeploy(b.id);
assert.strictEqual(b.status, 'deploying');
assert.strictEqual(measureBtn.disabled, true, 'measure locked while deploying');
api.confirmDeploy(b.id);
assert.strictEqual(b.status, 'deployed');
assert.strictEqual(measureBtn.disabled, false, 'measure unlocks after confirmed deploy');
assert(s.lb >= b.lo && s.hb <= b.hi && s.lb < s.hb, 'defaults inside envelope');

const capitalBefore = s.capital;
measureBtn.onclick();
assert.strictEqual(b.armed, true, 'first measure click arms collapse');
assert.strictEqual(measureBtn.disabled, false);
assert(measureBtn.textContent.includes('CONFIRM'), 'button asks for confirmation');
measureBtn.onclick();
assert.strictEqual(b.status, 'classical', 'second click collapses');
assert.strictEqual(b.armed, false);
assert(b.target >= b.lo && b.target <= b.hi, 'collapsed T in envelope');
assert.strictEqual(b.boundLo, s.lb);
assert.strictEqual(b.boundHi, s.hb);
assert.notStrictEqual(s.capital, capitalBefore, 'settlement changes capital');
assert.strictEqual(s.selectedBoxId, b.id, 'keep result visible after collapse');

// 5. Chart drag bounds stay inside envelope
const b2 = s.boxes[1];
api.beginDeploy(b2.id);
api.confirmDeploy(b2.id);
api.setBounds(0, 1000, 'lb');
assert(s.lb >= b2.lo && s.hb <= b2.hi, 'bounds clamped to envelope');
api.setBounds(b2.lo + 5, b2.hi - 5, 'lb');
assert(s.lb >= b2.lo && s.hb <= b2.hi && s.hb - s.lb >= 10, 'gap preserved');

// 6. Chart drawing uses no dot and does not throw
api.initChart();
api.pushChartPoint();
api.drawChart();
assert(!/\.arc\(/.test(m[1]), 'the wandering dot must be removed');

console.log('ALL TESTS PASSED');
