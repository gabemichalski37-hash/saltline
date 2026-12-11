'use strict';
/* Saltline practice bot. It speaks the same state protocol as a real opponent,
   so the game treats it exactly like a networked player. */

const BOT_DIFF = {
  easy: { react: 0.6, err: 0.12, errMin: 0.035, turn: 3.5, head: 0.08, rateMul: 1.9, strafe: 0.55, stop: false },
  normal: { react: 0.36, err: 0.08, errMin: 0.017, turn: 6.5, head: 0.22, rateMul: 1.35, strafe: 0.8, stop: false },
  hard: { react: 0.2, err: 0.05, errMin: 0.008, turn: 11, head: 0.42, rateMul: 1.1, strafe: 1, stop: true }
};

/* walkable floor graph on a 2 m grid covering the whole arena */
let NAV = null;
function buildNav() {
  const nodes = [], idx = new Map(), X = ARENA.x - 1, Z = ARENA.z - 1;
  for (let x = -X; x <= X; x += 2) for (let z = -Z; z <= Z; z += 2) {
    if (!overlapAt(x, 0.05, z, 0.5, 1.7, BOXES)) { idx.set(x + ',' + z, nodes.length); nodes.push({ x, z, nb: [] }); }
  }
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (const [ox, oz] of [[2, 0], [0, 2], [2, 2], [2, -2]]) {
      const j = idx.get((a.x + ox) + ',' + (a.z + oz)); if (j === undefined) continue;
      const b = nodes[j]; let ok = true;
      for (let k = 1; k < 4; k++) { const t = k / 4; if (overlapAt(lerp(a.x, b.x, t), 0.05, lerp(a.z, b.z, t), 0.42, 1.7, BOXES)) { ok = false; break; } }
      if (ok) { a.nb.push(j); b.nb.push(i); }
    }
  }
  NAV = nodes;
}
function nearestNode(x, z) {
  let bi = 0, bd = 1e9;
  for (let i = 0; i < NAV.length; i++) { const n = NAV[i], d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
  return bi;
}
function findPath(a, b) {
  const N = NAV.length, g = new Float32Array(N).fill(1e9), prev = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const bx = NAV[b].x, bz = NAV[b].z, heap = [];
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const q = (k - 1) >> 1; if (heap[q][0] <= heap[k][0]) break; const t = heap[q]; heap[q] = heap[k]; heap[k] = t; k = q; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; const t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m; } }
    return top[1];
  };
  g[a] = 0; push(0, a);
  while (heap.length) {
    const cur = pop();
    if (cur === b) break;
    if (closed[cur]) continue; closed[cur] = 1;
    for (const nb of NAV[cur].nb) {
      const ng = g[cur] + Math.hypot(NAV[cur].x - NAV[nb].x, NAV[cur].z - NAV[nb].z);
      if (ng < g[nb]) { g[nb] = ng; prev[nb] = cur; push(ng + Math.hypot(NAV[nb].x - bx, NAV[nb].z - bz), nb); }
    }
  }
  if (a !== b && prev[b] < 0) return [];
  const path = [];
  for (let c = b; c !== -1 && c !== a; c = prev[c]) path.push(c);
  return path.reverse();
}
// a random walkable node inside a rectangle
function nodeIn(x0, z0, x1, z1) {
  const c = []; for (let i = 0; i < NAV.length; i++) { const n = NAV[i]; if (n.x >= x0 && n.x <= x1 && n.z >= z0 && n.z <= z1) c.push(i); }
  return c.length ? c[Math.floor(Math.random() * c.length)] : nearestNode((x0 + x1) / 2, (z0 + z1) / 2);
}

