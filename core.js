'use strict';
/* Saltline core: data, map, physics, audio and networking. Shared by game.js and bot.js. */

/* ---------- small helpers ---------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
const fin = v => typeof v === 'number' && isFinite(v);
function wrapA(a) { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }
function maxId(a) { let m = 0; if (Array.isArray(a)) for (const e of a) if (Array.isArray(e) && fin(e[0]) && e[0] > m) m = e[0]; return m; }
function store(k, v) {
  try {
    if (v === undefined) { const s = localStorage.getItem('saltline.' + k); return s == null ? null : JSON.parse(s); }
    localStorage.setItem('saltline.' + k, JSON.stringify(v));
  } catch (e) { /* storage unavailable */ }
  return null;
}
function dirFrom(yaw, pitch) { const cp = Math.cos(pitch); return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp]; }
function coneDir(d, ang) {
  if (ang <= 0) return d.slice();
  const a = ang * Math.sqrt(Math.random()), ph = Math.random() * TAU;
  let rx = -d[2], rz = d[0]; const rl = Math.hypot(rx, rz);
  if (rl < 1e-4) { rx = 1; rz = 0; } else { rx /= rl; rz /= rl; }
  // u = r x d
  const ux = 0 * d[2] - rz * d[1], uy = rz * d[0] - rx * d[2], uz = rx * d[1] - 0 * d[0];
  const ca = Math.cos(a), sa = Math.sin(a), cp = Math.cos(ph), sp = Math.sin(ph);
  const o = [d[0] * ca + (rx * cp + ux * sp) * sa, d[1] * ca + (uy * sp) * sa, d[2] * ca + (rz * cp + uz * sp) * sa];
  const l = Math.hypot(o[0], o[1], o[2]); return [o[0] / l, o[1] / l, o[2] / l];
}

/* ---------- tuning ---------- */
const CFG = {
  grav: 20, jumpV: 7.0, mantle: 1.25, run: 6.0, walk: 3.2, crouchSpd: 2.5,
  gAccel: 72, gDecel: 58, aAccel: 16,
  rad: 0.34, hStand: 1.8, hCrouch: 1.22, eyeStand: 1.62, eyeCrouch: 1.1, step: 0.56,
  hp: 100, armor: 50, win: 5, half: 4, endTime: 4, buyTime: 9, roundTime: 100, plantTime: 4, defuseTime: 7, bombTime: 40, bombR: 14
};

/* weapons: spread in degrees, rate = seconds between shots */
const WEAPONS = [
  { id: 'ward', name: 'Fang', kind: 'Sidearm', side: true, model: 'pistol', zoom: 0.86, auto: false, rate: 0.16, dmg: 22, head: 4.091, mag: 12, reload: 1.5, spread: 0.35, move: 2.2, air: 6, bloom: 0.55, kick: 1.3, kickYaw: 0.25, range: 30, fall: 0.8, pellets: 1, mv: 1, snd: { f: 2600, d: 0.12, p: 1.3 } },
  { id: 'hornet', name: 'Buzzsaw', kind: 'SMG', model: 'smg', zoom: 0.8, auto: true, rate: 0.072, dmg: 20, head: 3.38, mag: 30, reload: 2.0, spread: 0.7, move: 1.0, air: 4, bloom: 0.18, kick: 0.45, kickYaw: 0.35, range: 20, fall: 0.75, pellets: 1, mv: 1, snd: { f: 3300, d: 0.09, p: 1.45 } },
  { id: 'talon', name: 'Vortex', kind: 'Rifle', model: 'rifle', optic: 'dot', zoom: 0.7, auto: true, rate: 0.105, dmg: 30, head: 5.333, mag: 25, reload: 2.4, spread: 0.18, move: 5.0, air: 10, bloom: 0.3, kick: 0.85, kickYaw: 0.45, range: 50, fall: 0.95, pellets: 1, mv: 1, snd: { f: 1700, d: 0.2, p: 1 } },
  { id: 'warden', name: 'Ironclad', kind: 'Rifle', model: 'rifle2', optic: 'mid', zoom: 0.46, auto: true, rate: 0.094, dmg: 27, head: 5.2, mag: 30, reload: 2.3, spread: 0.22, move: 4.5, air: 10, bloom: 0.25, kick: 0.7, kickYaw: 0.3, range: 40, fall: 0.85, pellets: 1, mv: 1, snd: { f: 2050, d: 0.17, p: 1.08 } },
  { id: 'brute', name: 'Thunderclap', kind: 'Shotgun', model: 'shotgun', zoom: 0.88, auto: false, rate: 0.85, dmg: 10, head: 2.6, mag: 6, reload: 2.6, spread: 3.6, move: 0.6, air: 2, bloom: 0, kick: 4.5, kickYaw: 0.6, range: 10, fall: 0.5, pellets: 12, mv: 0.96, snd: { f: 900, d: 0.35, p: 0.8 } },
  { id: 'longshot', name: 'Eclipse', kind: 'Sniper', model: 'sniper', optic: 'scope', zoom: 0.3, zoom2: 0.13, auto: false, rate: 1.4, dmg: 112, head: 2.277, mag: 5, reload: 3.2, spread: 5, scopedSpread: 0.02, move: 8, air: 12, bloom: 0, kick: 6, kickYaw: 0.2, range: 120, fall: 1, pellets: 1, mv: 0.9, scope: true, snd: { f: 1100, d: 0.5, p: 0.7 } },
  // added later: indices 6+ so old links and saved picks keep working
  { id: 'stinger', name: 'Stinger', kind: 'Sidearm', side: true, model: 'mpistol', zoom: 0.86, auto: true, rate: 0.066, dmg: 14, head: 3.529, mag: 20, reload: 1.7, spread: 0.6, move: 1.6, air: 5, bloom: 0.22, kick: 0.5, kickYaw: 0.5, range: 15, fall: 0.7, pellets: 1, mv: 1, snd: { f: 3600, d: 0.08, p: 1.55 } },
  { id: 'hammer', name: 'Hammer', kind: 'Sidearm', side: true, model: 'revolver', zoom: 0.84, auto: false, rate: 0.48, dmg: 39, head: 4.533, mag: 6, reload: 2.3, spread: 0.25, move: 3, air: 8, bloom: 1.4, kick: 3.6, kickYaw: 0.4, range: 35, fall: 0.85, pellets: 1, mv: 0.98, snd: { f: 1300, d: 0.3, p: 0.9 } },
  { id: 'needle', name: 'Needle', kind: 'Sidearm', side: true, model: 'pistol2', optic: 'dot', zoom: 0.74, auto: false, rate: 0.24, dmg: 27, head: 4.0, mag: 9, reload: 1.6, spread: 0.14, move: 2.4, air: 7, bloom: 0.8, kick: 1.8, kickYaw: 0.2, range: 40, fall: 0.9, pellets: 1, mv: 1, snd: { f: 2200, d: 0.14, p: 1.15 } },
  { id: 'viper', name: 'Viper', kind: 'SMG', model: 'smg2', optic: 'holo', zoom: 0.78, auto: true, rate: 0.06, dmg: 16, head: 3.575, mag: 25, reload: 1.8, spread: 0.85, move: 0.8, air: 4, bloom: 0.2, kick: 0.4, kickYaw: 0.45, range: 15, fall: 0.7, pellets: 1, mv: 1.03, snd: { f: 3800, d: 0.08, p: 1.6 } },
  { id: 'riptide', name: 'Riptide', kind: 'SMG', model: 'smg3', optic: 'dot', zoom: 0.72, auto: true, rate: 0.085, dmg: 20, head: 3.645, mag: 40, reload: 2.4, spread: 0.55, move: 1.4, air: 5, bloom: 0.15, kick: 0.5, kickYaw: 0.3, range: 25, fall: 0.8, pellets: 1, mv: 0.98, snd: { f: 2900, d: 0.1, p: 1.3 } },
  { id: 'knife', name: 'Edge', kind: 'Melee', melee: true, model: 'knife', zoom: 1, auto: true, rate: 0.42, dmg: 45, head: 1.6, mag: 1, reload: 0.1, spread: 0, move: 0, air: 0, bloom: 0, kick: 0, kickYaw: 0, range: 2.4, fall: 1, pellets: 1, mv: 1.12, snd: { f: 600, d: 0.1, p: 2 } }
];
const KNIFE = WEAPONS.findIndex(w => w.melee);

