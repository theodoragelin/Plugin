// The vault as a living web. Every point is a real note, every line a real link.
import * as THREE from '/lib/three/build/three.module.js';

const pointVert = `
attribute vec3 galaxy; attribute float size, bright, dim, heat, seed;
uniform float morph, time, level, think, px, scale;
varying float vB, vH, vD;
void main() {
  float m = smoothstep(0., 1., clamp(morph * 1.6 - seed * .6, 0., 1.));
  vec3 p = mix(position, galaxy, m);
  p *= 1. + level * .16 * sin(seed * 40. + time * 7.) + .008 * sin(time * .8 + seed * 6.28);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  float wave = think * smoothstep(.75, 1., sin(p.y * 4. - time * 3.2));
  vH = heat; vD = dim;
  vB = (bright + m * .22 + wave * .6 + level * .3) * smoothstep(-5.2, -2.4, mv.z);
  gl_PointSize = max(1.5, size * (1. + heat * 1.8 + m * .35) * px * scale / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const pointFrag = `
uniform vec3 ink, accent; uniform float glow;
varying float vB, vH, vD;
void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  if (d > 1.) discard;
  float core = smoothstep(.62, .3, d), halo = pow(1. - d, 2.) * glow;
  gl_FragColor = vec4(mix(ink, accent, clamp(vH, 0., 1.)), (core + halo) * clamp(vB + vH, 0., 1.) * mix(1., .12, vD));
}`;
const lineVert = `
attribute vec3 galaxy; attribute float dim, seed;
uniform float morph; varying float vA;
void main() {
  float m = smoothstep(0., 1., clamp(morph * 1.6 - seed * .6, 0., 1.));
  vec4 mv = modelViewMatrix * vec4(mix(position, galaxy, m), 1.);
  vA = smoothstep(-5., -2.6, mv.z) * (1. - dim) * (1. - .86 * m);
  gl_Position = projectionMatrix * mv;
}`;
const lineFrag = `uniform vec3 ink; uniform float alpha; varying float vA; void main() { gl_FragColor = vec4(ink, alpha * vA); }`;

const DIST = 3.7, FOV = 40;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const rand = n => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const onSphere = (i, n) => { const y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); };

export class Web {
  constructor(canvas, labels, { onHover, onPick }) {
    Object.assign(this, { canvas, labels, onHover, onPick, notes: [], near: [], shape: 'sphere', level: 0, mood: 'idle', box: { x: 0, y: 0, r: 200 }, selected: null });
    this.gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, .1, 20);
    this.camera.position.z = DIST;
    this.body = new THREE.Group(); this.scene.add(this.body);
    this.u = { morph: { value: 0 }, time: { value: 0 }, level: { value: 0 }, think: { value: 0 }, px: { value: 1 }, scale: { value: 1 }, ink: { value: new THREE.Color() }, accent: { value: new THREE.Color() }, glow: { value: .5 }, alpha: { value: .1 } };
    this.hotLine = { ...this.u, ink: this.u.accent, alpha: { value: .75 } };
    this.pointer = null; this.zoom = 1; this.heat = new Map();
    this.listen();
    addEventListener('resize', () => this.resize()); this.resize();
    this.last = performance.now();
    const loop = now => { requestAnimationFrame(loop); if (now - this.last < (this.busy() ? 14 : 30)) return; this.frame(Math.min(now - this.last, 100) / 1000); this.last = now; };
    requestAnimationFrame(loop);
  }
  busy() { return this.drag || this.mood !== 'idle' || this.heat.size || Math.abs(this.u.morph.value - (this.shape === 'galaxy')) > .001 || this.turnTo; }

  theme({ ink, accent, light }) {
    this.u.ink.value.set(ink); this.u.accent.value.set(accent);
    this.light = light; this.u.glow.value = light ? .12 : .5; this.u.alpha.value = light ? .13 : .11;
    this.blend();
  }
  blend() { const mode = this.light ? THREE.NormalBlending : THREE.AdditiveBlending; for (const o of this.body.children) { o.material.blending = mode; o.material.needsUpdate = true; } }

  load({ notes, links }) {
    for (const o of [...this.body.children]) { o.geometry.dispose(); o.material.dispose(); this.body.remove(o); }
    this.notes = notes; this.links = links; this.heat.clear();
    this.index = new Map(notes.map(n => [n.path, n.id]));
    this.near = notes.map(() => []);
    for (const [a, b] of links) { this.near[a].push(b); this.near[b].push(a); }
    const n = notes.length; if (!n) return;
    const groups = [...Map.groupBy(notes, x => x.group)].sort((a, b) => b[1].length - a[1].length);
    const spots = Array.from({ length: n }, (_, i) => onSphere(i, n)), free = new Set(spots.keys());
    const maxDeg = Math.max(...notes.map(x => x.degree), 1), now = Date.now();
    this.sphere = []; this.gal = [];
    this.groups = groups.map(([name, members], gi) => {
      const centre = onSphere(gi, groups.length);
      const near = [...free].sort((a, b) => spots[b].dot(centre) - spots[a].dot(centre)).slice(0, members.length);
      const byWeight = [...members].sort((a, b) => b.degree - a.degree); // best connected in the middle of its patch
      byWeight.forEach((m, k) => { free.delete(near[k]); this.sphere[m.id] = spots[near[k]].clone().multiplyScalar(.93 + .09 * rand(m.id) - .22 * Math.sqrt(m.degree / maxDeg)); });
      return { name, ids: members.map(m => m.id) };
    });
    // Galaxy: one arm per group (five arms), newest notes in the bright centre.
    const byAge = [...notes].sort((a, b) => b.mtime - a.mtime), arm = new Map(groups.map(([g], i) => [g, i % 5]));
    byAge.forEach((m, k) => {
      const r = .04 + 1.06 * Math.pow((k + 1) / n, .6), a = arm.get(m.group) * Math.PI * 2 / 5 + 3.4 * Math.log(r + .12) + (rand(m.id) + rand(m.id + 9) + rand(m.id + 5) - 1.5) * (.24 + .06 / r);
      this.gal[m.id] = new THREE.Vector3(Math.cos(a) * r, (rand(m.id + 3) - .5) * .13 * (1.25 - r), Math.sin(a) * r);
    });
    const v3 = (list, ids) => new THREE.BufferAttribute(new Float32Array(ids.flatMap(i => list[i].toArray())), 3);
    const f1 = arr => new THREE.BufferAttribute(new Float32Array(arr), 1);
    const ids = notes.map(x => x.id), days = x => Math.max(0, (now - x.mtime) / 864e5);
    const pts = new THREE.BufferGeometry();
    pts.setAttribute('position', v3(this.sphere, ids)); pts.setAttribute('galaxy', v3(this.gal, ids));
    const crowd = Math.min(1.25, Math.max(.6, Math.sqrt(1400 / n)));
    pts.setAttribute('size', f1(notes.map(x => crowd * (5.5 + 15 * Math.sqrt(x.degree / maxDeg)))));
    pts.setAttribute('bright', f1(notes.map(x => x.offloaded ? .16 : .34 + .62 * Math.exp(-days(x) / 21))));
    pts.setAttribute('dim', f1(ids.map(() => 0))); pts.setAttribute('heat', f1(ids.map(() => 0))); pts.setAttribute('seed', f1(ids.map(rand)));
    const mat = (vertexShader, fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false });
    this.points = new THREE.Points(pts, mat(pointVert, pointFrag, this.u));
    this.lines = this.makeLines(links, this.u); this.hot = this.makeLines([], this.hotLine);
    this.body.add(this.lines, this.hot, this.points);
    for (const o of this.body.children) o.frustumCulled = false;
    this.mat = mat; this.blend();
    this.labels.replaceChildren(...this.groups.map(g => Object.assign(document.createElement('span'), { textContent: g.name.replace(/[-_]/g, ' ') })));
    if (this.selected) this.select(this.selected.map(p => this.index.has(p) ? p : null).filter(Boolean), false);
  }
  makeLines(links, uniforms) {
    const g = new THREE.BufferGeometry(); this.setLines(g, links);
    return new THREE.LineSegments(g, new THREE.ShaderMaterial({ vertexShader: lineVert, fragmentShader: lineFrag, uniforms, transparent: true, depthTest: false, depthWrite: false }));
  }
  setLines(g, links) {
    const flat = links.flat(), buf = list => new THREE.BufferAttribute(new Float32Array(flat.flatMap(i => list[i].toArray())), 3), one = f => new THREE.BufferAttribute(new Float32Array(flat.map(f)), 1);
    g.setAttribute('position', buf(this.sphere)); g.setAttribute('galaxy', buf(this.gal)); g.setAttribute('seed', one(rand)); g.setAttribute('dim', one(() => 0));
    g.setDrawRange(0, flat.length);
  }

  place(box) { this.box = box; }
  setShape(shape) { this.shape = shape; const q = new THREE.Quaternion(); if (shape === 'galaxy') q.setFromEuler(new THREE.Euler(.95, 0, .18)); this.turnTo = q; }

  /** Highlight notes and their neighbours, and turn the first one to the front. */
  select(paths, turn = true) {
    this.selected = paths?.length ? paths : null;
    if (!this.points) return;
    const ids = (this.selected ?? []).map(p => this.index.get(p)).filter(i => i !== undefined), core = new Set(ids);
    const lit = new Set(ids.flatMap(i => [i, ...this.near[i]]));
    const dim = this.points.geometry.attributes.dim;
    for (let i = 0; i < dim.count; i++) dim.array[i] = lit.size && !lit.has(i) ? 1 : 0;
    dim.needsUpdate = true;
    const ld = this.lines.geometry.attributes.dim;
    this.links.forEach(([a, b], k) => { ld.array[k * 2] = ld.array[k * 2 + 1] = lit.size && !(lit.has(a) && lit.has(b)) ? .85 : 0; });
    ld.needsUpdate = true;
    this.litLinks = this.links.filter(([a, b]) => core.has(a) || core.has(b));
    this.setLines(this.hot.geometry, this.litLinks);
    this.core = core; this.heated = true;
    this.hotLine.alpha.value = Math.min(.8, 3.2 / Math.sqrt(this.litLinks.length + 1));
    if (turn && ids.length && this.shape === 'sphere') {
      const from = this.sphere[ids[0]].clone().normalize();
      this.turnTo = new THREE.Quaternion().setFromUnitVectors(from, new THREE.Vector3(.12, .1, 1).normalize());
    }
  }
  /** An agent is reading or writing this note right now. */
  touch(path) { const i = this.index?.get(path); if (i !== undefined) this.heat.set(i, 1); }

  resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio, 2);
    this.gl.setPixelRatio(dpr); this.gl.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.u.px.value = dpr;
  }
  frame(dt) {
    if (document.hidden) return;
    const calm = still.matches, u = this.u, ease = k => calm ? 1 : 1 - Math.exp(-dt * k);
    if (!calm) u.time.value += dt;
    u.morph.value += Math.sign((this.shape === 'galaxy') - u.morph.value) * Math.min(Math.abs((this.shape === 'galaxy') - u.morph.value), calm ? 1 : dt * .8);
    u.level.value += (this.level - u.level.value) * ease(12);
    u.think.value += ((this.mood === 'thinking' ? 1 : 0) - u.think.value) * ease(4);
    if (this.turnTo && !this.drag) { this.body.quaternion.slerp(this.turnTo, ease(3.2)); if (this.body.quaternion.angleTo(this.turnTo) < .01) this.turnTo = null; }
    else if (!this.drag && !calm && !this.selected && this.hover == null) this.body.rotateY(dt * (this.mood === 'thinking' ? .22 : .045));
    const unit = 2 * Math.tan(FOV * Math.PI / 360) * DIST / innerHeight, k = ease(5), b = this.box, s = b.r * unit * this.zoom;
    const p = this.body.position; p.x += ((b.x - innerWidth / 2) * unit - p.x) * k; p.y += ((innerHeight / 2 - b.y) * unit - p.y) * k;
    this.body.scale.setScalar(this.body.scale.x + (s - this.body.scale.x) * k);
    u.scale.value = this.body.scale.x * 2.3;
    if (this.points) {
      const heat = this.points.geometry.attributes.heat;
      for (const [i, v] of this.heat) { const next = v - dt / 6; if (next <= 0) this.heat.delete(i); else this.heat.set(i, next); }
      if (this.heat.size || this.heated || this.core?.size) { heat.array.fill(0); for (const i of this.core ?? []) heat.array[i] = .9; for (const [i, v] of this.heat) heat.array[i] = Math.max(heat.array[i], v); heat.needsUpdate = true; }
      this.heated = this.heat.size > 0;
      if (this.hover != null) { heat.array[this.hover] = 1; heat.needsUpdate = true; this.heated = true; }
    }
    this.gl.render(this.scene, this.camera);
    if (this.points) this.drawLabels();
  }
  world(i) { return new THREE.Vector3().lerpVectors(this.sphere[i], this.gal[i], this.shape === 'galaxy' ? 1 : 0).applyMatrix4(this.body.matrixWorld); }
  screen(v) { const p = v.clone().project(this.camera); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; }
  drawLabels() {
    if (!this.showLabels) return;
    const flat = this.shape === 'galaxy', taken = [];
    [...this.labels.children].forEach((el, gi) => {
      const g = this.groups[gi];
      g.mid ??= this.mean(this.sphere, g.ids).normalize().multiplyScalar(1.1);
      const v = (flat ? (g.far ??= this.gal[g.ids.toSorted((a, b) => this.gal[b].length() - this.gal[a].length())[Math.floor(g.ids.length * .12)]].clone().multiplyScalar(1.1)) : g.mid).clone().applyMatrix4(this.body.matrixWorld);
      const front = flat ? 1 : THREE.MathUtils.clamp((v.z - this.body.position.z) / this.body.scale.x * 3, 0, 1), [x, y] = this.screen(v);
      // Largest groups come first, so a small group gives way when two names would overlap.
      const wide = g.name.length * 4 + 14, clash = taken.some(([tx, ty, tw]) => Math.abs(tx - x) < tw + wide && Math.abs(ty - y) < 20);
      const show = front > .05 && !clash && g.ids.length >= Math.min(8, this.notes.length / 20) && y > 92 && y < innerHeight - 96;
      if (show) taken.push([x, y, wide]);
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; el.style.opacity = show ? (this.selected ? front * .25 : front) : 0;
    });
  }
  mean(list, ids) { return ids.reduce((a, i) => a.add(list[i]), new THREE.Vector3()).divideScalar(ids.length); }
  pick(x, y) {
    if (!this.points) return null;
    let best = null, top = 14;
    for (let i = 0; i < this.notes.length; i++) {
      const w = this.world(i); if (this.shape === 'sphere' && w.z < this.body.position.z - .1) continue;
      const [sx, sy] = this.screen(w), d = Math.hypot(sx - x, sy - y) - Math.min(this.notes[i].degree, 30) * .1;
      if (d < top) { top = d; best = i; }
    }
    return best;
  }
  listen() {
    const c = this.canvas; let moved = 0, wait = false;
    c.addEventListener('pointerdown', e => { this.drag = [e.clientX, e.clientY]; moved = 0; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', e => {
      if (this.drag) {
        const dx = e.clientX - this.drag[0], dy = e.clientY - this.drag[1]; moved += Math.abs(dx) + Math.abs(dy); this.drag = [e.clientX, e.clientY];
        if (moved > 4) { this.turnTo = null; this.setHover(null); this.body.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(dy * .006, dx * .006, 0))); }
      } else if (!wait) { wait = true; requestAnimationFrame(() => { wait = false; this.setHover(this.pick(e.clientX, e.clientY), e.clientX, e.clientY); }); }
    });
    const up = e => { if (this.drag && moved <= 4 && e.type === 'pointerup') { const i = this.pick(e.clientX, e.clientY); this.onPick(i == null ? null : this.notes[i]); } this.drag = null; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => this.setHover(null));
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom = Math.min(5, Math.max(.6, this.zoom * Math.exp(-e.deltaY * .0015))); }, { passive: false });
  }
  setHover(i, x, y) { this.hover = i; this.canvas.style.cursor = i == null ? 'grab' : 'pointer'; this.onHover(i == null ? null : this.notes[i], x, y); }
}
