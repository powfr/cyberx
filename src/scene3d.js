// CyberX — scène 3D de la page d'accueil « Ruines » : une rue abandonnée dans le brouillard,
// des lampadaires qui grésillent et des silhouettes de zombies qui titubent.
// Petit moteur WebGL maison (aucune dépendance) : tout est fait de cubes transformés,
// l'éclairage (lune + lampadaires) et le brouillard sont calculés dans le shader.
// Renvoie false si WebGL n'est pas disponible (la page garde alors le décor 2D).
window.startScene3D = function (canvas, opts) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return false;
  const calm = !!opts.calm;

  // ---------------- Shaders ----------------
  const VS = `
    attribute vec3 aPos; attribute vec3 aNor;
    uniform mat4 uModel; uniform mat4 uViewProj;
    varying vec3 vWorld; varying vec3 vNor; varying vec3 vLocal;
    void main() {
      vec4 w = uModel * vec4(aPos, 1.0);
      vWorld = w.xyz; vLocal = aPos;
      vNor = normalize(mat3(uModel) * aNor);
      gl_Position = uViewProj * w;
    }`;
  const FS = `
    precision mediump float;
    varying vec3 vWorld; varying vec3 vNor; varying vec3 vLocal;
    uniform vec3 uColor; uniform float uKind; uniform float uSeed; uniform float uTime;
    uniform vec3 uCam; uniform vec3 uFog; uniform float uFogDensity;
    uniform vec3 uLightPos[4]; uniform vec3 uLightCol[4];
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
    void main() {
      vec3 n = normalize(vNor);
      vec3 base = uColor;
      vec3 emissive = vec3(0.0);
      // Façades : fenêtres procédurales, presque toutes mortes, quelques lueurs qui tremblent.
      if (uKind > 0.5 && uKind < 1.5 && abs(n.y) < 0.5) {
        float u = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
        vec2 cell = floor(vec2(u / 1.7, vWorld.y / 2.9));
        vec2 f = fract(vec2(u / 1.7, vWorld.y / 2.9));
        float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.82) * step(3.2, vWorld.y);
        float h = hash(cell + uSeed);
        base *= 0.75 + 0.5 * noise(vWorld.xy * 0.7 + uSeed); // taches, crasse
        if (win > 0.5) {
          if (h > 0.955) emissive = vec3(1.0, 0.62, 0.25) * (0.55 + 0.45 * step(0.25, fract(sin(uTime * (1.0 + h * 3.0) + h * 50.0))));
          else base = mix(base * 0.25, vec3(0.05, 0.06, 0.06), step(0.6, h)); // vitres noires ou soufflées
        }
      }
      // Chaussée : asphalte fissuré, ligne centrale effacée, flaques.
      if (uKind > 1.5 && uKind < 2.5) {
        float nn = noise(vWorld.xz * 1.3);
        base *= 0.7 + 0.45 * nn;
        float crack = smoothstep(0.03, 0.0, abs(noise(vWorld.xz * 0.35) - 0.5));
        base *= 1.0 - 0.3 * crack;
        float dash = step(abs(vWorld.x), 0.08) * step(fract(vWorld.z / 6.0), 0.5) * step(0.35, noise(vWorld.xz * 2.0));
        base = mix(base, vec3(0.62, 0.55, 0.36), dash * 0.6);
      }
      // Lampes allumées.
      if (uKind > 2.5) emissive = uColor;
      // Éclairage : un peu de lune froide + les lampadaires (orangés).
      vec3 light = vec3(0.075, 0.09, 0.095) + vec3(0.17, 0.2, 0.24) * max(dot(n, normalize(vec3(-0.4, 0.8, 0.3))), 0.0);
      for (int i = 0; i < 4; i++) {
        vec3 d = uLightPos[i] - vWorld;
        float dist2 = dot(d, d);
        float lamb = max(dot(n, normalize(d)), 0.0) * 0.85 + 0.15;
        light += uLightCol[i] * lamb / (1.0 + 0.055 * dist2);
      }
      vec3 col = base * light + emissive;
      float dist = length(vWorld - uCam);
      float fog = 1.0 - exp(-pow(dist * uFogDensity, 1.6));
      // Le brouillard s'éclaire autour des lampes (halo volumétrique simplifié).
      vec3 fogCol = uFog;
      for (int i = 0; i < 4; i++) {
        vec3 d = uLightPos[i] - (uCam + normalize(vWorld - uCam) * min(dist, length(uLightPos[i] - uCam)));
        fogCol += uLightCol[i] * 0.08 / (1.0 + 0.5 * dot(d, d));
      }
      gl_FragColor = vec4(mix(col, fogCol, clamp(fog, 0.0, 1.0)), 1.0);
    }`;
  function shader(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  const prog = gl.createProgram();
  const vs = shader(gl.VERTEX_SHADER, VS), fs = shader(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return false;
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(prog)); return false; }
  gl.useProgram(prog);
  const U = {};
  ['uModel', 'uViewProj', 'uColor', 'uKind', 'uSeed', 'uTime', 'uCam', 'uFog', 'uFogDensity'].forEach((n) => U[n] = gl.getUniformLocation(prog, n));
  const uLightPos = gl.getUniformLocation(prog, 'uLightPos'), uLightCol = gl.getUniformLocation(prog, 'uLightCol');

  // ---------------- Cube unité ----------------
  const P = [], N = [], I = [];
  const faces = [[0,0,1],[0,0,-1],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0]];
  faces.forEach(([x, y, z], f) => {
    const u = x ? [0,1,0] : [1,0,0], v = x ? [0,0,1] : (y ? [0,0,1] : [0,1,0]);
    const base = P.length / 3;
    for (const [a, b] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      P.push((x + a * u[0] + b * v[0]) / 2, (y + a * u[1] + b * v[1]) / 2, (z + a * u[2] + b * v[2]) / 2);
      N.push(x, y, z);
    }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  function buf(target, data) { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; }
  buf(gl.ARRAY_BUFFER, new Float32Array(P));
  const aPos = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
  buf(gl.ARRAY_BUFFER, new Float32Array(N));
  const aNor = gl.getAttribLocation(prog, 'aNor'); gl.enableVertexAttribArray(aNor); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 0, 0);
  buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I));
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.disable(gl.CULL_FACE);

  // ---------------- Matrices (colonnes) ----------------
  const M = {
    id: () => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]),
    mul(a, b) { const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      return o; },
    t: (m, x, y, z) => M.mul(m, new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1])),
    s: (m, x, y, z) => M.mul(m, new Float32Array([x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1])),
    rx: (m, a) => { const c = Math.cos(a), s = Math.sin(a); return M.mul(m, new Float32Array([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1])); },
    ry: (m, a) => { const c = Math.cos(a), s = Math.sin(a); return M.mul(m, new Float32Array([c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1])); },
    rz: (m, a) => { const c = Math.cos(a), s = Math.sin(a); return M.mul(m, new Float32Array([c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1])); },
    persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2);
      return new Float32Array([t / asp,0,0,0, 0,t,0,0, 0,0,(f + n) / (n - f),-1, 0,0,2 * f * n / (n - f),0]); },
    look(e, c, up) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0,
        -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
    },
  };

  function rnd(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const r = rnd(1337);
  const hex = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];

  // ---------------- Le décor (statique) ----------------
  // Chaque élément : matrice, couleur, type (0 = normal, 1 = façade, 2 = chaussée, 3 = lumière), graine.
  const statics = [];
  function box(x, y, z, sx, sy, sz, color, kind = 0, rot = [0, 0, 0], seed = 0) {
    let m = M.t(M.id(), x, y, z);
    if (rot[1]) m = M.ry(m, rot[1]); if (rot[0]) m = M.rx(m, rot[0]); if (rot[2]) m = M.rz(m, rot[2]);
    statics.push({ m: M.s(m, sx, sy, sz), c: color, k: kind, seed });
  }
  const STREET = 150; // longueur de rue modélisée (vers -z)
  box(0, -0.05, -STREET / 2 + 10, 9, 0.1, STREET + 30, hex(0x2a2c2b), 2);         // chaussée
  for (const side of [-1, 1]) {
    box(side * 6.2, 0.08, -STREET / 2 + 10, 3.4, 0.26, STREET + 30, hex(0x3b3a36)); // trottoir
    box(side * 4.55, 0.12, -STREET / 2 + 10, 0.18, 0.3, STREET + 30, hex(0x4a4842)); // bordure
    // Immeubles en ruine, collés les uns aux autres.
    let z = 14;
    while (z > -STREET) {
      const depth = 7 + r() * 9, h = 7 + r() * 26, w = 10 + r() * 6;
      const x = side * (7.9 + w / 2);
      const tone = 0x2b2f30 + Math.floor(r() * 4) * 0x050403;
      box(x, h / 2, z - depth / 2, w, h, depth, hex(tone), 1, [0, 0, 0], r() * 100);
      // Toit effondré : blocs inclinés.
      if (r() < 0.6) box(x - side * r() * 2, h + 0.6, z - depth * (0.3 + r() * 0.4), w * (0.3 + r() * 0.4), 1.6 + r() * 2, depth * 0.4, hex(tone), 0, [r() * 0.5, 0, (r() - 0.5) * 0.9]);
      // Lianes qui pendent le long de la façade.
      const vines = Math.floor(r() * 6);
      for (let i = 0; i < vines; i++) {
        const len = h * (0.25 + r() * 0.6);
        box(side * 7.88, h - len / 2, z - r() * depth, 0.08, len, 0.18 + r() * 0.35, hex(r() < 0.5 ? 0x2f4a2a : 0x3d5a32));
      }
      // Buissons au pied des murs.
      if (r() < 0.7) box(side * (7.6 - r() * 0.6), 0.45, z - r() * depth, 0.9 + r() * 1.2, 0.7 + r() * 0.8, 1.2 + r() * 2, hex(0x2c4027), 0, [0, r() * 3, 0]);
      z -= depth + (r() < 0.15 ? 3 + r() * 5 : 0);
    }
  }
  // Voitures abandonnées (dont une renversée), gravats.
  const carColors = [0x5b2a24, 0x2f4a4a, 0x6e6450, 0x3a3a40, 0x4b3b2a];
  for (let i = 0; i < 11; i++) {
    const side = r() < 0.5 ? -1 : 1, z = 2 - i * (11 + r() * 6), x = side * (2.6 + r() * 1.5), yaw = (r() - 0.5) * 0.9, c = hex(carColors[i % 5]);
    const flipped = r() < 0.15 ? Math.PI : 0, tilt = (r() - 0.5) * 0.12;
    box(x, 0.55, z, 1.85, 0.75, 4.3, c, 0, [tilt, yaw, flipped]);
    box(x - Math.sin(yaw) * 0.2, flipped ? 0.0 : 1.12, z - Math.cos(yaw) * 0.2, 1.6, 0.55, 2.2, hex(0x15191a), 0, [tilt, yaw, flipped]);
  }
  for (let i = 0; i < 70; i++) {
    const s = 0.2 + r() * 0.8;
    box((r() - 0.5) * 12, s / 3, 6 - r() * STREET, s, s * 0.6, s, hex(0x37352f), 0, [r(), r() * 3, r()]);
  }
  // Lampadaires.
  const lamps = [];
  for (let i = 0; i < 9; i++) {
    const side = i % 2 ? -1 : 1, z = 4 - i * 17, x = side * 4.9;
    box(x, 3.2, z, 0.14, 6.4, 0.14, hex(0x232524));
    box(x - side * 0.8, 6.35, z, 1.7, 0.1, 0.12, hex(0x232524));
    lamps.push({ x: x - side * 1.55, y: 6.2, z, on: r() < 0.65 || i === 1, phase: r() * 10 });
  }

  // ---------------- Les zombies ----------------
  const skin = [0x5f675a, 0x6b6a5c, 0x58604f], cloth = [0x2a2a26, 0x3a3326, 0x26302c, 0x332726, 0x2d3236];
  function spawn(z0) {
    const crossing = r() < 0.25;
    return {
      x: crossing ? (r() < 0.5 ? -7 : 7) : (r() - 0.5) * 7, z: z0 ?? -(28 + r() * 50),
      yaw: 0, crossing, dir: 0, speed: 0.35 + r() * 0.4, phase: r() * 10, limp: 0.4 + r() * 0.6,
      armsUp: r() < 0.45, lean: 0.15 + r() * 0.3, scale: 0.9 + r() * 0.2,
      skin: hex(skin[Math.floor(r() * 3)]), shirt: hex(cloth[Math.floor(r() * 5)]), pants: hex(cloth[Math.floor(r() * 5)]),
      wander: r() * 10,
    };
  }
  const zombies = [];
  for (let i = 0; i < 15; i++) zombies.push(spawn(-(2 + r() * 60)));
  zombies.forEach((zb) => { if (zb.crossing) zb.dir = zb.x < 0 ? 1 : -1; });

  function drawZombie(zb, t, draw) {
    const ph = t * zb.speed * 4.2 + zb.phase;
    const step = Math.sin(ph), bob = Math.abs(Math.cos(ph)) * 0.05;
    let root = M.t(M.id(), zb.x, bob, zb.z);
    root = M.ry(root, zb.yaw);
    root = M.s(root, zb.scale, zb.scale, zb.scale);
    root = M.rz(root, Math.sin(ph) * 0.07); // balancement
    // Jambes (l'une traîne).
    for (const [s, amp] of [[-1, 0.5], [1, 0.5 * zb.limp]]) {
      let m = M.t(root, s * 0.12, 0.95, 0);
      m = M.rx(m, step * s * amp);
      draw(M.s(M.t(m, 0, -0.47, 0), 0.15, 0.95, 0.17), zb.pants);
    }
    // Torse penché en avant.
    let torso = M.t(root, 0, 0.95, 0);
    torso = M.rx(torso, zb.lean + Math.sin(ph * 2) * 0.04);
    draw(M.s(M.t(torso, 0, 0.33, 0), 0.44, 0.66, 0.25), zb.shirt);
    // Tête qui ballotte.
    let head = M.t(torso, 0, 0.78, 0.02);
    head = M.rz(head, Math.sin(ph * 0.5 + 1) * 0.25 + 0.15);
    head = M.rx(head, 0.25);
    draw(M.s(M.t(head, 0, 0.1, 0), 0.23, 0.26, 0.24), zb.skin);
    // Bras : tendus en avant ou pendants.
    for (const s of [-1, 1]) {
      let a = M.t(torso, s * 0.28, 0.62, 0);
      const base = zb.armsUp ? -1.35 + Math.sin(ph + s) * 0.12 : -0.15 + Math.sin(ph + (s > 0 ? Math.PI : 0)) * 0.35;
      a = M.rx(a, base); a = M.rz(a, s * 0.12);
      draw(M.s(M.t(a, 0, -0.32, 0), 0.11, 0.64, 0.12), zb.shirt);
      draw(M.s(M.t(a, 0, -0.7, 0), 0.09, 0.14, 0.1), zb.skin); // main
    }
  }

  // ---------------- Rendu ----------------
  const fog = hex(0x161d1f);
  gl.clearColor(fog[0], fog[1], fog[2], 1);
  let W = 0, H = 0;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  resize();
  addEventListener('resize', resize);

  const lightPos = new Float32Array(12), lightCol = new Float32Array(12);
  let start = performance.now(), last = start, running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) { last = performance.now(); requestAnimationFrame(frame); } });

  function frame(now) {
    if (!running) return;
    if (canvas.clientWidth !== W || canvas.clientHeight !== H) resize();
    const t = (now - start) / 1000, dt = Math.min(0.1, (now - last) / 1000); last = now;

    // Caméra : avance et recule très lentement, léger balancement de la marche.
    const camZ = 8 + Math.sin(t * 0.045) * 5, camX = 0.8 + Math.sin(t * 0.13) * 0.35;
    const eye = [camX, 1.7 + Math.sin(t * 1.1) * 0.025, camZ];
    const target = [camX * 0.3 + Math.sin(t * 0.07) * 1.2, 1.75, camZ - 30];
    const vp = M.mul(M.persp(1.05, W / Math.max(H, 1), 0.1, 160), M.look(eye, target, [0, 1, 0]));
    gl.uniformMatrix4fv(U.uViewProj, false, vp);
    gl.uniform3fv(U.uCam, eye);
    gl.uniform3fv(U.uFog, fog);
    gl.uniform1f(U.uFogDensity, 0.034);
    gl.uniform1f(U.uTime, t);

    // Les 4 lampadaires allumés les plus proches ; le plus proche grésille avec l'ampoule de la page.
    const lit = opts.lit ? opts.lit() : 1;
    const near = lamps.filter((l) => l.on).sort((a, b) => Math.abs(a.z - camZ) - Math.abs(b.z - camZ)).slice(0, 4);
    near.forEach((l, i) => {
      const flick = i === 0 ? lit : (0.85 + 0.15 * Math.sin(t * 7 + l.phase) * Math.sin(t * 3.1 + l.phase));
      lightPos.set([l.x, l.y - 0.3, l.z], i * 3);
      lightCol.set([3.4 * flick, 2.0 * flick, 0.95 * flick], i * 3);
    });
    for (let i = near.length; i < 4; i++) lightCol.set([0, 0, 0], i * 3);
    gl.uniform3fv(uLightPos, lightPos); gl.uniform3fv(uLightCol, lightCol);

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const draw = (m, c, k = 0, seed = 0) => {
      gl.uniformMatrix4fv(U.uModel, false, m); gl.uniform3fv(U.uColor, c);
      gl.uniform1f(U.uKind, k); gl.uniform1f(U.uSeed, seed);
      gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
    };
    for (const o of statics) draw(o.m, o.c, o.k, o.seed);
    // Têtes de lampadaires : lumineuses si allumées.
    lamps.forEach((l) => {
      const i = near.indexOf(l);
      const k = i >= 0 ? lightCol[i * 3] / 3.4 : (l.on ? 0.9 : 0.05);
      draw(M.s(M.t(M.id(), l.x, l.y, l.z), 0.5, 0.14, 0.3), l.on ? [1.0 * k, 0.72 * k, 0.4 * k] : hex(0x1d1f1e), l.on ? 3 : 0);
    });

    // Les zombies avancent (vers la caméra ou en traversant la rue).
    for (let i = 0; i < zombies.length; i++) {
      const zb = zombies[i];
      if (!calm) {
        if (zb.crossing) { zb.x += zb.dir * zb.speed * dt * 0.8; zb.yaw = zb.dir * Math.PI / 2 + Math.sin(t * 0.3 + zb.wander) * 0.2; }
        else { zb.z += zb.speed * dt; zb.x += Math.sin(t * 0.25 + zb.wander) * dt * 0.15; zb.yaw = Math.sin(t * 0.3 + zb.wander) * 0.25; }
      }
      if (zb.z > camZ + 3 || Math.abs(zb.x) > 8.5) { zombies[i] = spawn(); if (zombies[i].crossing) zombies[i].dir = zombies[i].x < 0 ? 1 : -1; }
      drawZombie(zombies[i], t, draw);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
};