class Bot {
  constructor(dk) {
    if (!NAV) buildNav();
    this.dk = BOT_DIFF[dk] ? dk : 'normal'; this.D = BOT_DIFF[this.dk];
    this.hero = Math.floor(Math.random() * HEROES.length); this.sk = Math.floor(Math.random() * 8);
    this.sid = 'bot-' + this.dk + '-' + Math.random().toString(36).slice(2, 6);
    this.kind = 'bot'; this.cb = null; this.status = '';
    this.e = { x: 28, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: true, r: CFG.rad, h: CFG.hStand };
    this.yaw = Math.PI / 2; this.pitch = 0; this.hp = 100; this.ar = 50; this.dead = false; this.d = 0; this.mi = 0; this.active = false;
    this.w = 3; this.ammo = 30; this.dc = 0; this.bm = []; this.role = 'def'; this.lost = false; this.plantP = 0; this.defP = 0; this.obj = -1; this.site = 0; this.lookYaw = 0; this.lookT = 0; this.holdT = 0; this.fireT = 0; this.reloadT = 0; this.spray = 0; this.lastShotT = -9; this.ids = 0; this.sh = []; this.hit = []; this.kw = null;
    this.seen = null; this.my = null; this.prevP = null;
    this.path = []; this.goal = -1; this.lastSeen = null; this.lastSeenT = -99; this.alertT = 0; this.reactedT = -1; this.fake = { left: 0, at: 1, peek: 0 };
    this.vis = false; this.reactT = 0; this.errX = 0; this.errY = 0; this.aimHead = false;
    this.strafeD = 1; this.strafeT = 0; this.blindT = 0; this.slowT = 0; this.stuckT = 0; this.stuckP = [28, 0]; this.time = 0; this.hb = 0;
    const self = this, e = this.e;
    this.victim = {
      isMe: false,
      alive: () => self.active && !self.dead && G.phase === 'live',
      pos: () => [e.x, e.y, e.z],
      eye: () => [e.x, e.y + 1.62, e.z],
      dir: () => dirFrom(self.yaw, self.pitch),
      damage: (d, src) => self.takeDmg(d, src, 0, null),
      slow: t => { self.slowT = Math.max(self.slowT, t); },
      blind: t => { self.blindT = Math.max(self.blindT, t); }
    };
  }
  start() { return Promise.resolve(); }
  close() { this.active = false; }
  present() { return true; }
  side() { return 0; }
  /* the player's state arrives here */
  send(s) {
    if (!s) return;
    if (this.seen === null) this.seen = maxId(s.hit);
    else if (Array.isArray(s.hit)) {
      for (const h of s.hit) if (Array.isArray(h) && fin(h[0]) && h[0] > this.seen) {
        this.seen = h[0];
        const w = WEAPONS[h[3]];
        this.takeDmg(clamp(+h[1] || 0, 0, 400), w ? w.name : 'Gun', h[2], [h[4], h[5]]);
      }
    }
    if (s.mi !== this.mi) { this.mi = s.mi; this.d = 0; this.dc = 0; this.kw = null; }
    if (this.shotSeen === undefined) this.shotSeen = maxId(s.sh);
    else if (Array.isArray(s.sh)) for (const h of s.sh) if (Array.isArray(h) && fin(h[0]) && h[0] > this.shotSeen) { this.shotSeen = h[0]; this.heardShot = true; }
    this.my = s;
  }
  takeDmg(d, src, head, from) {
    if (G.phase !== 'live' || this.dead || !this.active) return;
    applyDmg(this, d);
    if (from && fin(from[0]) && fin(from[1])) { this.lastSeen = [from[0], from[1]]; this.lastSeenT = this.time; this.alertT = 1.2; }
    if (this.hp <= 0) {
      this.hp = 0; this.dead = true; this.dc++; this.kw = [String(src).slice(0, 24), head ? 1 : 0]; this.plantP = this.defP = 0;
      if (this.role === 'def' || !BOMB.planted) this.loseRound();
    }
  }
  loseRound() { if (!this.lost) { this.lost = true; this.d++; } }
  pushBm(a) { this.bm.push([++this.ids].concat(a)); if (this.bm.length > 4) this.bm.shift(); }
  onRound(side) {
    const sp = SPAWNS[side], e = this.e;
    e.x = sp.x; e.z = sp.z + rnd(-3, 3); e.y = 0; e.vx = e.vy = e.vz = 0;
    this.yaw = sp.yaw; this.pitch = 0; this.hp = 100; this.ar = 50; this.dead = false; this.active = true; this.kw = null;
    const picks = this.dk === 'easy' ? [1, 3, 9] : this.dk === 'hard' ? [2, 2, 3, 10] : [2, 3, 1, 9, 10];
    this.w = picks[Math.floor(Math.random() * picks.length)]; this.ammo = WEAPONS[this.w].mag; this.reloadT = 0; this.fireT = 0;
    this.path = []; this.goal = -1; this.lastSeen = null; this.lastSeenT = -99; this.heardShot = false; this.prevP = null; this.reactedT = -1; this.fake = { left: Math.random() < 0.65 ? (Math.random() < 0.3 ? 2 : 1) : 0, at: rnd(0.6, 1.6), peek: 0 }; this.vis = false; this.blindT = 0; this.slowT = 0; this.alertT = 0;
    this.role = G.atk === side ? 'atk' : 'def'; this.lost = false; this.plantP = 0; this.defP = 0; this.obj = -1; this.holdT = 0; this.lookT = 0;
    this.site = Math.random() < 0.5 ? 0 : 1; this.lookYaw = sp.yaw;
  }
  turnToward(y, p, rate, dt) {
    const m = rate * dt, k = Math.min(1, dt * 12);
    this.yaw = wrapA(this.yaw + clamp(wrapA(y - this.yaw) * k, -m, m));
    this.pitch += clamp((p - this.pitch) * k, -m, m);
  }
  /* where the round plan wants the bot to stand */
  objective() {
    const e = this.e, S = SITES[this.site];
    if (this.role === 'atk') {
      if (!BOMB.planted) { if (this.obj < 0) this.obj = nodeIn(S.x0 + 1, S.z0 + 1, S.x1 - 1, S.z1 - 1); return this.obj; }
      // guard the bomb from a spot that can see it
      if (this.obj < 0 || this.objFor !== 'guard') {
        this.objFor = 'guard'; const b = BOMB.pos;
        for (let k = 0; k < 30; k++) {
          const n = nodeIn(b[0] - 12, b[2] - 12, b[0] + 12, b[2] + 12), nd = NAV[n], d = Math.hypot(nd.x - b[0], nd.z - b[2]);
          if (d > 5 && losClear([nd.x, 1.6, nd.z], [b[0], b[1] + 0.4, b[2]])) { this.obj = n; break; }
          this.obj = n;
        }
      }
      return this.obj;
    }
    if (BOMB.planted && !BOMB.defused) { if (this.objFor !== 'bomb') { this.objFor = 'bomb'; this.obj = nearestNode(BOMB.pos[0], BOMB.pos[2]); } return this.obj; }
    // defenders hold a site, and sometimes rotate to the other one
    if (this.obj < 0) { this.objFor = 'hold'; this.obj = nodeIn(S.x0 - 2, S.z0, S.x1 + 6, S.z1); this.holdT = rnd(14, 26); }
    return this.obj;
  }
  /* new information about the enemy: a defender may rotate to the site the noise came from */
  onIntel() {
    if (this.role !== 'def' || BOMB.planted || !this.lastSeen) return;
    let best = this.site, bd = 1e9;
    for (let i = 0; i < SITES.length; i++) {
      const S = SITES[i], d = Math.hypot(this.lastSeen[0] - (S.x0 + S.x1) / 2, this.lastSeen[1] - (S.z0 + S.z1) / 2);
      if (d < bd) { bd = d; best = i; }
    }
    if (best !== this.site && bd < 16 && Math.random() < 0.75) { this.site = best; this.obj = -1; this.holdT = rnd(14, 26); }
    else { this.lookYaw = Math.atan2(-(this.lastSeen[0] - this.e.x), -(this.lastSeen[1] - this.e.z)); this.lookT = rnd(2.5, 4); }
  }
  update(dt) {
    this.time += dt; const e = this.e, D = this.D, my = this.my, ph = G.phase;
    this.fireT -= dt; this.blindT -= dt; this.slowT -= dt; this.alertT -= dt;
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.ammo = WEAPONS[this.w].mag; }
    let wx = 0, wz = 0, wantFire = false, tdist = 0, acting = false;
    const W = WEAPONS[this.w];
    if (this.active && ph === 'live') {
      if (this.role === 'atk' && (BOMB.defused || (!BOMB.planted && G.liveT >= CFG.roundTime))) this.loseRound();
      if (this.role === 'def' && BOMB.exploded) this.loseRound();
    }
    if (this.active && !this.dead && ph === 'live' && my && Array.isArray(my.p)) {
      const c = +my.c || 0;
      const head = [my.p[0], my.p[1] + 1.65 - 0.51 * c, my.p[2]], chest = [my.p[0], my.p[1] + 1.15 - 0.4 * c, my.p[2]];
      const eye = [e.x, e.y + 1.62, e.z];
      const dx = chest[0] - eye[0], dz = chest[2] - eye[2]; tdist = Math.hypot(dx, chest[1] - eye[1], dz);
      let can = !my.dead && this.blindT <= 0 && tdist < 110 && (!my.ck || tdist < 6);
      if (can && this.alertT <= 0) { const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw); if ((dx * fx + dz * fz) / Math.max(0.01, Math.hypot(dx, dz)) < 0.5) can = false; }
      if (can) can = losClear(eye, chest) || losClear(eye, head);
      // hearing gives only a rough guess, and at most about once a second: running footsteps
      // within 16 m (walking and crouching are silent), gunshots within 35 m, plant or defuse within 25 m
      this.hearT = (this.hearT || 0) - dt;
      if (!can && !my.dead && this.hearT <= 0) {
        let err = 0;
        if (this.prevP) {
          const sp = Math.hypot(my.p[0] - this.prevP[0], my.p[2] - this.prevP[2]) / Math.max(dt, 1e-3);
          if (sp > 4.4 && sp < 20 && tdist < 16) err = 3;
        }
        if (this.heardShot && tdist < 35) err = 4;
        if (Array.isArray(my.ac) && tdist < 25) err = 2.5;
        if (err) { this.lastSeen = [my.p[0] + rnd(-err, err), my.p[2] + rnd(-err, err)]; this.lastSeenT = this.time; this.hearT = rnd(0.8, 1.4); }
      }
      this.heardShot = false;
      this.prevP = [my.p[0], my.p[1], my.p[2]];
      if (can) {
        this.plantP = this.defP = 0;
        const tgt = this.aimHead ? head : chest;
        this.lastSeen = [my.p[0], my.p[2]]; this.lastSeenT = this.time;
        if (!this.vis) { this.vis = true; this.reactT = D.react * rnd(0.8, 1.3); this.errX = rnd(-1, 1) * D.err; this.errY = rnd(-1, 1) * D.err * 0.6; this.aimHead = Math.random() < D.head; }
        this.reactT -= dt;
        const k = Math.exp(-dt * 2.4); this.errX *= k; this.errY *= k;
        const ax = tgt[0] - eye[0], ay = tgt[1] - eye[1], az = tgt[2] - eye[2];
        const wantYaw = Math.atan2(-ax, -az) + this.errX + rnd(-1, 1) * D.errMin * 0.5;
        const wantPitch = Math.atan2(ay, Math.hypot(ax, az)) + this.errY;
        this.turnToward(wantYaw, wantPitch, D.turn, dt);
        const off = Math.abs(wrapA(wantYaw - this.yaw)) + Math.abs(wantPitch - this.pitch);
        wantFire = this.reactT <= 0 && off < 0.05 + D.errMin;
        this.strafeT -= dt;
        if (this.strafeT <= 0) { this.strafeD = Math.random() < 0.5 ? -1 : 1; this.strafeT = rnd(0.35, 1.0); }
        const stopToShoot = D.stop && wantFire && this.fireT < 0.08;
        if (!stopToShoot) { wx = Math.cos(this.yaw) * this.strafeD * D.strafe; wz = -Math.sin(this.yaw) * this.strafeD * D.strafe; }
      } else {
        this.vis = false;
        if (this.lastSeen && this.time - this.lastSeenT < 1.0) this.turnToward(Math.atan2(-(this.lastSeen[0] - e.x), -(this.lastSeen[1] - e.z)), 0, D.turn, dt);
        // react to what it saw or heard the way a player would: defenders hold or rotate instead of
        // hunting you down, the defuser goes for the bomb, attackers only take close fights
        const fresh = this.lastSeen && this.time - this.lastSeenT < 6;
        if (fresh && this.lastSeenT !== this.reactedT) { this.reactedT = this.lastSeenT; this.onIntel(); }
        const near = fresh && Math.hypot(this.lastSeen[0] - e.x, this.lastSeen[1] - e.z);
        let busy = 0;
        if (this.role === 'def' && !BOMB.planted) busy = near < 9 ? 2.5 : 0;
        else if (this.role === 'atk' && !BOMB.planted) busy = near < 12 ? 2.5 : 0;
        else if (this.role === 'atk') busy = near < 10 ? 2 : 0;
        const chase = busy > 0 && this.time - this.lastSeenT < busy;
        let goal = chase ? nearestNode(this.lastSeen[0], this.lastSeen[1]) : this.objective();
        if (chase && goal === this.goal && !this.path.length) { this.lastSeenT = -99; goal = this.objective(); }
        this.repathT = (this.repathT || 0) - dt;
        if (goal !== this.goal && this.repathT <= 0) { this.goal = goal; this.repathT = 0.4; this.path = findPath(nearestNode(e.x, e.z), goal); }
        const there = !this.path.length && goal === this.goal;
        if (this.path.length) {
          const n = NAV[this.path[0]], ddx = n.x - e.x, ddz = n.z - e.z, dd = Math.hypot(ddx, ddz);
          if (dd < 0.8) this.path.shift(); else { wx = ddx / dd; wz = ddz / dd; }
          if (wx || wz) this.turnToward(Math.atan2(-wx, -wz), 0, D.turn * 0.6, dt);
        } else if (there && !chase) {
          // at the objective: plant, defuse, guard or hold
          if (this.role === 'atk' && !BOMB.planted && siteAt(e.x, e.z) >= 0 && e.ground) {
            acting = true; this.plantP += dt / CFG.plantTime;
            if (this.plantP >= 1) { this.plantP = 0; this.pushBm([1, r2(e.x), r2(e.y), r2(e.z), siteAt(e.x, e.z)]); }
          } else if (this.role === 'def' && BOMB.planted && !BOMB.defused && !BOMB.exploded && Math.hypot(e.x - BOMB.pos[0], e.z - BOMB.pos[2]) < 1.6 && e.ground && this.fake.peek > 0) {
            // fake defuse: let go of the bomb and check the angle the attacker would swing from
            this.fake.peek -= dt; this.defP = 0;
            const ref = this.lastSeen ? Math.atan2(-(this.lastSeen[0] - e.x), -(this.lastSeen[1] - e.z)) : this.yaw;
            this.turnToward(ref, 0, D.turn * 0.8, dt);
          } else if (this.role === 'def' && BOMB.planted && !BOMB.defused && !BOMB.exploded && Math.hypot(e.x - BOMB.pos[0], e.z - BOMB.pos[2]) < 1.6 && e.ground) {
            acting = true; this.defP += dt / CFG.defuseTime; this.turnToward(Math.atan2(-(BOMB.pos[0] - e.x), -(BOMB.pos[2] - e.z)), -0.6, D.turn * 0.5, dt);
            const spare = BOMB.t - CFG.defuseTime * (1 - this.defP);
            if (this.fake.left > 0 && this.defP * CFG.defuseTime >= this.fake.at && spare > 3) { this.fake.left--; this.fake.peek = rnd(1.2, 2.6); this.fake.at = rnd(0.6, 1.6); }
            if (this.defP >= 1) { this.defP = 0; this.pushBm([2]); }
          } else if (this.role === 'def' && BOMB.planted && !BOMB.defused) {
            const d = Math.hypot(e.x - BOMB.pos[0], e.z - BOMB.pos[2]);
            if (d > 1.2) { wx = (BOMB.pos[0] - e.x) / d; wz = (BOMB.pos[2] - e.z) / d; this.turnToward(Math.atan2(-wx, -wz), 0, D.turn * 0.6, dt); }
          } else {
            // hold an angle: face where the enemy will come from, glance around now and then
            this.lookT -= dt; this.holdT -= dt;
            if (this.lookT <= 0) {
              this.lookT = rnd(2, 5);
              const ref = this.role === 'atk' && BOMB.planted ? Math.atan2(-(BOMB.pos[0] - e.x), -(BOMB.pos[2] - e.z)) : this.role === 'def' ? Math.PI / 2 * (SPAWNS[G.atk].x < 0 ? 1 : -1) : this.yaw;
              this.lookYaw = ref + rnd(-0.7, 0.7);
            }
            this.turnToward(this.lookYaw, 0, D.turn * 0.4, dt);
            if (this.role === 'def' && !BOMB.planted && this.holdT <= 0) { if (Math.random() < 0.45) this.site = 1 - this.site; this.obj = -1; }
          }
        }
        if (!acting) { this.plantP = 0; this.defP = 0; }
        this.stuckT += dt;
        if (this.stuckT > 1.2) {
          if (Math.hypot(e.x - this.stuckP[0], e.z - this.stuckP[1]) < 0.4 && this.path.length) { this.goal = -1; this.path = []; this.repathT = 0; if (e.ground) e.vy = CFG.jumpV; }
          this.stuckT = 0; this.stuckP = [e.x, e.z];
        }
      }
      if (this.blindT > 0) { wx = Math.sin(this.yaw) * 0.7; wz = Math.cos(this.yaw) * 0.7; wantFire = false; }
    }
    // movement
    let speed = CFG.run * (this.slowT > 0 ? 0.5 : 1);
    if (this.dead || !this.active || ph !== 'live' || acting) { wx = 0; wz = 0; }
    this.acting = acting;
    const tx = wx * speed, tz = wz * speed;
    if (e.ground) {
      const a = (wx || wz ? CFG.gAccel : CFG.gDecel) * dt, ddx = tx - e.vx, ddz = tz - e.vz, dd = Math.hypot(ddx, ddz);
      if (dd <= a) { e.vx = tx; e.vz = tz; } else { e.vx += ddx / dd * a; e.vz += ddz / dd * a; }
    }
    if (!this.dead) moveBody(e, dt);
    if (wantFire) this.fire(tdist);
    if (this.ammo <= 0 && this.reloadT <= 0) this.reloadT = WEAPONS[this.w].reload;
    if (!this.vis && this.ammo < W.mag * 0.4 && this.reloadT <= 0 && this.time - this.lastSeenT > 2) this.reloadT = W.reload;
    if (this.cb) this.cb(this.state());
  }
  fire(tdist) {
    const W = WEAPONS[this.w], my = this.my, e = this.e;
    if (this.fireT > 0 || this.reloadT > 0 || !my) return;
    if (this.ammo <= 0) { this.reloadT = W.reload; return; }
    this.ammo--;
    const far = tdist > 18 ? 1.6 : 1;
    this.fireT = W.rate * this.D.rateMul * far;
    this.spray = this.time - this.lastShotT < 0.35 ? this.spray + 1 : 0; this.lastShotT = this.time;
    const sp = Math.hypot(e.vx, e.vz), mf = clamp((sp - 0.9) / (CFG.run - 0.9), 0, 1);
    const spread = (W.spread + W.bloom * Math.min(this.spray, 10) + W.move * mf * 0.5) * Math.PI / 180;
    const eye = [e.x, e.y + 1.62, e.z], dir = coneDir(dirFrom(this.yaw, this.pitch), spread);
    const h = raycastWorld(eye, dir, 200); let end = h.hit ? h.t : 200, dmg = 0, head = 0;
    if (!my.dead && Array.isArray(my.p)) {
      const hb = charBoxes(my.p[0], my.p[1], my.p[2], +my.c || 0);
      const th = rayBox(eye, dir, hb.head, end), tb = rayBox(eye, dir, hb.body, end);
      if (th >= 0 && (tb < 0 || th <= tb)) { dmg = W.dmg * W.head; head = 1; end = th; }
      else if (tb >= 0) { dmg = W.dmg; end = tb; }
      if (end > W.range) dmg *= W.fall;
    }
    if (dmg > 0) { this.hit.push([++this.ids, Math.round(dmg), head, this.w, r2(e.x), r2(e.z)]); if (this.hit.length > 10) this.hit.shift(); }
    this.sh.push([++this.ids, r2(eye[0] + dir[0] * end), r2(eye[1] + dir[1] * end), r2(eye[2] + dir[2] * end), this.w]);
    if (this.sh.length > 4) this.sh.shift();
  }
  state() {
    const e = this.e;
    return {
      sid: this.sid, n: 'Bot (' + this.dk + ')', h: this.hero, mi: this.mi, d: this.d, hb: ++this.hb,
      p: [r2(e.x), r2(e.y), r2(e.z)], r: [r3(this.yaw), r3(this.pitch)], c: this.acting && !this.dead ? 1 : 0, dc: this.dc,
      bm: this.bm.slice(), ac: this.plantP > 0 ? [1, r2(this.plantP)] : this.defP > 0 ? [2, r2(this.defP)] : 0, w: this.w, sk: this.sk, rl: this.reloadT > 0 ? Math.max(0, Math.min(1, 1 - this.reloadT / WEAPONS[this.w].reload)) : 0,
      hp: Math.max(0, Math.ceil(this.hp)), ar: Math.ceil(this.ar), dead: this.dead ? 1 : 0, ck: 0,
      sh: this.sh.slice(), hit: this.hit.slice(), u: [], trig: [], kw: this.kw
    };
  }
}
