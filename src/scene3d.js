// CyberX — page d'accueil « Ruines » : un quartier abandonné vu de dessus, en pixel art 3D.
// Moteur WebGL2 maison, sans dépendance :
// - tout le décor (des milliers de blocs) est fusionné en un seul maillage, dessiné en un appel ;
// - ombres de la lune (shadow map), lampadaires et lampe torche du survivant ;
// - textures procédurales (asphalte fissuré, flaques, trottoirs, toits, herbe, feuillage) ;
// - rendu en basse résolution agrandi en gros pixels, avec palette réduite et trame (Bayer).
// Renvoie false si WebGL2 n'est pas disponible (la page garde alors le décor 2D).
window.startScene3D = function (canvas, opts) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return false;
  const calm = !!opts.calm;
  // Taille d'un « pixel » à l'écran (un peu plus fins sur téléphone).
  const PIXEL = Math.min(window.innerWidth, window.innerHeight) < 700 ? 2 : 3;

  // ======================= Shaders =======================
  const VS = `#version 300 es
    in vec3 aPos; in vec3 aNor; in vec3 aCol; in float aKind; in float aSeed;
    uniform mat4 uModel, uViewProj, uLightVP;
    out vec3 vWorld; out vec3 vNor; out vec3 vCol; out float vKind; out float vSeed; out vec4 vShadow;
    void main() {
      vec4 w = uModel * vec4(aPos, 1.0);
      vWorld = w.xyz; vNor = normalize(mat3(uModel) * aNor); vCol = aCol; vKind = aKind; vSeed = aSeed;
      vShadow = uLightVP * w;
      gl_Position = uViewProj * w;
    }`;
  const FS = `#version 300 es
    precision highp float;
    in vec3 vWorld; in vec3 vNor; in vec3 vCol; in float vKind; in float vSeed; in vec4 vShadow;
    uniform sampler2D uShadowMap;
    uniform vec3 uMoonDir, uCam;
    uniform float uTime;
    uniform vec3 uLightPos[8]; uniform vec3 uLightCol[8];
    uniform vec3 uSpotPos, uSpotDir, uSpotCol;
    out vec4 outColor;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
    const float BAYER[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);

    void main() {
      vec3 n = normalize(vNor);
      vec3 col = vCol;
      vec3 emis = vec3(0.0);
      float wet = 0.0;
      int kind = int(vKind + 0.5);
      vec2 xz = vWorld.xz;
      bool top = n.y > 0.6;

      if (kind == 1) {                       // bâtiment : toit ou façade
        if (top) {
          col *= 0.78 + 0.35 * fbm(xz * 0.35 + vSeed);
          float tar = smoothstep(0.62, 0.66, fbm(xz * 0.22 + vSeed * 3.0));
          col = mix(col, vec3(0.09, 0.09, 0.1), tar * 0.7);
          float moss = smoothstep(0.58, 0.72, fbm(xz * 0.3 - vSeed));
          col = mix(col, vec3(0.2, 0.3, 0.14), moss * 0.85);
        } else {
          float u = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
          vec2 cell = floor(vec2(u / 1.8, vWorld.y / 3.0)), f = fract(vec2(u / 1.8, vWorld.y / 3.0));
          col *= 0.8 + 0.3 * noise(vec2(u, vWorld.y) * 1.3 + vSeed);
          float brick = step(0.92, fract(vWorld.y * 3.0)) + step(0.94, fract(u * 1.6 + floor(vWorld.y * 3.0) * 0.5));
          col *= 1.0 - 0.18 * clamp(brick, 0.0, 1.0);
          float win = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.85) * step(2.0, vWorld.y);
          float h = hash(cell + vSeed);
          if (win > 0.5) {
            if (h > 0.965) emis = vec3(1.0, 0.6, 0.25) * (0.6 + 0.4 * step(0.3, fract(sin(uTime * (1.0 + h * 3.0) + h * 40.0))));
            else col = h > 0.6 ? vec3(0.03, 0.035, 0.04) : col * 0.35;
          }
          col *= mix(0.55, 1.0, clamp(vWorld.y / 2.5, 0.0, 1.0)); // occlusion au pied des murs
          float vine = smoothstep(0.55, 0.75, fbm(vec2(u * 0.6, vWorld.y * 0.25) + vSeed)) * (1.0 - smoothstep(4.0, 12.0, vWorld.y));
          col = mix(col, vec3(0.17, 0.27, 0.12), vine * 0.9);
        }
      } else if (kind == 2) {                // chaussée
        col *= 0.75 + 0.4 * fbm(xz * 0.9);
        float crack = smoothstep(0.025, 0.0, abs(fbm(xz * 0.18) - 0.5));
        col *= 1.0 - 0.6 * crack;
        float weed = crack * step(0.6, hash(floor(xz * 3.0)));
        col = mix(col, vec3(0.2, 0.32, 0.13), weed);
        wet = smoothstep(0.6, 0.66, fbm(xz * 0.09 + 3.1));
      } else if (kind == 4) {                // trottoir en dalles
        vec2 t = fract(xz / 1.5);
        float joint = step(t.x, 0.06) + step(t.y, 0.06);
        col *= (0.85 + 0.25 * hash(floor(xz / 1.5))) * (1.0 - 0.35 * clamp(joint, 0.0, 1.0));
        col = mix(col, vec3(0.22, 0.33, 0.15), smoothstep(0.62, 0.75, fbm(xz * 0.4)) * 0.8);
      } else if (kind == 5) {                // herbe haute
        col *= 0.7 + 0.5 * fbm(xz * 1.7);
        col *= 0.85 + 0.3 * hash(floor(xz * 6.0));
        col = mix(col, vec3(0.42, 0.4, 0.2), smoothstep(0.7, 0.8, fbm(xz * 0.5)) * 0.5); // herbe sèche
      } else if (kind == 6) {                // feuillage
        col *= 0.62 + 0.6 * fbm(xz * 1.4 + vWorld.y + vSeed);
      } else if (kind == 7) {                // gravats, terre
        col *= 0.6 + 0.6 * fbm(xz * 2.2 + vWorld.y * 2.0);
      } else if (kind == 8) {                // vitres
        col = vec3(0.05, 0.07, 0.09) + 0.08 * step(0.7, fract((xz.x + xz.y) * 0.8));
      } else if (kind == 3) {                // lumières
        emis = vCol;
      } else {
        col *= 0.88 + 0.22 * noise(xz * 2.0 + vWorld.y);
      }

      // ---- Lumière : lune (avec ombres), lampadaires, lampe torche ----
      vec3 sp = vShadow.xyz / vShadow.w * 0.5 + 0.5;
      float sh = 1.0;
      if (sp.x > 0.0 && sp.x < 1.0 && sp.y > 0.0 && sp.y < 1.0)
        sh = sp.z - 0.0015 > texture(uShadowMap, sp.xy).r ? 0.0 : 1.0;
      vec3 light = vec3(0.13, 0.13, 0.15);                               // ciel nocturne
      light += vec3(0.42, 0.45, 0.55) * max(dot(n, -uMoonDir), 0.0) * sh; // lune
      for (int i = 0; i < 8; i++) {
        vec3 d = uLightPos[i] - vWorld; float dd = dot(d, d);
        float fall = 1.0 / (1.0 + 0.035 * dd) * (1.0 - smoothstep(140.0, 300.0, dd));
        light += uLightCol[i] * fall * (0.35 + 0.65 * max(dot(n, normalize(d)), 0.0)) * (1.0 + wet);
      }
      vec3 sd = vWorld - uSpotPos; float sl = length(sd);
      float cone = smoothstep(0.86, 0.95, dot(sd / max(sl, 0.001), uSpotDir));
      light += uSpotCol * cone / (1.0 + 0.03 * sl * sl) * (0.4 + 0.6 * max(dot(n, -sd / max(sl, 0.001)), 0.0)) * (1.0 + wet);

      col = mix(col, vec3(0.04, 0.06, 0.08), wet * 0.6);                 // flaque : sombre…
      vec3 c = col * light + emis;
      c += wet * vec3(0.05, 0.07, 0.1) * sh;                             // …et reflet du ciel
      c = mix(c, vec3(0.09, 0.11, 0.12), clamp(0.18 - vWorld.y * 0.02, 0.0, 0.18)); // brume au ras du sol

      // ---- Pixel art : palette réduite + trame ordonnée ----
      ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.0));
      float b = BAYER[q.x + q.y * 4] / 16.0 - 0.5;
      const float LV = 9.0;
      c = pow(max(c, 0.0), vec3(0.8)) * 1.08;
      c = floor(c * LV + b * 0.6 + 0.5) / LV;
      outColor = vec4(c, 1.0);
    }`;
  const SVS = `#version 300 es
    in vec3 aPos; uniform mat4 uModel, uLightVP;
    void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;
  const SFS = `#version 300 es
    precision mediump float; out vec4 o; void main() { o = vec4(1.0); }`;

  function program(vsSrc, fsSrc) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vsSrc], [gl.FRAGMENT_SHADER, fsSrc]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNor'); gl.bindAttribLocation(p, 2, 'aCol');
    gl.bindAttribLocation(p, 3, 'aKind'); gl.bindAttribLocation(p, 4, 'aSeed');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return null; }
    return p;
  }
  const prog = program(VS, FS), sprog = program(SVS, SFS);
  if (!prog || !sprog) return false;
  const U = {}, SU = {};
  for (const n of ['uModel', 'uViewProj', 'uLightVP', 'uShadowMap', 'uMoonDir', 'uCam', 'uTime', 'uLightPos', 'uLightCol', 'uSpotPos', 'uSpotDir', 'uSpotCol'])
    U[n] = gl.getUniformLocation(prog, n);
  for (const n of ['uModel', 'uLightVP']) SU[n] = gl.getUniformLocation(sprog, n);

  // ======================= Maths =======================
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
    ortho(l, r, b, t, n, f) { return new Float32Array([2 / (r - l),0,0,0, 0,2 / (t - b),0,0, 0,0,-2 / (f - n),0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]); },
    look(e, c, up) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0,
        -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
    },
  };
  function rnd(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const r = rnd(4242);
  const hex = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
  const pick = (a) => a[Math.floor(r() * a.length)];

  // ======================= Cube unité =======================
  const CP = [], CN = [], CI = [];
  [[0,0,1],[0,0,-1],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0]].forEach(([x, y, z]) => {
    const u = x ? [0,1,0] : [1,0,0], v = x ? [0,0,1] : (y ? [0,0,1] : [0,1,0]);
    const base = CP.length / 3;
    for (const [a, b] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      CP.push((x + a * u[0] + b * v[0]) / 2, (y + a * u[1] + b * v[1]) / 2, (z + a * u[2] + b * v[2]) / 2); CN.push(x, y, z);
    }
    CI.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  // ======================= Décor fusionné =======================
  const B = { pos: [], nor: [], col: [], kind: [], seed: [], idx: [] };
  function addBox(m, color, kind = 0, seed = 0) {
    const base = B.pos.length / 3;
    for (let i = 0; i < 24; i++) {
      const x = CP[i * 3], y = CP[i * 3 + 1], z = CP[i * 3 + 2];
      B.pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      const nx = CN[i * 3], ny = CN[i * 3 + 1], nz = CN[i * 3 + 2];
      const a = m[0] * nx + m[4] * ny + m[8] * nz, b = m[1] * nx + m[5] * ny + m[9] * nz, c = m[2] * nx + m[6] * ny + m[10] * nz;
      const l = Math.hypot(a, b, c) || 1; B.nor.push(a / l, b / l, c / l);
      B.col.push(color[0], color[1], color[2]); B.kind.push(kind); B.seed.push(seed);
    }
    for (const i of CI) B.idx.push(base + i);
  }
  function box(x, y, z, sx, sy, sz, color, kind = 0, yaw = 0, rx = 0, rz = 0, seed = 0) {
    let m = M.t(M.id(), x, y, z);
    if (yaw) m = M.ry(m, yaw); if (rx) m = M.rx(m, rx); if (rz) m = M.rz(m, rz);
    addBox(M.s(m, sx, sy, sz), color, kind, seed);
  }

  // Plan du quartier : N × N pâtés de maisons séparés par des rues.
  const N = 6, BLK = 30, ST = 12, P = BLK + ST;
  const SIZE = N * P + ST, X0 = -SIZE / 2;
  const streets = []; for (let k = 0; k <= N; k++) streets.push(X0 + ST / 2 + k * P);
  const lamps = [];

  box(0, -0.1, 0, SIZE + 80, 0.2, SIZE + 80, hex(0x34363a), 2); // chaussée partout
  // Marquages : tirets au centre des rues, passages piétons aux carrefours, bouches d'égout.
  for (const s of streets) for (let k = 0; k < N; k++) {
    const a = X0 + ST + k * P;
    for (let d = a + 2; d < a + BLK - 1; d += 4.5) {
      if (r() < 0.8) box(s, 0.01, d, 0.18, 0.02, 2.2, hex(0x9b8c5a), 0);
      if (r() < 0.8) box(d, 0.01, s, 2.2, 0.02, 0.18, hex(0x9b8c5a), 0);
    }
    for (let j = -4; j <= 4; j += 1.1) {
      if (r() < 0.85) box(s + j, 0.01, a + 1.2, 0.55, 0.02, 1.8, hex(0x8f8d86), 0);
      if (r() < 0.85) box(a + 1.2, 0.01, s + j, 1.8, 0.02, 0.55, hex(0x8f8d86), 0);
    }
    if (r() < 0.5) box(s + (r() - 0.5) * 5, 0.02, a + BLK / 2, 0.9, 0.03, 0.9, hex(0x1d1e1f), 0);
  }

  const roofCols = [0x5d5b57, 0x4f5257, 0x6a645a, 0x575049, 0x4a4f4a];
  const wallCols = [0x6e5c4d, 0x5f6266, 0x7a6a58, 0x5a4e45, 0x6c6f6a, 0x7d5f4c];
  const green = [0x2f4a25, 0x3a5a2c, 0x29421f, 0x46652f];
  function tree(x, z, s = 1) {
    box(x, 1.4 * s, z, 0.35 * s, 2.8 * s, 0.35 * s, hex(0x3a2a1e), 0);
    const parts = 3 + Math.floor(r() * 3);
    for (let i = 0; i < parts; i++) {
      const w = (2.2 + r() * 1.6) * s;
      box(x + (r() - 0.5) * 2 * s, (2.8 + r() * 1.8) * s, z + (r() - 0.5) * 2 * s, w, w * 0.75, w, hex(pick(green)), 6, r() * 3, 0, 0, r() * 9);
    }
  }
  function car(x, z, yaw, burnt) {
    const c = burnt ? [0.08, 0.075, 0.07] : hex(pick([0x6b2c25, 0x2f5254, 0x8a7d62, 0x3d4047, 0x5b4630, 0x29435e, 0x7b7768]));
    box(x, 0.55, z, 1.9, 0.7, 4.4, c, burnt ? 7 : 0, yaw, (r() - 0.5) * 0.06);
    const m = M.ry(M.t(M.id(), x, 1.12, z), yaw);
    addBox(M.s(M.t(m, 0, 0, -0.15), 1.62, 0.5, 2.2), burnt ? c : c.map((v) => v * 1.12), burnt ? 7 : 0);
    addBox(M.s(M.t(m, 0, 0.02, 0.98), 1.5, 0.42, 0.06), [0, 0, 0], burnt ? 7 : 8);  // pare-brise
    addBox(M.s(M.t(m, 0, 0.02, -1.28), 1.5, 0.42, 0.06), [0, 0, 0], burnt ? 7 : 8);
    const wm = M.ry(M.t(M.id(), x, 0.35, z), yaw);
    for (const [wx, wz] of [[-0.95, 1.4], [0.95, 1.4], [-0.95, -1.4], [0.95, -1.4]]) addBox(M.s(M.t(wm, wx, 0, wz), 0.28, 0.7, 0.7), hex(0x141414), 0);
  }

  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const bx = X0 + ST + i * P + BLK / 2, bz = X0 + ST + j * P + BLK / 2;
    box(bx, 0.08, bz, BLK, 0.16, BLK, hex(0x6f6b63), 4);                // trottoir
    for (const [lx, lz] of [[-1, -1], [1, 1]]) {                          // lampadaires
      const x = bx + lx * (BLK / 2 - 0.6), z = bz + lz * (BLK / 2 - 0.6);
      box(x, 3.2, z, 0.16, 6.4, 0.16, hex(0x2b2d2e), 0);
      const on = r() < 0.6;
      box(x, 6.35, z, 0.6, 0.16, 0.6, on ? [1.0, 0.75, 0.42] : hex(0x222322), on ? 3 : 0);
      lamps.push({ x, y: 6.1, z, on, ph: r() * 9 });
    }
    for (let k = 0; k < 3; k++) if (r() < 0.55) tree(bx + (r() - 0.5) * (BLK - 3), bz + (r() < 0.5 ? -1 : 1) * (BLK / 2 - 1.2), 0.8);
    const type = r(), lot = BLK - 4;
    if (type < 0.16) {
      // Parc à l'abandon : herbes hautes, arbres, banc.
      box(bx, 0.2, bz, lot, 0.12, lot, hex(0x3b5a2c), 5);
      for (let k = 0; k < 9; k++) tree(bx + (r() - 0.5) * (lot - 4), bz + (r() - 0.5) * (lot - 4), 0.9 + r() * 0.5);
      for (let k = 0; k < 14; k++) box(bx + (r() - 0.5) * lot, 0.45, bz + (r() - 0.5) * lot, 0.8 + r() * 1.5, 0.5 + r() * 0.6, 0.8 + r() * 1.5, hex(pick(green)), 6, r() * 3);
      box(bx + 3, 0.5, bz - 2, 2.4, 0.15, 0.7, hex(0x5a4330), 0);
    } else if (type < 0.27) {
      // Parking : voitures abandonnées.
      box(bx, 0.17, bz, lot, 0.04, lot, hex(0x3a3b3d), 2);
      for (let k = -2; k <= 2; k++) for (const side of [-1, 1]) {
        box(bx + k * 4.4 + 2.2, 0.2, bz + side * 4, 0.12, 0.02, 5, hex(0x9a988f), 0);
        if (r() < 0.6) car(bx + k * 4.4, bz + side * 4.2, (r() - 0.5) * 0.3 + (side > 0 ? Math.PI : 0), r() < 0.15);
      }
    } else if (type < 0.38) {
      // Immeuble effondré : murs éventrés et montagne de gravats.
      box(bx, 1.4, bz, lot * 0.8, 2.8, lot * 0.7, hex(0x5c554c), 7, r() * 0.4, 0.05, -0.04);
      for (let k = 0; k < 26; k++) {
        const s = 0.5 + r() * 1.3;
        box(bx + (r() - 0.5) * lot, 2 + r() * 2.5, bz + (r() - 0.5) * lot, s, s * 0.6, s, hex(pick([0x6e665a, 0x5b544a, 0x7a6c5c])), 7, r() * 3, r(), r());
      }
      box(bx - lot / 2 + 1, 5, bz, 1.2, 10, lot * 0.6, hex(pick(wallCols)), 1, 0, 0, 0.06, r() * 9);
      for (let k = 0; k < 5; k++) box(bx + (r() - 0.5) * lot, 0.4, bz + (r() - 0.5) * lot, 2, 0.7, 2, hex(pick(green)), 6);
    } else {
      // 1 à 3 immeubles avec toits détaillés.
      const count = 1 + Math.floor(r() * 3);
      for (let k = 0; k < count; k++) {
        const w = count === 1 ? lot : lot / count - 1, x = count === 1 ? bx : bx - lot / 2 + (k + 0.5) * (lot / count);
        const d = lot * (0.7 + r() * 0.3), h = 4 + r() * 9, z = bz + (r() - 0.5) * (lot - d);
        const seed = r() * 50;
        box(x, h / 2, z, w, h, d, hex(pick(wallCols)), 1, 0, 0, 0, seed);
        box(x, h + 0.01, z, w - 0.2, 0.02, d - 0.2, hex(pick(roofCols)), 1, 0, 0, 0, seed);
        for (const [ex, ez, sx, sz] of [[0, d / 2, w, 0.3], [0, -d / 2, w, 0.3], [w / 2, 0, 0.3, d], [-w / 2, 0, 0.3, d]])
          if (r() < 0.85) box(x + ex, h + 0.35, z + ez, sx, 0.7, sz, hex(0x5b5852), 0);
        const items = 2 + Math.floor(r() * 5);
        for (let q = 0; q < items; q++) {
          const ix = x + (r() - 0.5) * (w - 3), iz = z + (r() - 0.5) * (d - 3), what = r();
          if (what < 0.4) box(ix, h + 0.5, iz, 1.4, 0.9, 1.1, hex(0x8c8c88), 0, r() * 0.2);                       // climatiseur
          else if (what < 0.55) {                                                                                 // château d'eau
            for (const [a, b] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) box(ix + a, h + 1, iz + b, 0.12, 2, 0.12, hex(0x3b3026), 0);
            box(ix, h + 2.8, iz, 2.2, 2, 2.2, hex(0x5d4632), 0);
          }
          else if (what < 0.7) box(ix, h + 1.2, iz, 2.6, 2.4, 2.8, hex(pick(wallCols)), 0);                     // cage d'escalier
          else if (what < 0.82) box(ix, h + 0.05, iz, 1.8, 0.08, 1.8, [0.02, 0.02, 0.02], 0);                   // trou dans le toit
          else if (what < 0.92) box(ix, h + 0.15, iz, 2.5, 0.15, 1.4, hex(0x22324a), 8, 0, -0.3);             // panneau solaire
          else box(ix, h + 0.35, iz, 1.5 + r() * 2, 0.6, 1.5 + r() * 2, hex(pick(green)), 6);                 // végétation
        }
      }
    }
    for (let k = 0; k < 6; k++) box(bx + (r() - 0.5) * BLK, 0.3, bz + (r() < 0.5 ? -1 : 1) * (BLK / 2 - 1.6) + (r() - 0.5), 0.4 + r() * 0.6, 0.3 + r() * 0.3, 0.4 + r() * 0.6,
      hex(pick([0x4a4036, 0x2e3a42, 0x5a5048, 0x3a2f2a, 0x6b6358])), 0, r() * 3);
  }
  // Rues : voitures, bus, barricades de sacs de sable, gravats.
  for (let k = 0; k < 44; k++) {
    const s = pick(streets), along = X0 + r() * SIZE, horiz = r() < 0.5, off = (r() < 0.5 ? -1 : 1) * (1.6 + r() * 2.6);
    car(horiz ? along : s + off, horiz ? s + off : along, (horiz ? Math.PI / 2 : 0) + (r() - 0.5) * 0.7 + (r() < 0.5 ? Math.PI : 0), r() < 0.2);
  }
  for (let k = 0; k < 4; k++) {
    const s = pick(streets), along = X0 + r() * SIZE, horiz = r() < 0.5;
    const x = horiz ? along : s + 2, z = horiz ? s + 2 : along, yaw = (horiz ? Math.PI / 2 : 0) + (r() - 0.5) * 0.25;
    box(x, 1.5, z, 2.6, 2.6, 11, hex(r() < 0.5 ? 0xa4874a : 0x6c7a7c), 0, yaw);
    const m = M.ry(M.t(M.id(), x, 2.0, z), yaw);
    for (let w = -4.5; w <= 4.5; w += 1.5) { addBox(M.s(M.t(m, 1.31, 0, w), 0.04, 0.8, 1.1), [0, 0, 0], 8); addBox(M.s(M.t(m, -1.31, 0, w), 0.04, 0.8, 1.1), [0, 0, 0], 8); }
  }
  for (let k = 0; k < 7; k++) {
    const s = pick(streets), along = X0 + ST + Math.floor(r() * N) * P + r() * BLK, horiz = r() < 0.5;
    for (let q = -5; q <= 5; q += 0.9) {
      const x = horiz ? along + (r() - 0.5) * 0.3 : s + q, z = horiz ? s + q : along + (r() - 0.5) * 0.3;
      box(x, 0.3, z, 0.85, 0.55, 0.85, hex(0x8f7f5c), 0, r() * 0.3);
      if (r() < 0.6) box(x, 0.8, z, 0.8, 0.45, 0.8, hex(0x9a8a64), 0, r() * 0.3);
    }
  }
  for (let k = 0; k < 160; k++) {
    const s = 0.2 + r() * 0.7;
    box(X0 + r() * SIZE, s * 0.25, X0 + r() * SIZE, s, s * 0.5, s, hex(pick([0x4e4a44, 0x5d5850, 0x3d3a35])), 7, r() * 3, r() * 0.5, r() * 0.5);
  }

  function upload(attrs, idx) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    attrs.forEach(([loc, data, size]) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    });
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }
  const world = upload([[0, B.pos, 3], [1, B.nor, 3], [2, B.col, 3], [3, B.kind, 1], [4, B.seed, 1]], B.idx);
  const cube = upload([[0, CP, 3], [1, CN, 3]], CI); // couleur et type donnés à chaque dessin

  // ======================= Ombres de la lune =======================
  const SM = 2048;
  const shadowTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadowTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SM, SM, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
    gl.texParameteri(gl.TEXTURE_2D, p, v);
  const shadowFB = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const moonDir = (() => { const v = [-0.45, -1, -0.3]; const l = Math.hypot(...v); return v.map((x) => x / l); })();

  // ======================= Zombies et survivant =======================
  // Ils marchent sur la grille des rues ; aux carrefours, ils changent parfois de direction.
  const skins = [0x6f7863, 0x7c7a66, 0x63705a, 0x857a6a], cloth = [0x33352f, 0x4a3b2c, 0x2b3a3d, 0x4b2e2c, 0x3d4148, 0x5a5340];
  function walker(isSurvivor) {
    return {
      horiz: r() < 0.5, lane: pick(streets) + (r() - 0.5) * (ST - 3), pos: X0 + r() * SIZE, dir: r() < 0.5 ? 1 : -1,
      speed: isSurvivor ? 1.5 : 0.35 + r() * 0.45, phase: r() * 10, limp: 0.35 + r() * 0.6,
      armsUp: !isSurvivor && r() < 0.4, lean: isSurvivor ? 0.08 : 0.18 + r() * 0.3, survivor: isSurvivor,
      skin: hex(pick(skins)), shirt: hex(isSurvivor ? 0x3f5240 : pick(cloth)), pants: hex(isSurvivor ? 0x2d3440 : pick(cloth)),
      wobble: r() * 10, yaw: 0, x: 0, z: 0,
    };
  }
  function stepWalker(w, dt, t) {
    w.pos += w.dir * w.speed * dt;
    if (w.pos < X0 + 2 || w.pos > X0 + SIZE - 2) w.dir *= -1;
    for (const s of streets) {
      if (dt > 0 && Math.abs(w.pos - s) < w.speed * dt * 1.01 && r() < (w.survivor ? 0.35 : 0.25)) {
        const across = w.lane;
        w.horiz = !w.horiz; w.lane = s + (r() - 0.5) * (ST - 3); w.pos = across; w.dir = r() < 0.5 ? 1 : -1;
        break;
      }
    }
    const sway = w.survivor ? 0 : Math.sin(t * 0.4 + w.wobble) * 0.25;
    w.x = w.horiz ? w.pos : w.lane + sway;
    w.z = w.horiz ? w.lane + sway : w.pos;
    const target = w.horiz ? (w.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (w.dir > 0 ? 0 : Math.PI);
    let d = target - w.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    w.yaw += dt > 0 ? d * Math.min(1, dt * 4) : d;
  }
  const zombies = [];
  function nearestStreetInit(v) { return streets.reduce((a, s) => (Math.abs(s - v) < Math.abs(a - v) ? s : a)); }
  const startX = 0, startZ = Math.sin(1) * SIZE * 0.28;
  for (let i = 0; i < 90; i++) {
    const z = walker(false);
    z.lane = (i % 2 ? nearestStreetInit(z.horiz ? startZ : startX) : z.lane) + (r() - 0.5) * (ST - 3);
    if (i % 2) z.pos = (z.horiz ? startX : startZ) + (r() - 0.5) * 60;
    stepWalker(z, 0, 0); zombies.push(z);
  }
  const survivor = walker(true);
  survivor.horiz = true; survivor.lane = nearestStreetInit(startZ) + 1.5; survivor.pos = startX - 6; survivor.dir = 1;
  stepWalker(survivor, 0, 0);
  // Lampadaires : au moins un allumé à chaque coin de rue proche du début du survol.
  lamps.forEach((l) => { if (Math.hypot(l.x - Math.sin(0) * SIZE * 0.28, l.z - Math.sin(1) * SIZE * 0.28) < 40) l.on = true; });
  const nearestStreet = (v) => streets.reduce((a, s) => (Math.abs(s - v) < Math.abs(a - v) ? s : a));

  function drawWalker(w, t, draw) {
    const ph = t * w.speed * (w.survivor ? 3.2 : 4.4) + w.phase;
    const step = Math.sin(ph), bob = Math.abs(Math.cos(ph)) * 0.05;
    let root = M.ry(M.t(M.id(), w.x, bob, w.z), w.yaw);
    if (!w.survivor) root = M.rz(root, Math.sin(ph) * 0.08);
    for (const [s, amp] of [[-1, 0.55], [1, 0.55 * (w.survivor ? 1 : w.limp)]]) {
      const m = M.rx(M.t(root, s * 0.12, 0.95, 0), step * s * amp);
      draw(M.s(M.t(m, 0, -0.47, 0), 0.16, 0.95, 0.18), w.pants);
    }
    const torso = M.rx(M.t(root, 0, 0.95, 0), w.lean + Math.sin(ph * 2) * 0.04);
    draw(M.s(M.t(torso, 0, 0.33, 0), 0.46, 0.66, 0.27), w.shirt);
    if (w.survivor) draw(M.s(M.t(torso, 0, 0.36, -0.22), 0.36, 0.5, 0.2), hex(0x5b4a35)); // sac à dos
    let head = M.t(torso, 0, 0.8, 0.02);
    if (!w.survivor) head = M.rx(M.rz(head, Math.sin(ph * 0.5 + 1) * 0.3 + 0.15), 0.3);
    draw(M.s(M.t(head, 0, 0.1, 0), 0.25, 0.27, 0.26), w.skin);
    if (!w.survivor) draw(M.s(M.t(head, 0, 0.2, -0.02), 0.27, 0.08, 0.27), hex(0x2a2520)); // cheveux
    else draw(M.s(M.t(head, 0, 0.22, 0), 0.29, 0.07, 0.29), hex(0x3a3f2c));                // bonnet
    for (const s of [-1, 1]) {
      const base = w.survivor ? (s > 0 ? -1.2 : -0.2 + Math.sin(ph + Math.PI) * 0.4)
        : (w.armsUp ? -1.35 + Math.sin(ph + s) * 0.12 : -0.15 + Math.sin(ph + (s > 0 ? Math.PI : 0)) * 0.35);
      const a = M.rz(M.rx(M.t(torso, s * 0.3, 0.62, 0), base), s * 0.12);
      draw(M.s(M.t(a, 0, -0.32, 0), 0.12, 0.64, 0.13), w.shirt);
      draw(M.s(M.t(a, 0, -0.7, 0), 0.1, 0.14, 0.11), w.skin);
      if (w.survivor && s > 0) draw(M.s(M.t(a, 0, -0.78, 0.05), 0.08, 0.2, 0.08), hex(0x1c1c1c)); // lampe torche
    }
  }

  // ======================= Rendu =======================
  let W = 0, H = 0;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(W / PIXEL)); canvas.height = Math.max(1, Math.round(H / PIXEL));
  }
  resize();

  const lightPos = new Float32Array(24), lightCol = new Float32Array(24);
  let start = performance.now(), last = start, running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) { last = performance.now(); requestAnimationFrame(frame); } });

  function frame(now) {
    if (!running) return;
    if (canvas.clientWidth !== W || canvas.clientHeight !== H) resize();
    const t = (now - start) / 1000, dt = calm ? 0 : Math.min(0.1, (now - last) / 1000); last = now;

    // Caméra : survol lent du quartier, vue plongeante orthographique.
    const tx = Math.sin(t * 0.011) * SIZE * 0.28, tz = Math.sin(t * 0.0083 + 1) * SIZE * 0.28;
    const target = [tx, 0, tz];
    const yaw = 0.62 + Math.sin(t * 0.02) * 0.08, pitch = 0.98;
    const eye = [tx + Math.cos(pitch) * Math.sin(yaw) * 120, Math.sin(pitch) * 120, tz + Math.cos(pitch) * Math.cos(yaw) * 120];
    // Cadrage : au moins ~19 m de large, même sur un écran en portrait.
    const aspect = W / Math.max(H, 1), hh = Math.max(11, 9.5 / aspect), hw = hh * aspect;
    const viewProj = M.mul(M.ortho(-hw, hw, -hh, hh, 1, 320), M.look(eye, target, [0, 1, 0]));
    const lEye = [tx - moonDir[0] * 90, -moonDir[1] * 90, tz - moonDir[2] * 90];
    const lightVP = M.mul(M.ortho(-48, 48, -48, 48, 1, 220), M.look(lEye, target, [0, 0, 1]));

    // Déplacements ; la horde est recentrée autour de la zone filmée.
    stepWalker(survivor, dt, t);
    const near = [];
    for (let i = 0; i < zombies.length; i++) {
      let z = zombies[i];
      stepWalker(z, dt, t);
      const dx = z.x - tx, dz = z.z - tz;
      if (dx * dx + dz * dz > 55 * 55) {
        z = walker(false);
        z.lane = nearestStreet(z.horiz ? tz : tx) + (r() - 0.5) * (ST - 3);
        z.pos = (z.horiz ? tx : tz) + (r() < 0.5 ? -1 : 1) * (22 + r() * 14);
        z.dir = z.pos > (z.horiz ? tx : tz) ? -1 : 1;
        stepWalker(z, 0, t); zombies[i] = z;
      }
      if ((z.x - tx) ** 2 + (z.z - tz) ** 2 < 42 * 42) near.push(z);
    }
    if ((survivor.x - tx) ** 2 + (survivor.z - tz) ** 2 > 34 * 34) { // le survivant reste dans le cadre
      survivor.horiz = Math.abs(survivor.x - tx) > Math.abs(survivor.z - tz);
      survivor.lane = nearestStreet(survivor.horiz ? tz : tx);
      survivor.pos = (survivor.horiz ? tx : tz) + (r() - 0.5) * 20;
      stepWalker(survivor, 0, t);
    }

    // Lumières : les 8 lampadaires allumés les plus proches ; le plus proche suit le grésillement de la page.
    const lit = opts.lit ? opts.lit() : 1;
    const nearLamps = lamps.filter((l) => l.on).sort((a, b) => ((a.x - tx) ** 2 + (a.z - tz) ** 2) - ((b.x - tx) ** 2 + (b.z - tz) ** 2)).slice(0, 8);
    lightCol.fill(0);
    nearLamps.forEach((l, i) => {
      const f = i === 0 ? lit : 0.88 + 0.12 * Math.sin(t * 6 + l.ph) * Math.sin(t * 2.3 + l.ph);
      lightPos.set([l.x, l.y - 0.4, l.z], i * 3);
      lightCol.set([4.6 * f, 2.8 * f, 1.25 * f], i * 3);
    });
    const sy = survivor.yaw;
    const spotDir = (() => { const v = [Math.sin(sy), -0.35, Math.cos(sy)]; const l = Math.hypot(...v); return v.map((x) => x / l); })();
    const spotPos = [survivor.x + Math.sin(sy) * 0.5, 1.3, survivor.z + Math.cos(sy) * 0.5];

    // --- Passe 1 : ombres ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFB);
    gl.viewport(0, 0, SM, SM);
    gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(sprog);
    gl.uniformMatrix4fv(SU.uLightVP, false, lightVP);
    gl.uniformMatrix4fv(SU.uModel, false, M.id());
    gl.bindVertexArray(world.vao); gl.drawElements(gl.TRIANGLES, world.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(cube.vao);
    const shadowDraw = (m) => { gl.uniformMatrix4fv(SU.uModel, false, m); gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_INT, 0); };
    for (const z of near) drawWalker(z, t, shadowDraw);
    drawWalker(survivor, t, shadowDraw);

    // --- Passe 2 : image ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.05, 0.06, 0.07, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(U.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(U.uLightVP, false, lightVP);
    gl.uniform3fv(U.uMoonDir, moonDir); gl.uniform3fv(U.uCam, eye); gl.uniform1f(U.uTime, t);
    gl.uniform3fv(U.uLightPos, lightPos); gl.uniform3fv(U.uLightCol, lightCol);
    gl.uniform3fv(U.uSpotPos, spotPos); gl.uniform3fv(U.uSpotDir, spotDir); gl.uniform3fv(U.uSpotCol, [2.6 * lit, 2.4 * lit, 1.9 * lit]);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shadowTex); gl.uniform1i(U.uShadowMap, 0);
    gl.uniformMatrix4fv(U.uModel, false, M.id());
    gl.bindVertexArray(world.vao); gl.drawElements(gl.TRIANGLES, world.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(cube.vao);
    const draw = (m, c) => {
      gl.uniformMatrix4fv(U.uModel, false, m);
      gl.vertexAttrib3f(2, c[0], c[1], c[2]); gl.vertexAttrib1f(3, 0); gl.vertexAttrib1f(4, 0);
      gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_INT, 0);
    };
    for (const z of near) drawWalker(z, t, draw);
    drawWalker(survivor, t, draw);
    gl.bindVertexArray(null);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
};