/* agents: every one is original to Saltline */
const HEROES = [
  { name: 'Zephyr', role: 'Wind duelist', col: '#ff5a3c', acc: '#ffd2a8', gear: 'scarf',
    q: { k: 'updraft', n: 'Skyward', c: 2, d: 'Launch straight up to take high angles.' },
    e: { k: 'dash', n: 'Slipstream', c: 1, cd: 18, d: 'Burst a few metres in the direction you are moving. Recharges.' } },
  { name: 'Aegis', role: 'Crystal guardian', col: '#2fd4a8', acc: '#e9fff7', gear: 'hood',
    q: { k: 'wall', n: 'Saltwall', c: 1, d: 'Raise a 6 m crystal wall ahead of you for 12 s.' },
    e: { k: 'mend', n: 'Tidemend', c: 1, cd: 30, d: 'Heal 60 HP over 3 s. Recharges.' } },
  { name: 'Strix', role: 'Storm scout', col: '#ffc929', acc: '#2b2f36', gear: 'visor',
    q: { k: 'shock', n: 'Arc Dart', c: 2, d: 'A thrown dart that bursts for up to 70 damage.' },
    e: { k: 'pulse', n: 'Seeker Pulse', c: 1, cd: 30, d: 'Reveal the enemy for 3 s if they are within 30 m. Recharges.' } },
  { name: 'Pyra', role: 'Fire controller', col: '#ff7a1a', acc: '#3a1d10', gear: 'pads',
    q: { k: 'fire', n: 'Magma Pot', c: 1, d: 'Lob a pot that burns the ground for 4.5 s.' },
    e: { k: 'flare', n: 'Sunburst', c: 2, d: 'A thrown flash that pops after 0.6 s and blinds anyone facing it.' } },
  { name: 'Nyx', role: 'Shadow controller', col: '#8ea6ff', acc: '#f2f4ff', gear: 'halo',
    q: { k: 'smoke', n: 'Night Orb', c: 2, d: 'Throw an orb that becomes a 14 s smoke cloud.' },
    e: { k: 'blink', n: 'Shadowstep', c: 1, cd: 22, d: 'Teleport 7 m forward. Recharges.' } },
  { name: 'Monolith', role: 'Stone tank', col: '#9fb3c4', acc: '#ffb020', gear: 'plates',
    q: { k: 'tar', n: 'Quicksand', c: 2, d: 'Throw a pool that halves the speed of anyone inside.' },
    e: { k: 'bulwark', n: 'Stoneskin', c: 1, d: 'Gain 50 extra shield, up to 100.' } },
  { name: 'Vex', role: 'Hex assassin', col: '#b469ff', acc: '#20142e', gear: 'horns',
    q: { k: 'hex', n: 'Hexburst', c: 2, d: 'A fast flash that pops almost at once.' },
    e: { k: 'cloak', n: 'Vanish', c: 1, d: 'Turn nearly invisible for 4.5 s. Firing breaks it.' } },
  { name: 'Ruse', role: 'Trickster', col: '#3fa9e0', acc: '#ffe08a', gear: 'cap',
    q: { k: 'mine', n: 'Tripwire', c: 2, d: 'Place a mine that damages, slows and reveals the enemy.' },
    e: { k: 'decoy', n: 'Doppel', c: 1, cd: 20, d: 'Send a hologram of yourself running forward. Recharges.' } }
];

/* thrown utility: type id -> flight rules */
const UT = {
  2: { name: 'Arc Dart', speed: 34, bolt: true, fuse: 3, pop: true, color: '#ffd23c' },
  3: { name: 'Magma Pot', speed: 19, fuse: 3, pop: true, color: '#ff8a1f' },
  4: { name: 'Sunburst', speed: 15, fuse: 0.6, pop: false, color: '#ffffff' },
  5: { name: 'Night Orb', speed: 17, fuse: 2.5, pop: true, color: '#8ea6ff' },
  6: { name: 'Quicksand', speed: 15, fuse: 3, pop: true, color: '#7b5cff' },
  7: { name: 'Hexburst', speed: 26, fuse: 0.32, pop: false, color: '#d59bff' }
};

/* ---------- maps ----------
   Attack and defend: attackers spawn in the west, defenders in the east, and the
   bomb is planted at site A or site B. Sides swap at halftime.
   Box: [centreX, bottomY, centreZ, sizeX, sizeY, sizeZ, kind]
   Pad: [x, z, launchUp, pushX, pushZ]
   Site: { n: letter, r: [x0, z0, x1, z1] } is the area the bomb can be planted in. */
const ARENA = { x: 56, z: 38 };
const BOUNDS = [[0, 0, ARENA.z + 0.5, 2 * ARENA.x + 2, 9, 1, 'bound'], [0, 0, -ARENA.z - 0.5, 2 * ARENA.x + 2, 9, 1, 'bound'],
  [ARENA.x + 0.5, 0, 0, 1, 9, 2 * ARENA.z + 2, 'bound'], [-ARENA.x - 0.5, 0, 0, 1, 9, 2 * ARENA.z + 2, 'bound']];
