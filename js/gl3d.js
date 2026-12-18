/* PLAYVERSE – gl3d: kleine eigene WebGL-Engine (keine Fremdbibliothek, funktioniert offline)
   Flach schattierte Low-Poly-3D-Szenen mit Licht und Nebel. Meshes werden aus Farbe + Geometrie gebaut und mit einer Modellmatrix gezeichnet.
   Verwendung:  const r = gl3d.create(canvas);  r.setCamera(eye, target, fovGrad);  r.begin([r,g,b]);  r.draw(mesh, model, tint);  */
window.gl3d = (function(){
  // ======================================================  Mathe (Matrizen spaltenweise wie in WebGL üblich)
  const M = {
    identity(){ return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]); },
    mul(a, b){ const o = new Float32Array(16); for(let c = 0; c < 4; c++) for(let r = 0; r < 4; r++){ let s = 0; for(let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    perspective(fovy, asp, n, f){ const t = 1 / Math.tan(fovy / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
    lookAt(e, c, u){
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], zl = Math.hypot(zx, zy, zz) || 1; zx /= zl; zy /= zl; zz /= zl;
      let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx, xl = Math.hypot(xx, xy, xz) || 1; xx /= xl; xy /= xl; xz /= xl;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1]);
    },
    // Modell: Verschiebung (x,y,z), Drehung um Y (ry), um X (rx) und um Z (rz, Rollen), Skalierung s (Zahl oder [sx,sy,sz]).
    // Reihenfolge: skalieren, rz, rx, ry, verschieben.
    trs(x, y, z, ry, s, rx, rz){
      s = s === undefined ? 1 : s; const sx = Array.isArray(s) ? s[0] : s, sy = Array.isArray(s) ? s[1] : s, sz = Array.isArray(s) ? s[2] : s;
      rx = rx || 0; ry = ry || 0; rz = rz || 0;
      const cy = Math.cos(ry), sY = Math.sin(ry), cx = Math.cos(rx), sX = Math.sin(rx), cz = Math.cos(rz), sZ = Math.sin(rz);
      const A = [[cz, -sZ, 0], [cx * sZ, cx * cz, -sX], [sX * sZ, sX * cz, cx]];                       // Rx * Rz
      const R = [[cy * A[0][0] + sY * A[2][0], cy * A[0][1] + sY * A[2][1], cy * A[0][2] + sY * A[2][2]], A[1], [-sY * A[0][0] + cy * A[2][0], -sY * A[0][1] + cy * A[2][1], -sY * A[0][2] + cy * A[2][2]]];   // Ry * (Rx * Rz)
      const m = new Float32Array(16);
      m[0] = R[0][0] * sx; m[1] = R[1][0] * sx; m[2] = R[2][0] * sx; m[3] = 0;
      m[4] = R[0][1] * sy; m[5] = R[1][1] * sy; m[6] = R[2][1] * sy; m[7] = 0;
      m[8] = R[0][2] * sz; m[9] = R[1][2] * sz; m[10] = R[2][2] * sz; m[11] = 0;
      m[12] = x; m[13] = y; m[14] = z; m[15] = 1; return m;
    }
  };

  // ======================================================  Geometrie-Bausteine (Position, Normale, Farbe, Index)
  function builder(){
    const pos = [], nor = [], col = [], idx = [];
    return {
      v(p, n, c){ pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); col.push(c[0], c[1], c[2]); return pos.length / 3 - 1; },
      // Dreieck mit automatisch korrekter Umlaufrichtung (die Vorderseite zeigt in Richtung der Normale)
      tri(a, b, c){
        const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2], ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
        const d = (uy * vz - uz * vy) * nor[a * 3] + (uz * vx - ux * vz) * nor[a * 3 + 1] + (ux * vy - uy * vx) * nor[a * 3 + 2];
        if(d < 0) idx.push(a, c, b); else idx.push(a, b, c);
      },
      quad(a, b, c, d){ this.tri(a, b, c); this.tri(a, c, d); },
      done(){ return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: new Float32Array(col), idx: new Uint16Array(idx) }; },
      count(){ return pos.length / 3; }
    };
  }
  const shade = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
  function addBox(b, cx, cy, cz, w, h, d, col){      // Quader um (cx,cy,cz)
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const f = (n, p0, p1, p2, p3, k) => { const c = shade(col, k), a = b.v(p0, n, c), bb = b.v(p1, n, c), cc = b.v(p2, n, c), dd = b.v(p3, n, c); b.quad(a, bb, cc, dd); };
    f([0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 1);
    f([0, 0, -1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 1);
    f([1, 0, 0], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1);
    f([-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 1);
    f([0, 1, 0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 1.08);
    f([0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0.6);
  }
  function addCyl(b, cx, cy, cz, r, h, seg, col, axis){   // Zylinder; axis 'y' (Standard) oder 'x' / 'z'
    const ring = [];
    for(let i = 0; i < seg; i++){ const a = i / seg * Math.PI * 2; ring.push([Math.cos(a), Math.sin(a)]); }
    const P = (u, v, w) => axis === 'x' ? [cx + w, cy + u, cz + v] : axis === 'z' ? [cx + u, cy + v, cz + w] : [cx + u, cy + w, cz + v];
    const N = (u, v) => axis === 'x' ? [0, u, v] : axis === 'z' ? [u, v, 0] : [u, 0, v];
    for(let i = 0; i < seg; i++){
      const a = ring[i], c = ring[(i + 1) % seg], k = 0.85 + 0.15 * Math.cos((i + 0.5) / seg * Math.PI * 2);
      const cc = shade(col, k), i0 = b.v(P(a[0] * r, a[1] * r, -h / 2), N(a[0], a[1]), cc), i1 = b.v(P(c[0] * r, c[1] * r, -h / 2), N(c[0], c[1]), cc), i2 = b.v(P(c[0] * r, c[1] * r, h / 2), N(c[0], c[1]), cc), i3 = b.v(P(a[0] * r, a[1] * r, h / 2), N(a[0], a[1]), cc);
      b.quad(i0, i1, i2, i3);
    }
    for(const s of [-1, 1]){      // Deckel
      const n = axis === 'x' ? [s, 0, 0] : axis === 'z' ? [0, 0, s] : [0, s, 0], c0 = b.v(P(0, 0, s * h / 2), n, shade(col, s > 0 ? 1.1 : 0.6));
      const ids = ring.map(q => b.v(P(q[0] * r, q[1] * r, s * h / 2), n, shade(col, s > 0 ? 1.1 : 0.6)));
      for(let i = 0; i < seg; i++){ s > 0 ? b.tri(c0, ids[i], ids[(i + 1) % seg]) : b.tri(c0, ids[(i + 1) % seg], ids[i]); }
    }
  }
  function addCone(b, cx, cy, cz, r, h, seg, col){
    for(let i = 0; i < seg; i++){
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2, k = 0.8 + 0.25 * Math.cos(am);
      const nx = Math.cos(am) * h, nz = Math.sin(am) * h, ny = r, nl = Math.hypot(nx, ny, nz), n = [nx / nl, ny / nl, nz / nl], c = shade(col, k);
      b.tri(b.v([cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r], n, c), b.v([cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r], n, c), b.v([cx, cy + h, cz], n, c));
    }
  }
  function addSphere(b, cx, cy, cz, r, seg, col){
    const rows = Math.max(3, seg >> 1), ids = [];
    for(let j = 0; j <= rows; j++){ const pv = j / rows * Math.PI, row = []; for(let i = 0; i <= seg; i++){ const a = i / seg * Math.PI * 2, n = [Math.sin(pv) * Math.cos(a), Math.cos(pv), Math.sin(pv) * Math.sin(a)]; row.push(b.v([cx + n[0] * r, cy + n[1] * r, cz + n[2] * r], n, shade(col, 0.85 + 0.2 * n[1]))); } ids.push(row); }
    for(let j = 0; j < rows; j++) for(let i = 0; i < seg; i++) b.quad(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i]);
  }

  // ======================================================  Renderer
  const VS = `attribute vec3 aPos;attribute vec3 aNor;attribute vec3 aCol;uniform mat4 uMVP;uniform mat4 uModel;varying vec3 vNor;varying vec3 vCol;varying vec3 vWorld;
    void main(){vec4 w=uModel*vec4(aPos,1.0);vWorld=w.xyz;vNor=mat3(uModel)*aNor;vCol=aCol;gl_Position=uMVP*vec4(aPos,1.0);}`;
  const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec3 vNor;varying vec3 vCol;varying vec3 vWorld;uniform vec3 uTint;uniform vec3 uLight;uniform float uAmb;uniform vec3 uFogCol;uniform float uFogNear;uniform float uFogFar;uniform vec3 uEye;
    void main(){vec3 n=normalize(vNor);float d=max(dot(n,normalize(-uLight)),0.0);vec3 c=vCol*uTint*(uAmb+(1.0-uAmb)*d);float f=clamp((distance(vWorld,uEye)-uFogNear)/(uFogFar-uFogNear),0.0,1.0);gl_FragColor=vec4(mix(c,uFogCol,f),1.0);}`;
  let lastError = '';
  function create(canvas){
    lastError = '';
    let gl = null;
    for(const o of [{ antialias: true, alpha: false }, { antialias: false, alpha: false }, {}]){          // erst mit Kantenglättung, dann ohne, dann Standard
      try { gl = canvas.getContext('webgl', o) || canvas.getContext('experimental-webgl', o); } catch(e) { lastError = String(e && e.message || e); }
      if(gl) break;
    }
    if(!gl){ lastError = lastError || 'Der Browser stellt kein WebGL bereit (deaktiviert, blockiert oder nicht unterstützt).'; return null; }
    try { return build(canvas, gl); } catch(e) { lastError = String(e && e.message || e); return null; }
  }
  function build(canvas, gl){
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const loc = n => gl.getUniformLocation(prog, n), A = n => gl.getAttribLocation(prog, n);
    const U = { mvp: loc('uMVP'), model: loc('uModel'), tint: loc('uTint'), light: loc('uLight'), amb: loc('uAmb'), fogCol: loc('uFogCol'), fogNear: loc('uFogNear'), fogFar: loc('uFogFar'), eye: loc('uEye') };
    const aPos = A('aPos'), aNor = A('aNor'), aCol = A('aCol');
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const st = { eye: [0, 5, 10], target: [0, 0, 0], fov: 60 * Math.PI / 180, vp: M.identity(), fog: [0.55, 0.75, 0.95], fogNear: 60, fogFar: 160, light: [-0.45, -1, -0.35], amb: 0.55 };
    const R = {
      gl, M, canvas,
      mesh(g){
        const mk = (data, comp) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
        const idx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.STATIC_DRAW);
        return { pos: mk(g.pos), nor: mk(g.nor), col: mk(g.col), idx, n: g.idx.length };
      },
      setCamera(eye, target, fovDeg){ st.eye = eye; st.target = target; if(fovDeg) st.fov = fovDeg * Math.PI / 180; },
      setWorld(o){ Object.assign(st, o); },
      begin(sky){
        const c = this.canvas; gl.viewport(0, 0, c.width, c.height);
        const s = sky || st.fog; gl.clearColor(s[0], s[1], s[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const proj = M.perspective(st.fov, c.width / c.height, 0.3, 400), view = M.lookAt(st.eye, st.target, [0, 1, 0]); st.vp = M.mul(proj, view);
        gl.uniform3fv(U.light, st.light); gl.uniform1f(U.amb, st.amb); gl.uniform3fv(U.fogCol, st.fog); gl.uniform1f(U.fogNear, st.fogNear); gl.uniform1f(U.fogFar, st.fogFar); gl.uniform3fv(U.eye, st.eye);
      },
      // Veränderbares Mesh (z. B. Lichtspuren): einmal anlegen, dann mit setMesh neu befüllen
      dynMesh(maxV, maxI){ const mk = () => { const bf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bf); gl.bufferData(gl.ARRAY_BUFFER, maxV * 12, gl.DYNAMIC_DRAW); return bf; }; const idx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, maxI * 2, gl.DYNAMIC_DRAW); return { pos: mk(), nor: mk(), col: mk(), idx, n: 0, maxV, maxI }; },
      setMesh(m, geo){ if(geo.pos.length / 3 > m.maxV || geo.idx.length > m.maxI) return false; const up = (bf, d) => { gl.bindBuffer(gl.ARRAY_BUFFER, bf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d); }; if(geo.pos.length){ up(m.pos, geo.pos); up(m.nor, geo.nor); up(m.col, geo.col); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, geo.idx); } m.n = geo.idx.length; return true; },
      clearDepth(){ gl.clear(gl.DEPTH_BUFFER_BIT); },                       // z. B. damit die Waffe in der Ego-Ansicht nie in Wänden steckt
      draw(mesh, model, tint){
        model = model || M.identity();
        gl.uniformMatrix4fv(U.mvp, false, M.mul(st.vp, model)); gl.uniformMatrix4fv(U.model, false, model); gl.uniform3fv(U.tint, tint || [1, 1, 1]);
        const bind = (buf, a) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 0, 0); };
        bind(mesh.pos, aPos); bind(mesh.nor, aNor); bind(mesh.col, aCol);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx); gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_SHORT, 0);
      },
      // Weltpunkt -> Bildschirm (in Canvas-Pixeln); ok=false, wenn hinter der Kamera
      project(p){
        const v = st.vp, x = p[0], y = p[1], z = p[2], w = v[3] * x + v[7] * y + v[11] * z + v[15];
        if(w <= 0.01) return { x: 0, y: 0, ok: false, w };
        const cx = (v[0] * x + v[4] * y + v[8] * z + v[12]) / w, cy = (v[1] * x + v[5] * y + v[9] * z + v[13]) / w;
        return { x: (cx * 0.5 + 0.5) * this.canvas.width, y: (1 - (cy * 0.5 + 0.5)) * this.canvas.height, ok: true, w };
      },
      world: st
    };
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); R.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { R.lost = false; R.restored = true; });
    return R;
  }

  // Fertige Meshes
  const make = {
    box(r, w, h, d, col){ const b = builder(); addBox(b, 0, 0, 0, w, h, d, col); return r.mesh(b.done()); },
    cyl(r, rad, h, seg, col, axis){ const b = builder(); addCyl(b, 0, 0, 0, rad, h, seg, col, axis); return r.mesh(b.done()); },
    sphere(r, rad, seg, col){ const b = builder(); addSphere(b, 0, 0, 0, rad, seg, col); return r.mesh(b.done()); },
    // mehrere Teile zu einem Mesh: parts = [['box', cx,cy,cz, w,h,d, col], ['cyl', cx,cy,cz, rad,h,seg, col, axis], ['cone', ...], ['sphere', ...]]
    compound(r, parts){
      const b = builder();
      parts.forEach(p => { if(p[0] === 'box') addBox(b, p[1], p[2], p[3], p[4], p[5], p[6], p[7]); else if(p[0] === 'cyl') addCyl(b, p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8]); else if(p[0] === 'cone') addCone(b, p[1], p[2], p[3], p[4], p[5], p[6], p[7]); else if(p[0] === 'sphere') addSphere(b, p[1], p[2], p[3], p[4], p[5], p[6]); });
      return r.mesh(b.done());
    },
    // Schachbrett-Boden
    ground(r, size, tiles, c1, c2){
      const b = builder(), t = size / tiles, h = size / 2;
      for(let i = 0; i < tiles; i++) for(let j = 0; j < tiles; j++){
        const c = (i + j) % 2 ? c1 : c2, x0 = -h + i * t, z0 = -h + j * t, n = [0, 1, 0];
        b.quad(b.v([x0, 0, z0 + t], n, c), b.v([x0 + t, 0, z0 + t], n, c), b.v([x0 + t, 0, z0], n, c), b.v([x0, 0, z0], n, c));
      }
      return r.mesh(b.done());
    }
  };
  function diagnose(){
    const parts = [];
    try { const c = document.createElement('canvas'), x = c.getContext('webgl') || c.getContext('experimental-webgl'); if(!x) parts.push('WebGL: nicht verfügbar'); else { const ext = x.getExtension('WEBGL_debug_renderer_info'); parts.push('WebGL: ' + x.getParameter(x.VERSION)); parts.push('Grafik: ' + (ext ? x.getParameter(ext.UNMASKED_RENDERER_WEBGL) : x.getParameter(x.RENDERER))); } } catch(e) { parts.push('Fehler: ' + e); }
    if(lastError) parts.push('Meldung: ' + lastError);
    parts.push('Browser: ' + (navigator.userAgent || '').slice(0, 110));
    return parts.join('\n');
  }
  return { create, diagnose, lastError: () => lastError, M, builder, addBox, addCyl, addCone, addSphere, make, shade };
})();
