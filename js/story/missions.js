const { PI } = Math;

/** Where the story happens, in metres. */
export const PLACES = {
  shop: { x: -6.3, z: 80.5, yaw: PI },
  cart: { x: -10.1, z: 35.0, r: 2.4 },
  market: { x: 56.3, z: 35.2, r: 1.7, y: 1.5 },
  shrine: { x: -44.55, z: 4.5, r: 1.8, y: 1.45 },
  alley: { x: 41.5, z: -7.2, r: 1.7, y: 1.5 },
  crossing: { x: -2, z: 35, r: 24 },
  dock: { x: 68, z: -26.4, r: 2.6 },
  pad: { x: 14, z: -75, r: 8 },
  steps: { x: 0, z: -84.2, r: 4 },
  breaker: { x: -2.6, z: -85.6, r: 1.5 },
  altar: { x: 2.6, z: -85.6, r: 1.5 },
};

/** The relay rings in flying order. yaw points the way the ship should pass. */
export const RINGS = [
  { x: 44, y: 7.6, z: -32, yaw: -PI / 2 }, { x: 14, y: 9, z: -32, yaw: -PI / 2 }, { x: -22, y: 17, z: -32, yaw: -PI / 2 },
  { x: -43.5, y: 24, z: -8, yaw: 0 }, { x: -43.5, y: 25, z: 20, yaw: 0 }, { x: -22, y: 24, z: 35, yaw: PI / 2 },
  { x: 0, y: 21, z: 10, yaw: PI }, { x: 0, y: 17, z: -50, yaw: PI },
];

export const MISSIONS = [
  { id: 'rain', title: 'บะหมี่ใต้ฝน', steps: [
    { kind: 'talk', talk: 'wake' },
    { kind: 'meet', talk: 'nuan1', place: 'cart', objective: 'เดินไปหาป้านวลที่รถเข็นบะหมี่ปากตลาด' },
  ] },
  { id: 'gears', title: 'เฟืองความจำสามตัว', steps: [
    { kind: 'collect', items: ['market', 'shrine', 'alley'], objective: 'ตามเก็บเฟืองความจำที่ป้านวลซ่อนไว้' },
    { kind: 'meet', talk: 'nuan2', place: 'cart', objective: 'เอาเฟืองทั้งสามกลับไปที่รถเข็นป้านวล' },
  ] },
  { id: 'watchers', title: 'โดรนเฝ้าฝน', steps: [
    { kind: 'defeat', waves: [3, 4, 5], place: 'crossing', objective: 'ปกป้องรถเข็นจากโดรนร่มของบริษัท' },
    { kind: 'talk', talk: 'after' },
  ] },
  { id: 'relay', title: 'วงแหวนรีเลย์', steps: [
    { kind: 'board', place: 'dock', objective: 'โหนข้ามเขื่อนที่ถล่ม ไปขึ้นเรือหางของครูเฟืองที่ท่าคลอง' },
    { kind: 'rings', objective: 'บินลอดวงแหวนรีเลย์ก่อนสัญญาณขาด' },
    { kind: 'land', place: 'pad', objective: 'เอาเรือลงจอดบนลานหอนาฬิกา' },
  ] },
  { id: 'tower', title: 'นาทีสุดท้ายก่อนเช้า', steps: [
    { kind: 'meet', talk: 'tower', place: 'steps', objective: 'ขึ้นบันไดไปหน้าหอนาฬิกา' },
    { kind: 'choice', options: ['a', 'b'], objective: 'ดึงคันโยกตัดไฟ หรือวางเฟืองคืนความจำ' },
    { kind: 'ending' },
  ] },
];

export const STEPS = MISSIONS.flatMap((m, mission) => m.steps.map((s) => ({ ...s, mission })));

export const FRESH = { step: 0, got: [], wave: 0, ring: 0, ending: null };

const RULES = {
  talk: (s, step, e) => (e.type === 'talked' && e.id === step.talk ? next(s) : s),
  collect: (s, step, e) => {
    if (e.type !== 'collected' || !step.items.includes(e.id) || s.got.includes(e.id)) return s;
    const got = [...s.got, e.id];
    return got.length === step.items.length ? next(s, { got }) : { ...s, got };
  },
  defeat: (s, step, e) => {
    if (e.type !== 'cleared') return s;
    return s.wave + 1 === step.waves.length ? next(s) : { ...s, wave: s.wave + 1 };
  },
  board: (s, step, e) => (e.type === 'boarded' ? next(s) : s),
  rings: (s, step, e) => {
    if (e.type === 'lost') return s.ring > 0 ? { ...s, ring: s.ring - 1 } : s;
    if (e.type !== 'ring' || e.index !== s.ring) return s;
    return s.ring + 1 === RINGS.length ? next(s) : { ...s, ring: s.ring + 1 };
  },
  land: (s, step, e) => (e.type === 'landed' ? next(s) : s),
  choice: (s, step, e) => (e.type === 'chose' && step.options.includes(e.ending) ? next(s, { ending: e.ending }) : s),
  ending: (s, step, e) => (e.type === 'rewind' ? { ...s, step: s.step - 1, ending: null } : s),
};
RULES.meet = RULES.talk;

function next(s, more = {}) {
  return { ...s, wave: 0, ring: 0, ...more, step: s.step + 1 };
}

/** The story moves only through here: the same state comes back when an event does not belong to the step. */
export const advance = (state, event) => RULES[STEPS[state.step].kind](state, STEPS[state.step], event);

/** A saved story is accepted only when it could have been played. */
export function revive(raw) {
  if (!raw || !Number.isInteger(raw.step) || raw.step < 0 || raw.step >= STEPS.length) return null;
  const step = STEPS[raw.step];
  const s = { ...FRESH, step: raw.step };
  const gears = STEPS.find((q) => q.kind === 'collect').items;
  s.got = Array.isArray(raw.got) ? gears.filter((g) => raw.got.includes(g)) : [];
  if (raw.step > STEPS.findIndex((q) => q.kind === 'collect')) s.got = [...gears];
  if (step.kind === 'defeat') s.wave = Math.min(step.waves.length - 1, Math.max(0, raw.wave | 0));
  if (step.kind === 'rings') s.ring = Math.min(RINGS.length - 1, Math.max(0, raw.ring | 0));
  if (step.kind === 'ending') return { ...s, step: raw.step - 1 };
  return s;
}