const SPN = { atk: { x: -51, z: 0, yaw: -Math.PI / 2 }, def: { x: 51, z: 0, yaw: Math.PI / 2 }, zones: [[-56, -8, -46, 8], [46, -8, 56, 8]] };
// wall along x at z, wall along z at x, a free box, a container row, and a flight of steps
const mWX = (z, x0, x1, h, k, t) => [(x0 + x1) / 2, 0, z, x1 - x0, h || 5, t || 1, k || 'wall'];
const mWZ = (x, z0, z1, h, k, t) => [x, 0, (z0 + z1) / 2, t || 1, h || 5, z1 - z0, k || 'wall'];
const mBox = (x, z, sx, sz, h, k, y) => [x, y || 0, z, sx, h, sz, k];
const mCX = (z, x0, x1, h) => [(x0 + x1) / 2, 0, z, x1 - x0, h || 5.2, 2.6, 'metal'];
const mCZ = (x, z0, z1, h) => [x, 0, (z0 + z1) / 2, 2.6, h || 5.2, z1 - z0, 'metal'];
function mStairs(edge, c, dir, hTop, width, alongZ) {
  const n = Math.ceil(hTop / 0.52) - 1, out = [];
  for (let i = 0; i < n; i++) {
    const h = hTop * (n - i) / (n + 1), m = edge + dir * (0.4 + i * 0.8);
    out.push(alongZ ? [c, 0, m, width, h, 0.8, 'step'] : [m, 0, c, 0.8, h, width, 'step']);
  }
  return out;
}
const MAPS = [
  { id: 'saltworks', name: 'Saltworks', theme: 'salt', blurb: 'Sunlit salt refinery. A has a catwalk and a jump pad; B sits behind a container.',
    sites: [{ n: 'A', r: [18, -33, 34, -19] }, { n: 'B', r: [18, 18, 34, 33] }],
    boxes: [
      mWX(-12, -38, -8), mWX(-12, -3, 18), mWX(-12, 24, 42), mWX(12, -38, -1), mWX(12, 4, 26), mWX(12, 32, 42),
      // A main
      mWZ(-20, -38, -31), mWZ(-20, -23, -12),
      mBox(-31, -25, 2.4, 2.4, 2.4, 'crate'), mBox(-27, -34, 2.4, 4, 1.2, 'salt'), mBox(-12, -33, 3, 3, 2.6, 'metal'), mBox(-4, -18, 2, 2, 1.2, 'crate'), mBox(-10, -22, 1.6, 1.6, 1.6, 'crate'),
      mWZ(8, -38, -32), mWZ(8, -24, -12),
      // A site
      mBox(30, -36, 16, 4, 2.6, 'plat'), ...mStairs(22, -36, -1, 2.6, 4),
      mBox(26, -25, 3, 3, 2.4, 'salt'), mBox(26.3, -24.7, 1.2, 1.2, 1.2, 'crate', 2.4),
      mBox(15, -20, 2, 2, 1.2, 'crate'), mBox(36, -20, 3, 3, 3, 'metal'), mBox(39, -28, 1.6, 1.6, 1.6, 'crate'), mBox(14, -31, 1.6, 1.6, 1.6, 'crate'),
      // mid
      mBox(-14, 0, 5, 5, 1, 'plat'), mBox(-14, 0, 1.2, 1.2, 3.5, 'wall', 1), mBox(-17, 0, 1, 2.4, 0.5, 'step'), mBox(2, 0, 2, 9, 5, 'wall'),
      mBox(-28, 6, 2, 2, 2, 'crate'), mBox(-28, -6, 2.4, 4, 1.2, 'salt'), mBox(14, -6, 3, 3, 3, 'metal'), mBox(16, 7, 1.6, 1.6, 1.6, 'crate'), mBox(-6, 8, 2, 2, 1.2, 'crate'), mBox(-6, -7, 1.6, 1.6, 1.6, 'crate'),
      mBox(34, 0, 2, 10, 5, 'wall'),
      // B main
      mWZ(-18, 12, 20), mWZ(-18, 28, 38),
      mBox(-30, 25, 3, 3, 3, 'metal'), mBox(-8, 31, 2, 2, 2, 'crate'), mBox(-6, 18, 4, 1, 1.1, 'wall'), mBox(0, 26, 2.4, 2.4, 2.4, 'salt'),
      mWZ(10, 12, 21), mWZ(10, 30, 38),
      // B site
      mBox(26, 26, 6, 2.6, 2.6, 'metal'), mBox(24.5, 26, 1.2, 1.2, 1.2, 'crate', 2.6),
      mBox(32, 19, 1.6, 1.6, 1.6, 'crate'), mBox(15, 34, 2.4, 2.4, 2.4, 'salt'), mBox(38, 33, 3, 3, 3, 'metal'), mBox(38, 33, 1.2, 1.2, 1.2, 'crate', 3),
      // defender side
      mBox(47, -22, 3, 3, 3, 'metal'), mBox(47, 22, 3, 3, 3, 'metal'), mBox(-44, -24, 2.4, 2.4, 2.4, 'crate'), mBox(-44, 24, 2.4, 2.4, 2.4, 'salt')
    ],
    pads: [[26, -32.4, 11, 0, -3.2]] },
  { id: 'harbor', name: 'Neon Harbor', theme: 'harbor', blurb: 'Rainy night docks. Stacked containers make the lanes; a pad launches you onto the mid tower.',
    sites: [{ n: 'A', r: [18, 18, 34, 33] }, { n: 'B', r: [16, -33, 34, -19] }],
    boxes: [
      mCX(-13, -38, -14), mCX(-13, -8, 18), mCX(-13, 24, 42), mCX(13, -38, -6), mCX(13, 0, 22), mCX(13, 28, 42),
      // B main (north)
      mBox(-22, -30, 12, 10, 5.2, 'wall'),
      mBox(-34, -21, 6, 2.6, 2.6, 'metal'), mBox(-6, -21, 2.6, 6, 2.6, 'metal'), mBox(-2, -33, 1.6, 1.6, 1.6, 'crate'), mBox(-12, -17, 1.4, 1.4, 1.4, 'crate'),
      mCZ(8, -38, -31), mCZ(8, -22, -14.3),
      // B site
      mBox(30, -26, 8, 6, 2.6, 'plat'), ...mStairs(34, -26, 1, 2.6, 6),
      mBox(18, -30, 2, 2, 1.2, 'crate'), mBox(20, -19, 2.6, 6, 2.6, 'metal'), mBox(38, -34, 3, 3, 2.6, 'metal'), mBox(39, -18, 1.6, 1.6, 1.6, 'crate'),
      // mid
      mBox(-4, 0, 6, 6, 5.2, 'metal'),
      mBox(-26, 5, 2, 2, 2, 'crate'), mBox(-26, -6, 2.6, 6, 2.6, 'metal'), mBox(12, 6, 6, 2.6, 2.6, 'metal'), mBox(14, -6, 1.6, 1.6, 1.6, 'crate'), mBox(34, 0, 2.6, 10, 5.2, 'metal'),
      // A main (south)
      mWX(26, -30, -4, 1.1, 'wall'),
      mBox(-34, 22, 6, 2.6, 2.6, 'metal'), mBox(-14, 32, 2.6, 6, 5.2, 'metal'), mBox(-2, 19, 2, 2, 1.2, 'crate'), mBox(-22, 33, 1.6, 1.6, 1.6, 'crate'),
      mCZ(10, 14.3, 20), mCZ(10, 29, 38),
      // A site
      mBox(25, 27, 6, 2.6, 2.6, 'metal'), mBox(33, 20, 1.6, 1.6, 1.6, 'crate'), mBox(16, 34, 2.6, 2.6, 2.6, 'metal'), mBox(38, 32, 3, 6, 5.2, 'metal'), mBox(31, 33, 2, 2, 1.2, 'crate'), mBox(24, 20, 1.4, 1.4, 1.4, 'crate'),
      mBox(46, -24, 2.6, 6, 2.6, 'metal'), mBox(46, 24, 2.6, 6, 2.6, 'metal'), mBox(-44, -24, 2.6, 6, 2.6, 'metal'), mBox(-44, 24, 2, 2, 2, 'crate')
    ],
    pads: [[-4, -4.9, 17.5, 0, 3.8], [24.4, -26, 11.5, 3.2, 0]] },
  { id: 'glacier', name: 'Glacier Pass', theme: 'glacier', blurb: 'Snowy mountain outpost. A stone gate guards A, a lookout tower overlooks the site, and an arch spans mid.',
    sites: [{ n: 'A', r: [16, -33, 34, -17] }, { n: 'B', r: [18, 17, 34, 33] }],
    boxes: [
      mWX(-11, -38, -10), mWX(-11, -4, 14), mWX(-11, 20, 42), mWX(11, -38, -16), mWX(11, -10, 12), mWX(11, 18, 42),
      // A main with a stone gate
      mWZ(-14, -38, -29), mWZ(-14, -20, -11.5),
      mBox(-14, -28.4, 1.2, 1.2, 3, 'wall'), mBox(-14, -20.6, 1.2, 1.2, 3, 'wall'), mBox(-14, -24.5, 2.4, 9, 0.7, 'plat', 3),
      mBox(-30, -26, 3, 3, 2, 'salt'), mBox(-24, -17, 2, 2, 2.4, 'crate'), mBox(-6, -30, 3.2, 3.2, 2.2, 'metal'), mBox(0, -18, 2, 4, 1.1, 'crate'), mBox(-8, -35, 2.4, 2.4, 2.4, 'salt'),
      mWZ(8, -38, -31), mWZ(8, -22, -11.5),
      // A site with a lookout tower
      mBox(36, -32, 4, 4, 3.3, 'plat'), ...mStairs(34, -32, -1, 3.3, 3),
      mBox(24, -25, 3, 3, 3, 'salt'), mBox(18, -19, 2, 2, 1.2, 'crate'), mBox(28, -14, 2.4, 2.4, 2.4, 'salt'), mBox(40, -20, 2, 2, 2.4, 'crate'),
      // mid arch
      mBox(-2, -4, 1.2, 1.2, 3, 'wall'), mBox(-2, 4, 1.2, 1.2, 3, 'wall'), mBox(-2, 0, 2.4, 9.2, 0.7, 'plat', 3),
      mBox(-26, 0, 3, 3, 3, 'salt'), mBox(-14, 6, 2, 4, 1.1, 'crate'), mBox(-14, -6, 2.4, 2.4, 2.4, 'salt'), mBox(14, 0, 3, 3, 2, 'salt'), mBox(24, -5, 2, 2, 2.4, 'crate'), mBox(34, 0, 2, 10, 5, 'wall'),
      // B main
      mWX(24, -30, -8),
      mBox(-34, 30, 2.4, 2.4, 2.4, 'salt'), mBox(-20, 17, 2, 2, 1.2, 'crate'), mBox(-4, 31, 3, 3, 2, 'salt'), mBox(-12, 34, 1.6, 1.6, 1.6, 'crate'),
      mWZ(10, 11.5, 18), mWZ(10, 27, 38),
      // B site
      mBox(24, 25, 3, 3, 3, 'salt'), mBox(31, 31, 2.4, 2.4, 2.4, 'salt'), mBox(33, 19, 2, 2, 1.2, 'crate'), mBox(16, 33, 3, 3, 2.2, 'metal'), mBox(39, 28, 3, 1, 4.5, 'wall'),
      mBox(47, -22, 3, 3, 2, 'salt'), mBox(47, 22, 3, 3, 2, 'salt'), mBox(-44, -24, 2.4, 2.4, 2.4, 'crate'), mBox(-44, 24, 3, 3, 2, 'salt')
    ],
    pads: [[-4.7, 0, 14, 2.4, 0]] },
  { id: 'ember', name: 'Ember Temple', theme: 'ember', blurb: 'Volcanic ruins. A colonnade lines A main, a stepped altar rules mid, and pillars ring B.',
    sites: [{ n: 'A', r: [16, -33, 34, -18] }, { n: 'B', r: [16, 18, 34, 33] }],
    boxes: [
      mWX(-12, -38, -12), mWX(-12, -6, 16), mWX(-12, 22, 42), mWX(12, -38, -2), mWX(12, 4, 20), mWX(12, 26, 42),
      // A main colonnade
      mBox(-34, -25, 1.4, 1.4, 5, 'wall'), mBox(-28, -25, 1.4, 1.4, 5, 'wall'), mBox(-22, -25, 1.4, 1.4, 5, 'wall'), mBox(-16, -25, 1.4, 1.4, 5, 'wall'), mBox(-10, -25, 1.4, 1.4, 5, 'wall'),
      mWX(-31, -32, -8, 1.2, 'salt', 1.4),
      mBox(-26, -17, 2, 2, 2.2, 'metal'), mBox(-4, -20, 1.4, 1.4, 1.4, 'crate'), mBox(-2, -34, 2.4, 2.4, 3, 'wall'),
      mWZ(6, -38, -31), mWZ(6, -21, -12),
      // A site shrine
      mBox(29, -29, 8, 6, 1, 'plat'), mBox(29, -29, 4, 3, 1, 'plat', 1), mBox(24.5, -32.5, 1.2, 1.2, 4, 'wall'), mBox(33.5, -32.5, 1.2, 1.2, 4, 'wall'),
      mBox(20, -20, 2, 2, 1.5, 'crate'), mBox(38, -18, 1.4, 1.4, 1.4, 'crate'), mBox(12, -34, 2.4, 2.4, 3, 'wall'), mBox(37, -25, 2, 2, 2.2, 'metal'),
      // mid altar
      mBox(0, 0, 10, 10, 1, 'plat'), mBox(0, 0, 6.5, 6.5, 1, 'plat', 1), mBox(0, 0, 3, 3, 1, 'plat', 2),
      mBox(-24, 6, 2, 2, 2.2, 'metal'), mBox(-24, -6, 1.4, 1.4, 1.4, 'crate'), mBox(-14, 0, 1.4, 6, 3, 'wall'), mBox(16, 5, 2, 2, 1.5, 'crate'), mBox(16, -5, 2, 2, 2.2, 'metal'), mBox(32, 0, 2, 10, 5, 'wall'),
      // B main
      mWX(22, -30, -16, 3.2), mWZ(-16, 22, 30, 3.2),
      mBox(-34, 30, 2.4, 2.4, 3, 'wall'), mBox(-6, 30, 2, 2, 1.5, 'crate'), mBox(-8, 18, 2, 2, 2.2, 'metal'), mBox(-24, 34, 1.4, 1.4, 1.4, 'crate'),
      mWZ(8, 12, 19), mWZ(8, 28, 38),
      // B site ringed by pillars
      mBox(20, 35, 1.4, 1.4, 5, 'wall'), mBox(26, 35, 1.4, 1.4, 5, 'wall'), mBox(32, 35, 1.4, 1.4, 5, 'wall'),
      mBox(26, 22, 6, 1.4, 1.4, 'salt'), mBox(36, 24, 2, 2, 2.2, 'metal'), mBox(14, 24, 2, 2, 1.5, 'crate'), mBox(22, 29, 1.4, 1.4, 1.4, 'crate'),
      mBox(47, -22, 2.4, 2.4, 3, 'wall'), mBox(47, 22, 2.4, 2.4, 3, 'wall'), mBox(-44, -24, 2.4, 2.4, 3, 'wall'), mBox(-44, 24, 2, 2, 2.2, 'metal')
    ],
    pads: [[-7, -0.5, 12.5, 5.4, 0.4], [7, 0.5, 12.5, -5.4, -0.4]] }
];
const BOXES = [], PADS = [], BARRIERS = [], SITES = [];
const SPAWNS = [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }];
let MAP_I = 0;
function addBox(cx, y, cz, sx, sy, sz, kind) { BOXES.push({ min: [cx - sx / 2, y, cz - sz / 2], max: [cx + sx / 2, y + sy, cz + sz / 2], kind }); }
// spawn barriers: thin walls around each spawn area, except where it meets the outer wall
function zoneWalls(r) {
  const [x0, z0, x1, z1] = r, T = 0.2, H = 7, inX = v => Math.abs(v) < ARENA.x - 0.01, inZ = v => Math.abs(v) < ARENA.z - 0.01;
  for (const x of [x0, x1]) if (inX(x)) BARRIERS.push({ min: [x - T, 0, z0], max: [x + T, H, z1], kind: 'barrier' });
  for (const z of [z0, z1]) if (inZ(z)) BARRIERS.push({ min: [x0, 0, z - T], max: [x1, H, z + T], kind: 'barrier' });
}
function assignSpawns(atk) { Object.assign(SPAWNS[atk], SPN.atk); Object.assign(SPAWNS[1 - atk], SPN.def); }
function siteAt(x, z) {
  for (let i = 0; i < SITES.length; i++) { const s = SITES[i]; if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) return i; }
  return -1;
}
function setMapData(i) {
  MAP_I = MAPS[i] ? i : 0; BOXES.length = 0; PADS.length = 0; BARRIERS.length = 0; SITES.length = 0;
  const M = MAPS[MAP_I];
  for (const m of BOUNDS.concat(M.boxes)) addBox(m[0], m[1], m[2], m[3], m[4], m[5], m[6]);
  for (const p of M.pads || []) PADS.push({ x: p[0], z: p[1], y: 0, vy: p[2], dx: p[3], dz: p[4] });
  for (const s of M.sites) SITES.push({ n: s.n, x0: s.r[0], z0: s.r[1], x1: s.r[2], z1: s.r[3], cx: (s.r[0] + s.r[2]) / 2, cz: (s.r[1] + s.r[3]) / 2 });
  for (const r of SPN.zones) zoneWalls(r);
  assignSpawns(0);
}
setMapData(0);
const WORLD = { dyn: [], barrier: false, smokes: [] };
let SOL = BOXES.slice();
function rebuildSolids() { SOL = BOXES.concat(WORLD.dyn); if (WORLD.barrier) SOL = SOL.concat(BARRIERS); }

