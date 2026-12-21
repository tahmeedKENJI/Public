// 3D view: the water surface as a lit height field (WebGL2). Reflective
// obstacles stand up as walls, opaque ones as low dark blocks, refractive
// regions are tinted. Sources and receivers are drawn as coloured posts.
// Drag to orbit; right-drag, middle-drag or Shift+drag to pan; wheel to
// zoom; double-click to reset the camera.
(function () {
  const K = RT.const;

  const SURFACE_VS = `#version 300 es
  in vec2 a_xy;
  in float a_h;
  in float a_mat;
  uniform mat4 u_mvp;
  uniform vec2 u_half;
  uniform float u_gain;
  uniform float u_hs;
  out vec3 v_pos;
  out float v_val;
  out float v_mat;
  void main() {
    float val = tanh(a_h * u_gain);   // same soft compression as the 2D view
    float y = val * u_hs;
    if (a_mat > 0.5 && a_mat < 1.5) y = 16.0;          // reflective wall
    else if (a_mat > 1.5 && a_mat < 2.5) y = 6.0 + 0.3 * y; // opaque block
    v_pos = vec3(a_xy.x - u_half.x, y, a_xy.y - u_half.y);
    v_val = val;
    v_mat = a_mat;
    gl_Position = u_mvp * vec4(v_pos, 1.0);
  }`;

  const SURFACE_FS = `#version 300 es
  precision highp float;
  in vec3 v_pos;
  in float v_val;
  in float v_mat;
  uniform vec3 u_eye;
  uniform vec3 u_peak;
  uniform vec3 u_trough;
  uniform vec3 u_flat;
  uniform vec3 u_wall;
  uniform vec3 u_opaque;
  uniform vec3 u_refr;
  uniform float u_refrMix;
  uniform float u_spec;
  out vec4 outColor;
  void main() {
    vec3 n = normalize(cross(dFdx(v_pos), dFdy(v_pos)));
    if (n.y < 0.0) n = -n;
    vec3 L = normalize(vec3(-0.35, 1.0, 0.45));
    vec3 V = normalize(u_eye - v_pos);
    float diff = max(dot(n, L), 0.0);
    float spec = pow(max(dot(n, normalize(L + V)), 0.0), 48.0);
    float t = 0.5 + 0.5 * v_val;
    vec3 base = t < 0.5 ? mix(u_trough, u_flat, t * 2.0) : mix(u_flat, u_peak, t * 2.0 - 1.0);
    float specK = u_spec;
    if (v_mat > 0.5 && v_mat < 1.5) { base = u_wall; specK = 0.15; }
    else if (v_mat > 1.5 && v_mat < 2.5) { base = u_opaque; specK = 0.05; }
    else if (v_mat > 2.5) base = mix(base, u_refr, u_refrMix);
    vec3 col = base * (0.55 + 0.55 * diff) + vec3(specK) * spec;
    outColor = vec4(col, 1.0);
  }`;

  const MARK_VS = `#version 300 es
  in vec3 a_pos;
  in vec3 a_col;
  uniform mat4 u_mvp;
  out vec3 v_col;
  void main() {
    v_col = a_col;
    gl_Position = u_mvp * vec4(a_pos, 1.0);
    gl_PointSize = 9.0;
  }`;

  const MARK_FS = `#version 300 es
  precision mediump float;
  in vec3 v_col;
  uniform float u_points;
  out vec4 outColor;
  void main() {
    if (u_points > 0.5 && length(gl_PointCoord - 0.5) > 0.5) discard;
    outColor = vec4(v_col, 1.0);
  }`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  const hexToRgb = (hex) => RT.hexToRgb(hex).map((c) => c / 255);

  class Render3D {
    constructor(canvas, app) {
      this.canvas = canvas;
      this.app = app;
      this.ok = false;
      this.resetCamera();
      const gl = canvas.getContext('webgl2', { antialias: true });
      if (!gl) return;
      this.gl = gl;
      try {
        this.init();
        this.ok = true;
      } catch (e) {
        console.error('3D view unavailable:', e);
      }
      this.bindControls();
    }

    resetCamera() {
      const sim = this.app.sim;
      this.yaw = -0.35;
      this.pitch = 0.78;
      this.dist = 1.2 * Math.max(sim.W, sim.H * 1.5);
      this.target = [0, 0, 0]; // look-at point on the water plane (tank centre = origin)
    }

    /**
     * Slide the look-at point across the water plane by a screen-space drag
     * (dx, dy in CSS px) so the surface follows the pointer.
     */
    pan(dx, dy) {
      const sim = this.app.sim;
      const k = (this.dist * 1.1) / Math.max(200, this.canvas.clientHeight);
      const right = [Math.cos(this.yaw), -Math.sin(this.yaw)];  // (x, z)
      const toward = [Math.sin(this.yaw), Math.cos(this.yaw)];  // toward the camera
      const fy = k / Math.max(0.25, Math.sin(this.pitch));      // foreshortened axis
      const t = this.target;
      t[0] += -right[0] * dx * k - toward[0] * dy * fy;
      t[2] += -right[1] * dx * k - toward[1] * dy * fy;
      t[0] = RT.clamp(t[0], -sim.W * 0.75, sim.W * 0.75);
      t[2] = RT.clamp(t[2], -sim.H * 0.75, sim.H * 0.75);
    }

    init() {
      const gl = this.gl;
      this.prog = program(gl, SURFACE_VS, SURFACE_FS);
      this.mprog = program(gl, MARK_VS, MARK_FS);
      this.initMarkers();
      this.u = {
        mvp: gl.getUniformLocation(this.prog, 'u_mvp'),
        half: gl.getUniformLocation(this.prog, 'u_half'),
        gain: gl.getUniformLocation(this.prog, 'u_gain'),
        hs: gl.getUniformLocation(this.prog, 'u_hs'),
        eye: gl.getUniformLocation(this.prog, 'u_eye'),
        peak: gl.getUniformLocation(this.prog, 'u_peak'),
        trough: gl.getUniformLocation(this.prog, 'u_trough'),
        flat: gl.getUniformLocation(this.prog, 'u_flat'),
        wall: gl.getUniformLocation(this.prog, 'u_wall'),
        opaque: gl.getUniformLocation(this.prog, 'u_opaque'),
        refr: gl.getUniformLocation(this.prog, 'u_refr'),
        refrMix: gl.getUniformLocation(this.prog, 'u_refrMix'),
        spec: gl.getUniformLocation(this.prog, 'u_spec'),
        mmvp: gl.getUniformLocation(this.mprog, 'u_mvp'),
        points: gl.getUniformLocation(this.mprog, 'u_points'),
      };
      this.buildMesh();
    }

    /** (Re)build the height-field mesh for the current tank size. */
    buildMesh() {
      const gl = this.gl;
      const W = this.app.sim.W, H = this.app.sim.H, N = W * H;
      if (this.mesh) {
        for (const b of this.mesh) gl.deleteBuffer(b);
        gl.deleteVertexArray(this.vao);
      }
      this.gridW = W;
      this.gridH = H;
      this.matVersion = -1;

      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);

      const xy = new Float32Array(N * 2);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; xy[2 * i] = x; xy[2 * i + 1] = y; }
      const bind = (name, data, size, type, usage) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, data, usage);
        const loc = gl.getAttribLocation(this.prog, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, type, false, 0, 0);
        return b;
      };
      const xyBuf = bind('a_xy', xy, 2, gl.FLOAT, gl.STATIC_DRAW);
      this.hBuf = bind('a_h', new Float32Array(N), 1, gl.FLOAT, gl.DYNAMIC_DRAW);
      this.mBuf = bind('a_mat', new Uint8Array(N), 1, gl.UNSIGNED_BYTE, gl.DYNAMIC_DRAW);

      const idx = new Uint32Array((W - 1) * (H - 1) * 6);
      let k = 0;
      for (let y = 0; y < H - 1; y++) {
        for (let x = 0; x < W - 1; x++) {
          const i = y * W + x;
          idx[k++] = i; idx[k++] = i + W; idx[k++] = i + 1;
          idx[k++] = i + 1; idx[k++] = i + W; idx[k++] = i + W + 1;
        }
      }
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      this.nIdx = idx.length;
      gl.bindVertexArray(null);
      this.mesh = [xyBuf, this.hBuf, this.mBuf, ib];
    }

    initMarkers() {
      const gl = this.gl;
      // Marker geometry (posts + caps), rebuilt every frame.
      this.mvao = gl.createVertexArray();
      gl.bindVertexArray(this.mvao);
      this.mPosBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.mPosBuf);
      let loc = gl.getAttribLocation(this.mprog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      this.mColBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.mColBuf);
      loc = gl.getAttribLocation(this.mprog, 'a_col');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    }

    bindControls() {
      const c = this.canvas;
      let drag = null;
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('pointerdown', (e) => {
        const panMode = e.button === 1 || e.button === 2 || e.shiftKey;
        if (e.button === 1) e.preventDefault(); // no autoscroll
        drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, pan: panMode };
        c.style.cursor = panMode ? 'move' : 'grabbing';
        c.setPointerCapture(e.pointerId);
      });
      c.addEventListener('pointermove', (e) => {
        if (!drag) return;
        if (drag.pan) {
          this.pan(e.clientX - drag.x, e.clientY - drag.y);
          drag.x = e.clientX;
          drag.y = e.clientY;
          return;
        }
        this.yaw = drag.yaw - (e.clientX - drag.x) * 0.006;
        this.pitch = RT.clamp(drag.pitch + (e.clientY - drag.y) * 0.006, 0.08, 1.52);
      });
      const end = () => { drag = null; c.style.cursor = ''; };
      c.addEventListener('pointerup', end);
      c.addEventListener('pointercancel', end);
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.dist = RT.clamp(this.dist * Math.exp(e.deltaY * 0.001), 80, 3000);
      }, { passive: false });
      c.addEventListener('dblclick', () => this.resetCamera());
    }

    resize() {
      const r = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.max(10, Math.round(r.width * dpr));
      this.canvas.height = Math.max(10, Math.round(r.height * dpr));
      this.canvas.style.width = r.width + 'px';
      this.canvas.style.height = r.height + 'px';
    }

    draw() {
      if (!this.ok) return;
      const gl = this.gl;
      const app = this.app;
      const sim = app.sim;
      const hs = 7;
      if (sim.W !== this.gridW || sim.H !== this.gridH) this.buildMesh();

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      const TG = RT.theme.gl;
      gl.clearColor(TG.clear[0], TG.clear[1], TG.clear[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      const t = this.target;
      const eye = [
        t[0] + this.dist * Math.cos(this.pitch) * Math.sin(this.yaw),
        t[1] + this.dist * Math.sin(this.pitch),
        t[2] + this.dist * Math.cos(this.pitch) * Math.cos(this.yaw),
      ];
      const proj = RT.m4.perspective(0.75, this.canvas.width / this.canvas.height, 5, 8000);
      const view = RT.m4.lookAt(eye, t, [0, 1, 0]);
      const mvp = RT.m4.multiply(proj, view);

      gl.useProgram(this.prog);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.hBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sim.u);
      if (this.matVersion !== sim.mediumVersion) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.mBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, sim.mat);
        this.matVersion = sim.mediumVersion;
      }
      gl.uniformMatrix4fv(this.u.mvp, false, mvp);
      gl.uniform2f(this.u.half, sim.W / 2, sim.H / 2);
      gl.uniform3fv(this.u.peak, hexToRgb(app.colors.peak));
      gl.uniform3fv(this.u.trough, hexToRgb(app.colors.trough));
      gl.uniform3fv(this.u.flat, hexToRgb(app.colors.flat));
      gl.uniform3fv(this.u.wall, TG.wall);
      gl.uniform3fv(this.u.opaque, TG.opaque);
      gl.uniform3fv(this.u.refr, TG.refr);
      gl.uniform1f(this.u.refrMix, TG.refrMix);
      gl.uniform1f(this.u.spec, TG.spec);
      gl.uniform1f(this.u.gain, app.gain);
      gl.uniform1f(this.u.hs, hs);
      gl.uniform3f(this.u.eye, eye[0], eye[1], eye[2]);
      gl.drawElements(gl.TRIANGLES, this.nIdx, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);

      // Posts for sources and receivers.
      const pos = [], col = [], caps = [], capCol = [];
      for (const o of app.objects) {
        if (o.kind === 'obstacle') continue;
        let pts = [[o.x, o.y]];
        if (o.type === 'array' || o.type === 'linesrc') {
          // Posts every ~50 mm along the line, skipping any outside the tank.
          const L = RT.objects.spanLength(o);
          const n = Math.max(2, Math.min(40, Math.round(L / 50)));
          pts = [];
          for (let k = 0; k <= n; k++) pts.push(RT.objects.toWorld(o, 0, (k / n - 0.5) * L));
          pts = pts.filter(([x, y]) => x >= 0 && y >= 0 && x <= sim.W - 1 && y <= sim.H - 1);
        }
        if (o.type === 'rxarray') {
          pts = RT.objects.elementPositions(o).filter(([x, y]) => x >= 0 && y >= 0 && x <= sim.W - 1 && y <= sim.H - 1);
        }
        const c = hexToRgb(o.color);
        for (const [x, y] of pts) {
          const h = Math.tanh(sim.sample(x, y) * app.gain) * hs;
          const top = o.kind === 'receiver' ? 34 : 26;
          const X = x - sim.W / 2, Z = y - sim.H / 2;
          pos.push(X, h, Z, X, top, Z);
          col.push(...c, ...c);
          caps.push(X, top, Z);
          capCol.push(...c);
        }
      }
      if (pos.length) {
        gl.useProgram(this.mprog);
        gl.bindVertexArray(this.mvao);
        gl.uniformMatrix4fv(this.u.mmvp, false, mvp);
        const drawBatch = (p, c, mode, points) => {
          gl.bindBuffer(gl.ARRAY_BUFFER, this.mPosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.STREAM_DRAW);
          gl.bindBuffer(gl.ARRAY_BUFFER, this.mColBuf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(c), gl.STREAM_DRAW);
          gl.uniform1f(this.u.points, points ? 1 : 0);
          gl.drawArrays(mode, 0, p.length / 3);
        };
        drawBatch(pos, col, gl.LINES, false);
        drawBatch(caps, capCol, gl.POINTS, true);
        gl.bindVertexArray(null);
      }
    }
  }

  RT.Render3D = Render3D;
})();