/* ---------- physics ---------- */
function overlapAt(x, y, z, r, h, list) {
  list = list || SOL;
  for (const b of list) if (x + r > b.min[0] && x - r < b.max[0] && z + r > b.min[2] && z - r < b.max[2] && y + h > b.min[1] && y < b.max[1]) return b;
  return null;
}
function axisMove(e, ax, d) {
  if (!d) return;
  if (ax === 0) e.x += d; else e.z += d;
  for (const b of SOL) {
    if (!(e.x + e.r > b.min[0] && e.x - e.r < b.max[0] && e.z + e.r > b.min[2] && e.z - e.r < b.max[2] && e.y + e.h > b.min[1] && e.y < b.max[1] - 1e-4)) continue;
    const rise = b.max[1] - e.y;
    if (e.ground && rise > 0 && rise <= CFG.step && !overlapAt(e.x, b.max[1] + 1e-3, e.z, e.r, e.h)) { e.y = b.max[1]; continue; }
    if (ax === 0) { e.x = d > 0 ? b.min[0] - e.r - 1e-4 : b.max[0] + e.r + 1e-4; e.vx = 0; }
    else { e.z = d > 0 ? b.min[2] - e.r - 1e-4 : b.max[2] + e.r + 1e-4; e.vz = 0; }
  }
}
function groundBelow(e, maxDrop) {
  let best = e.y <= maxDrop ? 0 : null;
  for (const b of SOL) {
    if (e.x + e.r > b.min[0] && e.x - e.r < b.max[0] && e.z + e.r > b.min[2] && e.z - e.r < b.max[2]) {
      const t = b.max[1];
      if (t <= e.y + 1e-3 && t >= e.y - maxDrop && (best === null || t > best)) best = t;
    }
  }
  return best;
}
function groundAt(x, z, maxY) {
  let g = 0;
  for (const b of SOL) if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= maxY && b.max[1] > g) g = b.max[1];
  return g;
}
/* e: {x,y,z,vx,vy,vz,r,h,ground}; feet at y */
function moveBody(e, dt) {
  const n = Math.max(1, Math.ceil(Math.hypot(e.vx, e.vz) * dt / 0.15));
  for (let i = 0; i < n; i++) { axisMove(e, 0, e.vx * dt / n); axisMove(e, 2, e.vz * dt / n); }
  const was = e.ground;
  e.vy -= CFG.grav * dt; if (e.vy < -50) e.vy = -50;
  const dy = e.vy * dt; e.y += dy; e.ground = false;
  if (e.y <= 0) { e.y = 0; if (e.vy < 0) e.vy = 0; e.ground = true; }
  for (const b of SOL) {
    if (e.x + e.r > b.min[0] && e.x - e.r < b.max[0] && e.z + e.r > b.min[2] && e.z - e.r < b.max[2] && e.y + e.h > b.min[1] && e.y < b.max[1]) {
      if (dy <= 0) { e.y = b.max[1]; e.vy = 0; e.ground = true; } else { e.y = b.min[1] - e.h - 1e-3; e.vy = 0; }
    }
  }
  if (!e.ground && was && e.vy <= 0) { const g = groundBelow(e, CFG.step); if (g !== null) { e.y = g; e.vy = 0; e.ground = true; } }
}
/* push an entity out of a box it is stuck in (used when a wall spawns on someone) */
function unstick(e) {
  const b = overlapAt(e.x, e.y + 0.01, e.z, e.r, e.h); if (!b) return;
  const opts = [[b.min[0] - e.r - 0.02 - e.x, 0], [b.max[0] + e.r + 0.02 - e.x, 0], [0, b.min[2] - e.r - 0.02 - e.z], [0, b.max[2] + e.r + 0.02 - e.z]];
  opts.sort((a, c) => Math.hypot(a[0], a[1]) - Math.hypot(c[0], c[1]));
  for (const o of opts) if (!overlapAt(e.x + o[0], e.y + 0.01, e.z + o[1], e.r, e.h)) { e.x += o[0]; e.z += o[1]; return; }
  e.x += opts[0][0]; e.z += opts[0][1];
}

/* ray vs box (slab). Returns entry distance or -1. RB keeps the hit face. */
const RB = { ax: 0, sg: 0 };
function rayBox(O, D, b, maxT) {
  let tmin = 0, tmax = maxT, ax = -1, sg = 0;
  for (let a = 0; a < 3; a++) {
    const o = O[a], d = D[a], mn = b.min[a], mx = b.max[a];
    if (Math.abs(d) < 1e-9) { if (o < mn || o > mx) return -1; continue; }
    const inv = 1 / d; let t1 = (mn - o) * inv, t2 = (mx - o) * inv, s = -1;
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
    if (t1 > tmin) { tmin = t1; ax = a; sg = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (ax < 0) return -1;
  RB.ax = ax; RB.sg = sg; return tmin;
}
const RH = { hit: false, t: 0, n: [0, 0, 0], box: null };
function raycastWorld(O, D, maxT, list) {
  list = list || SOL;
  RH.hit = false; RH.t = maxT; RH.box = null;
  for (const b of list) {
    const t = rayBox(O, D, b, RH.t);
    if (t >= 0 && t < RH.t) { RH.t = t; RH.hit = true; RH.box = b; RH.n[0] = RH.n[1] = RH.n[2] = 0; RH.n[RB.ax] = RB.sg; }
  }
  if (D[1] < -1e-6 && O[1] >= 0) {
    const tf = -O[1] / D[1];
    if (tf < RH.t) { RH.t = tf; RH.hit = true; RH.box = null; RH.n[0] = 0; RH.n[1] = 1; RH.n[2] = 0; }
  }
  return RH;
}
function smokeBlocks(O, D, maxT) {
  for (const s of WORLD.smokes) {
    const ox = O[0] - s.x, oy = O[1] - s.y, oz = O[2] - s.z;
    const c = ox * ox + oy * oy + oz * oz - s.r * s.r;
    if (c < 0) return true;
    const b = ox * D[0] + oy * D[1] + oz * D[2]; const disc = b * b - c;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t > 0 && t < maxT) return true;
  }
  return false;
}
function losClear(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = Math.hypot(dx, dy, dz);
  if (d < 1e-3) return true;
  const D = [dx / d, dy / d, dz / d];
  if (raycastWorld(a, D, d).hit) return false;
  return !smokeBlocks(a, D, d);
}
/* character hitboxes; feet at (x,y,z), c = crouch 0..1 */
function charBoxes(x, y, z, c) {
  const hy = y + 1.65 - 0.51 * c;
  return {
    head: { min: [x - 0.16, hy - 0.16, z - 0.16], max: [x + 0.16, hy + 0.17, z + 0.16] },
    body: { min: [x - 0.3, y, z - 0.3], max: [x + 0.3, hy - 0.16, z + 0.3] }
  };
}
/* shields absorb damage first, at two thirds */
function applyDmg(st, d) { const a = Math.min(st.ar, d * 0.66); st.ar -= a; st.hp -= d - a; }

/* deterministic throw simulation: both players run it on the same numbers and get the same arc */
function simThrow(o, v, fuse, popGround) {
  let x = o[0], y = o[1], z = o[2], vx = v[0], vy = v[1], vz = v[2];
  const dt = 1 / 90, pts = [[x, y, z, 0]], O = [0, 0, 0], D = [0, 0, 0];
  let t = 0;
  for (let i = 0; i < 1200 && t < fuse; i++) {
    vy -= 16 * dt;
    const mx = vx * dt, my = vy * dt, mz = vz * dt, len = Math.hypot(mx, my, mz);
    let hitT = -1, nx = 0, ny = 0, nz = 0;
    if (len > 1e-7) {
      O[0] = x; O[1] = y; O[2] = z; D[0] = mx / len; D[1] = my / len; D[2] = mz / len;
      const h = raycastWorld(O, D, len + 0.06);
      if (h.hit) { hitT = Math.max(0, h.t - 0.06); nx = h.n[0]; ny = h.n[1]; nz = h.n[2]; }
    }
    if (hitT >= 0) {
      x += D[0] * hitT; y += D[1] * hitT; z += D[2] * hitT; t += dt;
      if (popGround && ny > 0.7) { pts.push([x, y, z, t]); return { pts, end: [x, y, z], t }; }
      const dn = vx * nx + vy * ny + vz * nz;
      vx -= 1.4 * dn * nx; vy -= 1.4 * dn * ny; vz -= 1.4 * dn * nz;
      vx *= 0.72; vz *= 0.72;
      if (ny > 0.7 && Math.hypot(vx, vy, vz) < 1.2) { pts.push([x, y, z, t]); t = fuse; break; }
    } else { x += mx; y += my; z += mz; t += dt; }
    if (i % 3 === 0) pts.push([x, y, z, t]);
  }
  t = Math.max(t, Math.min(fuse, t));
  pts.push([x, y, z, t]);
  return { pts, end: [x, y, z], t };
}

/* ---------- audio: everything is synthesised, no files ---------- */
const AU = {
  ctx: null, m: null, nb: null, vol: 0.6,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { return; }
    const c = this.ctx;
    this.m = c.createGain(); this.m.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.m.connect(comp); comp.connect(c.destination);
    const n = c.sampleRate; this.nb = c.createBuffer(1, n, n);
    const d = this.nb.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  },
  ok() { return !!this.ctx && this.ctx.state === 'running'; },
  setVol(v) { this.vol = v; if (this.m) this.m.gain.value = v; },
  dest(pos, ref) {
    if (!pos) return this.m;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref || 4; p.maxDistance = 100; p.rolloffFactor = 1.1;
    if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } else p.setPosition(pos[0], pos[1], pos[2]);
    p.connect(this.m); return p;
  },
  lis(x, y, z, fx, fy, fz) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(x, y, z); l.setOrientation(fx, fy, fz, 0, 1, 0); }
  },
  nz(dest, t, dur, type, f, f2, q, g) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.nb;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
    const gn = c.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(g, t + 0.004); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(gn); gn.connect(dest); s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.05);
  },
  os(dest, t, dur, type, f, f2, g) {
    const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const gn = c.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(g, t + 0.005); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn); gn.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  },
  gun(w, pos) {
    if (!this.ok()) return; const S = WEAPONS[w].snd, t = this.ctx.currentTime, d = this.dest(pos, 7);
    this.nz(d, t, S.d, 'lowpass', S.f * 2, S.f * 0.35, 0.8, 0.9);
    this.os(d, t, 0.1, 'sine', 150 * S.p, 45, 0.9);
    this.nz(d, t, 0.035, 'highpass', 5000, 0, 0.7, 0.4);
    if (!pos) this.nz(d, t + 0.03, S.d * 1.6, 'bandpass', 800, 300, 1, 0.12);
  },
  step(pos, g) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(pos, 3); this.nz(d, t, 0.08, 'bandpass', rnd(450, 800), 200, 1.3, g || 0.5); this.nz(d, t + 0.012, 0.05, 'lowpass', 320, 0, 1, (g || 0.5) * 0.8); },
  land() { if (!this.ok()) return; const t = this.ctx.currentTime; this.nz(this.m, t, 0.12, 'lowpass', 500, 120, 1, 0.35); },
  hit(head) {
    if (!this.ok()) return; const t = this.ctx.currentTime;
    if (head) { this.os(this.m, t, 0.13, 'triangle', 1900, 1700, 0.35); this.os(this.m, t + 0.03, 0.16, 'sine', 2600, 2400, 0.25); }
    else this.os(this.m, t, 0.06, 'square', 950, 700, 0.1);
  },
  kill() { if (!this.ok()) return; const t = this.ctx.currentTime; this.os(this.m, t, 0.18, 'triangle', 660, 0, 0.3); this.os(this.m, t + 0.09, 0.3, 'triangle', 990, 0, 0.3); },
  hurt() { if (!this.ok()) return; const t = this.ctx.currentTime; this.os(this.m, t, 0.16, 'sine', 95, 45, 0.6); this.nz(this.m, t, 0.1, 'lowpass', 500, 200, 1, 0.25); },
  click() { if (!this.ok()) return; const t = this.ctx.currentTime; this.nz(this.m, t, 0.03, 'highpass', 3000, 0, 1, 0.3); },
  reload(dur) {
    if (!this.ok()) return; const t = this.ctx.currentTime;
    this.nz(this.m, t + 0.12, 0.05, 'bandpass', 1800, 0, 3, 0.35);
    this.nz(this.m, t + dur * 0.62, 0.06, 'bandpass', 1400, 0, 3, 0.45);
    this.nz(this.m, t + dur * 0.9, 0.05, 'bandpass', 2400, 0, 3, 0.4);
  },
  swap() { if (!this.ok()) return; const t = this.ctx.currentTime; this.nz(this.m, t, 0.06, 'bandpass', 1600, 900, 2, 0.3); },
  buy() { if (!this.ok()) return; const t = this.ctx.currentTime; this.os(this.m, t, 0.08, 'square', 880, 0, 0.08); this.os(this.m, t + 0.07, 0.1, 'square', 1320, 0, 0.08); },
  whoosh(pos) { if (!this.ok()) return; const t = this.ctx.currentTime; this.nz(this.dest(pos, 5), t, 0.35, 'bandpass', 400, 2200, 1.5, 0.6); },
  throwS(pos) { if (!this.ok()) return; const t = this.ctx.currentTime; this.nz(this.dest(pos, 5), t, 0.2, 'bandpass', 900, 1800, 2, 0.4); },
  boom(pos) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(pos, 8); this.nz(d, t, 0.7, 'lowpass', 900, 90, 0.8, 1); this.os(d, t, 0.4, 'sine', 80, 30, 0.9); },
  pop(pos) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(pos, 8); this.nz(d, t, 0.08, 'highpass', 3000, 0, 1, 0.8); this.os(d, t, 0.6, 'sine', 3200, 2800, 0.15); },
  hiss(pos) { if (!this.ok()) return; const t = this.ctx.currentTime; this.nz(this.dest(pos, 6), t, 1.2, 'highpass', 1200, 4000, 0.6, 0.5); },
  wall(pos) { if (!this.ok()) return; const t = this.ctx.currentTime, d = this.dest(pos, 6); this.nz(d, t, 0.5, 'lowpass', 200, 1400, 2, 0.6); this.os(d, t, 0.5, 'triangle', 300, 700, 0.15); },
  ping(f) { if (!this.ok()) return; const t = this.ctx.currentTime; this.os(this.m, t, 0.5, 'sine', f || 1200, 0, 0.2); },
  beep(f, dur) { if (!this.ok()) return; const t = this.ctx.currentTime; this.os(this.m, t, dur || 0.12, 'square', f, 0, 0.07); },
  deny() { if (!this.ok()) return; const t = this.ctx.currentTime; this.os(this.m, t, 0.1, 'square', 220, 160, 0.08); },
  win() { if (!this.ok()) return; const t = this.ctx.currentTime; [523, 659, 784, 1046].forEach((f, i) => this.os(this.m, t + i * 0.11, 0.35, 'triangle', f, 0, 0.25)); },
  lose() { if (!this.ok()) return; const t = this.ctx.currentTime; [392, 330, 262].forEach((f, i) => this.os(this.m, t + i * 0.16, 0.45, 'triangle', f, 0, 0.25)); }
};

/* ---------- networking ----------
   Every player broadcasts one small state object ~30 times a second. Events ride in short
   lists with increasing ids, so a dropped packet never loses a shot or a hit. */
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('could not load ' + src)); document.head.appendChild(s); });
}
const PEER_SRC = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';

/* who is side 0: whoever pressed Create a duel hosts and picks the map; otherwise compare ids */
function duelSide(oppState, idSays) {
  const me = typeof G !== 'undefined' && G.creator ? 1 : 0, them = oppState && oppState.hc ? 1 : 0;
  return me !== them ? (me ? 0 : 1) : idSays;
}
/* claude.ai artifact rooms: presence carries the state */
class RoomNet {
  constructor(code) { this.code = code; this.cb = null; this.r = null; this.lobby = null; this.myPeer = null; this.oppPeer = null; this.status = 'Connecting…'; this.offs = []; this._lp = null; this.dead = false; }
  async start() {
    const room = await window.claude.use('room');
    if (!room) throw new Error('live rooms are not available in this view');
    this.lobby = room;
    let r;
    try { r = await room.join(this.code); } catch (e) { r = room; }
    if (this.dead) { if (r !== room) r.leave().catch(() => {}); return; }
    this.r = r;
    this.offs.push(r.onPeers(ch => this._peers(ch.peers), e => { this.status = 'Room closed (' + e.code + ')'; }));
    this.offs.push(r.onConnection(c => { this.status = c ? '' : 'Reconnecting…'; }));
    this.status = '';
  }
  _peers(list) {
    let opp = null;
    for (const p of list) {
      if (p.sameTab) { this.myPeer = p.peer; continue; }
      if (p.kind !== 'viewer') continue;
      const s = p.presence && p.presence.s;
      if (!s || typeof s !== 'object' || s.room !== this.code) continue;
      if (!opp || p.peer < opp.peer) opp = p;
    }
    this.oppPeer = opp ? opp.peer : null;
    if (opp && opp.presence !== this._lp) { this._lp = opp.presence; this.oppS = opp.presence.s; if (this.cb) this.cb(opp.presence.s); }
  }
  present() { return !!this.oppPeer; }
  side() { return duelSide(this.oppS, this.myPeer && this.oppPeer && this.oppPeer < this.myPeer ? 1 : 0); }
  send(s) { if (!this.r) return; s.room = this.code; this.r.presence({ s }).catch(() => {}); }
  close() {
    this.dead = true;
    for (const f of this.offs) { try { f(); } catch (e) { /* ignore */ } }
    if (this.r) { if (this.r !== this.lobby) this.r.leave().catch(() => {}); else this.r.presence({ s: null }).catch(() => {}); }
  }
}

/* minimal MQTT 3.1.1 client over WebSocket (QoS 0): a public broker relays messages, so a duel
   still connects when a network blocks direct WebRTC links */
class MqttLink {
  constructor(url, topic, onMsg, auth) { this.auth = auth; this.url = url; this.topic = topic; this.onMsg = onMsg; this.ws = null; this.ok = false; this.dead = false; this.buf = new Uint8Array(0); this.ping = 0; this.fails = 0; }
  static str(t) { const b = new TextEncoder().encode(t); return [b.length >> 8, b.length & 255, ...b]; }
  static pkt(type, body) {
    const len = []; let n = body.length;
    do { let x = n % 128; n = Math.floor(n / 128); if (n > 0) x |= 128; len.push(x); } while (n > 0);
    const out = new Uint8Array(1 + len.length + body.length); out[0] = type; out.set(len, 1); out.set(body, 1 + len.length); return out;
  }
  open() {
    if (this.dead) return;
    let ws; try { ws = new WebSocket(this.url, 'mqtt'); } catch (e) { this._retry(); return; }
    this.ws = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      const id = 'sl' + Math.random().toString(36).slice(2, 12);
      const a = this.auth;
      ws.send(MqttLink.pkt(0x10, [...MqttLink.str('MQTT'), 4, a ? 0xC2 : 2, 0, 30, ...MqttLink.str(id), ...(a ? [...MqttLink.str(a[0]), ...MqttLink.str(a[1])] : [])]));
    };
    ws.onmessage = e => this._data(new Uint8Array(e.data));
    ws.onclose = ws.onerror = () => { if (this.ws !== ws) return; this.ws = null; this.ok = false; clearInterval(this.ping); this._retry(); };
  }
  _retry() { if (this.dead) return; this.fails++; setTimeout(() => this.open(), Math.min(10000, 1000 * this.fails)); }
  _data(chunk) {
    const b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length);
    let i = 0;
    while (i + 2 <= b.length) {
      let mul = 1, len = 0, j = i + 1, byte;
      do { if (j >= b.length) { this.buf = b.slice(i); return; } byte = b[j++]; len += (byte & 127) * mul; mul *= 128; } while (byte & 128);
      if (j + len > b.length) break;
      this._packet(b[i] >> 4, b.subarray(j, j + len)); i = j + len;
    }
    this.buf = b.slice(i);
  }
  _packet(type, body) {
    if (type === 2) { // CONNACK
      if (body[1] !== 0) { this.ws.close(); return; }
      this.ok = true; this.fails = 0;
      this.ws.send(MqttLink.pkt(0x82, [0, 1, ...MqttLink.str(this.topic), 0]));
      clearInterval(this.ping); this.ping = setInterval(() => { if (this.ws && this.ok) this.ws.send(new Uint8Array([0xC0, 0])); }, 20000);
    } else if (type === 3) { // PUBLISH (QoS 0)
      const tl = (body[0] << 8) | body[1];
      try { this.onMsg(JSON.parse(new TextDecoder().decode(body.subarray(2 + tl)))); } catch (e) { /* ignore */ }
    }
  }
  send(obj) {
    if (!this.ok || !this.ws || this.ws.bufferedAmount > 65536) return;
    const body = [...MqttLink.str(this.topic), ...new TextEncoder().encode(JSON.stringify(obj))];
    try { this.ws.send(MqttLink.pkt(0x30, body)); } catch (e) { /* ignore */ }
  }
  close() { this.dead = true; clearInterval(this.ping); if (this.ws) { try { this.ws.send(new Uint8Array([0xE0, 0])); this.ws.close(); } catch (e) { /* ignore */ } } }
}
const RELAYS = [['wss://public.cloud.shiftr.io', ['public', 'public']], ['wss://broker.emqx.io:8084/mqtt'], ['wss://broker.hivemq.com:8884/mqtt']];
const NET_V = 3;

/* stand-alone hosting: a direct WebRTC link through the public PeerJS broker when it works, and a
   relay through public MQTT brokers always. Every message carries the sender's id and a counter,
   so copies arriving by two routes are dropped. Sides come from comparing ids. */
class PeerNet {
  constructor(code) {
    this.code = code; this.cb = null; this.id = Math.random().toString(36).slice(2, 10);
    this.peer = null; this.conn = null; this.links = []; this.opp = null; this.oppQ = -1; this.q = 0;
    this.last = 0; this.status = 'Connecting…'; this.dead = false; this.directFailed = false; this.t0 = performance.now();
    this.noDirect = /[?&]relay\b/.test(location.search);
  }
  async start() {
    const topic = 'saltline/v2/' + this.code;
    this.links = RELAYS.map(([u, a]) => new MqttLink(u, topic, m => this._recv(m), a));
    this.links.forEach(l => l.open());
    if (!this.noDirect) this._direct().catch(() => { this.directFailed = true; });
    this._st = setInterval(() => this._status(), 500);
  }
  async _direct() {
    if (!window.Peer) await loadScript(PEER_SRC);
    if (this.dead) return;
    const id = 'saltline-' + this.code;
    const host = new window.Peer(id, { debug: 0 }); this.peer = host;
    host.on('connection', c => this._bind(c));
    host.on('error', e => {
      if (e.type === 'unavailable-id') {
        host.destroy(); if (this.dead) return;
        const p = new window.Peer({ debug: 0 }); this.peer = p;
        p.on('open', () => this._bind(p.connect(id, { reliable: false, serialization: 'json' })));
        p.on('error', () => { if (!this.conn) this.directFailed = true; });
      } else if (!this.conn) this.directFailed = true;
    });
  }
  _bind(c) {
    if (this.conn && this.conn.open && this.conn !== c) { try { c.close(); } catch (e) { /* ignore */ } return; }
    this.conn = c;
    c.on('data', m => { this.directAt = performance.now(); this._recv(m); });
    c.on('close', () => { if (this.conn === c) this.conn = null; });
    c.on('error', () => {});
  }
  _recv(m) {
    if (!m || typeof m !== 'object') return;
    if (typeof m.sid === 'string' || (typeof m.i === 'string' && m.i !== this.id && m.v !== NET_V)) { this.oldPeer = performance.now(); return; }
    if (typeof m.i !== 'string' || m.i === this.id || typeof m.q !== 'number') return;
    const now = performance.now();
    if (m.i !== this.opp) {
      if (this.opp && now - this.last < 4000) return; // someone else is already in this duel
      this.opp = m.i; this.oppQ = -1;
    }
    if (m.q <= this.oppQ) return;
    this.oppQ = m.q; this.last = now; this.oppS = m.s;
    if (this.cb) this.cb(m.s);
  }
  _status() {
    const relay = this.links.some(l => l.ok), direct = !!(this.conn && this.conn.open);
    const now = performance.now();
    if (this.oldPeer && now - this.oldPeer < 5000 && !this.present()) this.status = 'Your friend has a different version of the game. Both of you reload the page (Ctrl+Shift+R, or Cmd+Shift+R on a Mac).';
    else if (relay || direct) this.status = '';
    else if (now - this.t0 > 10000) this.status = 'Cannot reach the duel servers. This network may block them; try another Wi-Fi or a phone hotspot.';
    else this.status = 'Connecting…';
  }
  route() { return this.conn && this.conn.open && performance.now() - (this.directAt || 0) < 1500 ? 'direct' : this.links.some(l => l.ok) ? 'relay' : 'none'; }
  present() { return performance.now() - this.last < 6000; }
  side() { return duelSide(this.oppS, this.opp && this.opp < this.id ? 1 : 0); }
  send(s) {
    const m = { v: NET_V, i: this.id, q: ++this.q, s };
    if (this.conn && this.conn.open) { try { this.conn.send(m); } catch (e) { /* ignore */ } }
    // relay too until the direct link is proven by traffic arriving on it, then a slow heartbeat
    const directOk = this.conn && this.conn.open && performance.now() - (this.directAt || 0) < 1500;
    if (!directOk || this.q % 15 === 0) for (const l of this.links) l.send(m);
  }
  close() {
    this.dead = true; clearInterval(this._st);
    for (const l of this.links) l.close();
    try { if (this.conn) this.conn.close(); } catch (e) { /* ignore */ }
    try { if (this.peer) this.peer.destroy(); } catch (e) { /* ignore */ }
  }
}

/* two tabs of the same browser: for local testing, add ?bc to the URL */
class BCNet {
  constructor(code) { this.code = code; this.id = Math.random().toString(36).slice(2); this.cb = null; this.opp = null; this.last = 0; this.status = ''; this.ch = null; }
  start() {
    this.ch = new BroadcastChannel('saltline-' + this.code);
    this.ch.onmessage = e => { const m = e.data; if (!m || m.id === this.id) return; this.opp = m.id; this.last = performance.now(); if (this.cb) this.cb(m.s); };
    return Promise.resolve();
  }
  present() { return performance.now() - this.last < 3000; }
  side() { return this.opp && this.opp < this.id ? 1 : 0; }
  send(s) { if (this.ch) this.ch.postMessage({ id: this.id, s }); }
  close() { if (this.ch) this.ch.close(); }
}
