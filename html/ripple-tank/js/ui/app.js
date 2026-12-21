// Application controller: owns the simulation and the object list, wires
// up the toolbar, pointer editing in the 2D view and the animation loop.
(function () {
  const K = RT.const;
  const O = RT.objects;
  const $ = (sel) => document.querySelector(sel);

  class App {
    constructor() {
      this.sim = new RT.Simulation(K.W, K.H);
      this.objects = [];
      this.selected = null;
      this.tool = 'select';
      this.running = true;
      // Playback speed as a fraction of real time (1 = 600 steps per second).
      this.speed = 0.1;
      this.stepAcc = 0;
      this.lastFrame = null;
      this.gain = 2.5;
      this.scopeSpan = 0.5;
      this.scopeRange = 'auto'; // receivers' vertical range: 'auto' (each lane), 'shared' or 'fixed'
      this.scopeFixed = 0.5;    // ± value used when the range is fixed
      this.view = '2d';
      // Gridlines (spacing mm, opacity 0..1) and snapping of the pivot / rotation.
      this.grid = { step: 10, opacity: 0.25, snap: false, snapRot: false, rotStep: 15 };
      const saved = this.readSaved();
      if (saved) this.applySavedSettings(saved);
      let savedTheme = 'midnight';
      try { savedTheme = localStorage.getItem('rt.theme') || savedTheme; } catch (e) { /* ignore */ }
      RT.applyTheme(savedTheme);
      this.colors = { ...RT.theme.wave };
      this.tankDrag = null; // live preview while dragging a tank edge
      this.mediumDirty = true;
      this.elementsDirty = true;
      this.drag = null;

      this.recorder = new RT.Recorder();
      this.r2d = new RT.Render2D($('#c2d'), this);
      this.r3d = new RT.Render3D($('#c3d'), this);
      this.scope = new RT.Scope($('#scope'), this);
      this.inspector = new RT.Inspector($('#props'), $('#objlist'), this);

      this.bindToolbar();
      this.bindPanels();
      this.bindCanvas();
      this.bindKeys();
      window.addEventListener('resize', () => this.resize());
      if (!this.r3d.ok) $('#view3d').classList.add('no-gl');

      if (!(saved && this.restoreScene(saved))) this.loadPreset('double-slit');
      this.setView(saved && ['2d', '3d', 'split'].includes(saved.view) ? saved.view : '2d');
      if (saved && saved.running === false) this.setRunning(false);
      this.lastSaved = this.snapshot();
      this.saveTimer = 0;
      window.addEventListener('pagehide', () => this.save());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
      this.frame = this.frame.bind(this);
      requestAnimationFrame(this.frame);
    }

    // ----------------------------------------------------------- objects

    add(o) {
      if (o.kind === 'source') o.start = this.sim.time;
      this.objects.push(o);
      this.objectChanged(o);
      this.recorder.sync(this.objects);
      this.inspector.buildList();
    }

    remove(o) {
      if (!o) return;
      this.objects = this.objects.filter((x) => x !== o);
      if (this.selected === o) this.selected = null;
      this.mediumDirty = this.elementsDirty = true;
      this.recorder.sync(this.objects);
      this.inspector.build();
      this.inspector.buildList();
    }

    duplicate(o) {
      const c = O.clone(o);
      c.x = this.snapPos(c.x + 15, this.sim.W - 1);
      c.y = this.snapPos(c.y + 15, this.sim.H - 1);
      this.add(c);
      this.select(c);
    }

    select(o) {
      this.selected = o || null;
      this.inspector.build();
      this.inspector.buildList();
    }

    /** Mark whatever the object's change affects for a rebuild next frame. */
    objectChanged(o) {
      if (o.kind === 'obstacle' || o.type === 'headlight') this.mediumDirty = true;
      if (o.kind === 'source') this.elementsDirty = true;
      if (o.type === 'rxarray') this.recorder.sync(this.objects); // element count may have changed
    }

    clearAll() {
      this.objects = [];
      this.selected = null;
      O.resetCounters();
      this.mediumDirty = this.elementsDirty = true;
      this.resetWaves();
      this.recorder.sync(this.objects);
      this.inspector.build();
      this.inspector.buildList();
    }

    resetWaves() {
      this.sim.clearField();
      for (const o of this.objects) if (o.kind === 'source') o.start = 0;
      this.recorder.clear();
    }

    /**
     * Resize the tank (anchored top-left). The water in the overlap is kept;
     * objects whose centre would fall outside are pulled back inside.
     */
    resizeTank(W, H) {
      const [minW, minH] = K.TANK_MIN, [maxW, maxH] = K.TANK_MAX;
      W = Math.round(RT.clamp(W, minW, maxW));
      H = Math.round(RT.clamp(H, minH, maxH));
      this.sim.resize(W, H);
      O.setTank(W, H);
      for (const o of this.objects) {
        o.x = RT.clamp(o.x, 0, W - 1);
        o.y = RT.clamp(o.y, 0, H - 1);
      }
      this.mediumDirty = this.elementsDirty = true;
      $('#tankW').value = W;
      $('#tankH').value = H;
      this.r2d.zoom = 1;
      this.r2d.resize();
      this.r3d.resetCamera();
      this.inspector.build(); // size limits in the schema follow the tank
    }

    /** Switch theme: interface, canvases, object palette and wave colours. */
    setTheme(name) {
      RT.applyTheme(name);
      try { localStorage.setItem('rt.theme', RT.themeName); } catch (e) { /* ignore */ }
      $('#theme').value = RT.themeName;
      O.recolor(this.objects);
      this.setColors({ ...RT.theme.wave });
      this.inspector.build();
      this.inspector.buildList();
      this.resize(); // fonts and paddings may change panel sizes
    }

    /** Wave colours { peak, flat, trough }; any subset, the rest are kept. */
    setColors(c) {
      this.colors = { ...this.colors, ...c };
      const { peak, flat, trough } = this.colors;
      $('#peakColor').value = peak;
      $('#flatColor').value = flat;
      $('#troughColor').value = trough;
      this.r2d.setColors(peak, trough, flat);
    }

    loadPreset(name) {
      const p = RT.presets[name];
      if (!p) return;
      this.clearAll();
      if (p.tank) this.resizeTank(p.tank[0], p.tank[1]);
      for (const o of p.build(this.sim.W, this.sim.H)) this.add(o);
      this.select(null);
      this.resetWaves();
    }

    // ------------------------------------------------------- page state
    // The tank (objects, size) and settings are kept in localStorage so a
    // refresh comes back to the same layout. The waves themselves restart.

    snapshot() {
      const objects = this.objects.map((o) => {
        const { color, start, ...rest } = o; // colour follows the theme; start resets
        return rest;
      });
      return JSON.stringify({
        v: 1,
        tank: [this.sim.W, this.sim.H],
        objects,
        names: O.exportCounters(),
        speed: this.speed, gain: this.gain, edges: this.sim.edges,
        scopeSpan: this.scopeSpan, scopeRange: this.scopeRange, scopeFixed: this.scopeFixed,
        colors: this.colors, view: this.view, running: this.running, grid: this.grid,
      });
    }

    save() {
      const s = this.snapshot();
      if (s === this.lastSaved) return;
      try { localStorage.setItem('rt.scene', s); this.lastSaved = s; } catch (e) { /* full or blocked: skip */ }
    }

    readSaved() {
      try {
        const s = JSON.parse(localStorage.getItem('rt.scene') || 'null');
        return s && s.v === 1 ? s : null;
      } catch (e) { return null; }
    }

    /** Settings read by the toolbar when it binds, so apply them first. */
    applySavedSettings(s) {
      const num = (v, lo, hi, d) => (Number.isFinite(v) ? RT.clamp(v, lo, hi) : d);
      this.speed = num(s.speed, K.SPEED_MIN, K.SPEED_MAX, this.speed);
      this.gain = num(s.gain, 0.3, 10, this.gain);
      if ([0.25, 0.5, 1, 2, 4, 6].includes(s.scopeSpan)) this.scopeSpan = s.scopeSpan;
      if (['auto', 'shared', 'fixed'].includes(s.scopeRange)) this.scopeRange = s.scopeRange;
      if (Number.isFinite(s.scopeFixed) && s.scopeFixed > 0) this.scopeFixed = s.scopeFixed;
      if (s.edges === 'absorb' || s.edges === 'reflect') this.sim.edges = s.edges;
      const g = s.grid || {};
      this.grid = {
        step: num(g.step, 2, 200, this.grid.step),
        opacity: num(g.opacity, 0, 1, this.grid.opacity),
        snap: g.snap === true,
        snapRot: g.snapRot === true,
        rotStep: num(g.rotStep, 0.5, 180, this.grid.rotStep),
      };
    }

    // ------------------------------------------------------------ snapping

    /** Snap a pivot coordinate to the grid (unless off or `free`), kept inside 0..max. */
    snapPos(v, max, free = false) {
      if (!this.grid.snap || free) return RT.clamp(v, 0, max);
      const s = this.grid.step;
      let r = Math.round(v / s) * s;
      if (r > max) r -= s;
      return RT.clamp(r, 0, max);
    }

    /** Snap an angle (radians) to the rotation interval, if that is on. */
    snapAngle(a, free = false) {
      if (!this.grid.snapRot || free) return a;
      const s = RT.rad(this.grid.rotStep);
      return Math.round(a / s) * s;
    }

    /** Rebuild the saved tank. Returns false if there is nothing usable. */
    restoreScene(s) {
      if (!Array.isArray(s.objects) || !Array.isArray(s.tank)) return false;
      try {
        this.clearAll();
        this.resizeTank(+s.tank[0] || K.W, +s.tank[1] || K.H);
        const objs = s.objects.map((o) => O.restore(o)).filter(Boolean);
        O.importCounters(s.names, objs);
        for (const o of objs) this.add(o);
        this.select(null);
        this.resetWaves();
        $('#edges').value = this.sim.edges;
        if (s.colors && s.colors.peak) this.setColors(s.colors);
        return true;
      } catch (e) {
        console.warn('Could not restore the saved tank', e);
        this.clearAll();
        return false;
      }
    }

    // ------------------------------------------------------------- loop

    rebuild() {
      if (this.mediumDirty) {
        O.rasterize(this.sim, this.objects);
        this.mediumDirty = false;
      }
      if (this.elementsDirty) {
        O.buildElements(this.sim, this.objects);
        this.elementsDirty = false;
      }
    }

    advance(steps) {
      this.rebuild();
      for (let k = 0; k < steps; k++) {
        this.sim.step();
        this.recorder.record(this.sim, this.objects);
      }
    }

    frame(now) {
      // Run as many solver steps as the chosen speed calls for since the last
      // frame, so playback speed does not depend on the display's refresh rate.
      const dt = this.lastFrame === null ? 1 / 60 : Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      if (this.running) {
        this.stepAcc += (this.speed * dt) / K.DT;
        let n = Math.floor(this.stepAcc);
        this.stepAcc -= n;
        if (n > K.MAX_STEPS_PER_FRAME) { n = K.MAX_STEPS_PER_FRAME; this.stepAcc = 0; } // big tanks: drop, don't spiral
        this.advance(n);
      } else this.rebuild();
      if (this.view !== '3d') this.r2d.draw();
      if (this.view !== '2d') this.r3d.draw();
      this.scope.draw();
      $('#clock').textContent = `t = ${this.sim.time.toFixed(2)} s`;
      if ((this.saveTimer += dt) > 1) { this.saveTimer = 0; this.save(); }
      requestAnimationFrame(this.frame);
    }

    // --------------------------------------------------------------- UI

    setView(v) {
      this.view = v;
      document.querySelectorAll('#viewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
      $('#view2d').classList.toggle('hidden', v === '3d');
      $('#view3d').classList.toggle('hidden', v === '2d');
      this.resize();
    }

    setTool(t) {
      this.tool = t;
      document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
      $('#c2d').style.cursor = t === 'select' ? 'default' : 'crosshair';
      if (t === 'lens') $('#material').value = 'refractive';
    }

    setRunning(r) {
      this.running = r;
      $('#btnPlay').textContent = r ? '❚❚ Pause' : '▶ Play';
      $('#btnPlay').classList.toggle('on', !r);
    }

    resize() {
      this.r2d.resize();
      this.r3d.resize();
      this.scope.resize();
    }

    bindToolbar() {
      // Buttons should not keep focus, or Space would both press them and toggle play.
      document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button'); if (b) b.blur(); });
      $('#btnPlay').addEventListener('click', () => this.setRunning(!this.running));
      $('#btnStep').addEventListener('click', () => { this.setRunning(false); this.advance(K.STEP_BUTTON_STEPS); });
      $('#btnResetWaves').addEventListener('click', () => this.resetWaves());
      $('#btnClear').addEventListener('click', () => this.clearAll());
      document.querySelectorAll('#viewSeg button').forEach((b) => b.addEventListener('click', () => this.setView(b.dataset.view)));
      document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => this.setTool(b.dataset.tool)));

      // Speed slider is logarithmic: 0..100 -> SPEED_MIN..SPEED_MAX x real time.
      const speed = $('#speed');
      const [sMin, sMax] = [K.SPEED_MIN, K.SPEED_MAX];
      const toSpeed = (v) => sMin * Math.pow(sMax / sMin, v / 100);
      const toSlider = (x) => (100 * Math.log(x / sMin)) / Math.log(sMax / sMin);
      const showSpeed = () => { $('#speedLabel').textContent = (this.speed < 0.1 ? this.speed.toFixed(3) : this.speed.toFixed(2)) + '×'; };
      speed.value = toSlider(this.speed);
      showSpeed();
      speed.addEventListener('input', () => { this.speed = toSpeed(+speed.value); showSpeed(); });
      const gain = $('#gain');
      gain.value = this.gain;
      gain.addEventListener('input', () => { this.gain = +gain.value; });
      $('#edges').addEventListener('change', (e) => { this.sim.edges = e.target.value; this.mediumDirty = true; });
      $('#span').addEventListener('change', (e) => { this.scopeSpan = +e.target.value; });
      $('#span').value = String(this.scopeSpan);

      // Vertical range of receiver lanes
      const range = $('#vrange'), fixedBox = $('#vfixed');
      const syncRange = () => { fixedBox.disabled = this.scopeRange !== 'fixed'; };
      range.value = this.scopeRange;
      fixedBox.value = this.scopeFixed;
      range.addEventListener('change', () => { this.scopeRange = range.value; syncRange(); range.blur(); });
      const applyFixed = () => {
        const v = parseFloat(fixedBox.value);
        if (Number.isFinite(v) && v > 0) this.scopeFixed = v;
      };
      fixedBox.addEventListener('input', applyFixed);
      fixedBox.addEventListener('change', () => { applyFixed(); fixedBox.value = this.scopeFixed; });
      fixedBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') fixedBox.blur(); });
      syncRange();

      // Tank size
      const applySize = () => this.resizeTank(+$('#tankW').value || this.sim.W, +$('#tankH').value || this.sim.H);
      for (const id of ['#tankW', '#tankH']) {
        const box = $(id);
        box.min = id === '#tankW' ? K.TANK_MIN[0] : K.TANK_MIN[1];
        box.max = id === '#tankW' ? K.TANK_MAX[0] : K.TANK_MAX[1];
        box.addEventListener('change', applySize);
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); });
      }
      $('#tankW').value = this.sim.W;
      $('#tankH').value = this.sim.H;
      $('#tankFit').addEventListener('click', () => {
        // Match the tank's aspect ratio to the 2D view, keeping its area.
        const v = $('#view2d').getBoundingClientRect();
        const area = this.sim.W * this.sim.H;
        const aspect = Math.max(0.2, (v.width - 36) / Math.max(1, v.height - 36));
        this.resizeTank(Math.sqrt(area * aspect), Math.sqrt(area / aspect));
      });

      // Grid: spacing, gridline opacity, snapping
      const gridStep = $('#gridStep'), op = $('#gridOpacity'), opNum = $('#gridOpacityNum');
      const snapMove = $('#snapMove'), snapRot = $('#snapRot'), rotStep = $('#rotStep');
      const showGrid = () => {
        gridStep.value = this.grid.step;
        op.value = opNum.value = Math.round(this.grid.opacity * 100);
        snapMove.checked = this.grid.snap;
        snapRot.checked = this.grid.snapRot;
        rotStep.value = this.grid.rotStep;
        rotStep.disabled = !this.grid.snapRot;
      };
      showGrid();
      const numBox = (box, lo, hi, set) => {
        box.addEventListener('input', () => { const v = parseFloat(box.value); if (Number.isFinite(v) && v >= lo && v <= hi) set(v); });
        box.addEventListener('change', () => { const v = parseFloat(box.value); if (Number.isFinite(v)) set(RT.clamp(v, lo, hi)); showGrid(); });
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); });
      };
      numBox(gridStep, 2, 200, (v) => { this.grid.step = v; });
      numBox(opNum, 0, 100, (v) => { this.grid.opacity = v / 100; op.value = v; });
      numBox(rotStep, 0.5, 180, (v) => { this.grid.rotStep = v; });
      op.addEventListener('input', () => { this.grid.opacity = +op.value / 100; opNum.value = op.value; });
      snapMove.addEventListener('change', () => { this.grid.snap = snapMove.checked; showGrid(); });
      snapRot.addEventListener('change', () => { this.grid.snapRot = snapRot.checked; showGrid(); });

      // 2D zoom controls
      const zoomBy = (f) => this.r2d.zoomAt(this.r2d.cssW / 2, this.r2d.cssH / 2, f);
      $('#zoomIn').addEventListener('click', () => zoomBy(1.25));
      $('#zoomOut').addEventListener('click', () => zoomBy(0.8));
      $('#zoomFit').addEventListener('click', () => this.r2d.resetView());
      this.r2d.onViewChange = (z) => { $('#zoomLabel').textContent = Math.round(z * 100) + '%'; };

      // Wave colours
      $('#peakColor').addEventListener('input', (e) => this.setColors({ peak: e.target.value }));
      $('#flatColor').addEventListener('input', (e) => this.setColors({ flat: e.target.value }));
      $('#troughColor').addEventListener('input', (e) => this.setColors({ trough: e.target.value }));
      $('#colorReset').addEventListener('click', () => this.setColors({ ...RT.theme.wave }));

      // Theme
      const themeSel = $('#theme');
      themeSel.innerHTML = Object.entries(RT.themes).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join('');
      themeSel.value = RT.themeName;
      themeSel.addEventListener('change', () => this.setTheme(themeSel.value));
      this.setColors(this.colors);

      const preset = $('#preset');
      preset.innerHTML = '<option value="">Load preset…</option>' +
        Object.entries(RT.presets).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('');
      preset.addEventListener('change', () => {
        if (preset.value) this.loadPreset(preset.value);
        preset.value = '';
        preset.blur();
      });
    }

    pointerGrid(e) {
      const r = e.currentTarget.getBoundingClientRect();
      return this.r2d.toGrid(e.clientX - r.left, e.clientY - r.top);
    }

    /** Topmost object under the pointer: receivers, then sources, then obstacles. */
    pick(gx, gy) {
      const tol = 7 / this.r2d.scale;
      const rank = { receiver: 0, source: 1, obstacle: 2 };
      const cands = this.objects.filter((o) => O.hit(o, gx, gy, tol));
      cands.sort((a, b) => rank[a.kind] - rank[b.kind] || this.objects.indexOf(b) - this.objects.indexOf(a));
      return cands[0] || null;
    }

    pickHandle(e) {
      if (!this.selected) return null;
      const r = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      let best = null, bestD = 10;
      for (const h of this.r2d.handlePositions(this.selected)) {
        const d = Math.hypot(h.sx - px, h.sy - py);
        if (d < bestD) { best = h; bestD = d; }
      }
      return best;
    }

    /** Collapsible side panels and waveform panel (state remembered per browser). */
    bindPanels() {
      const panels = { tools: '#tools', inspector: '#inspector', scope: '#scopePanel' };
      let saved = {};
      try { saved = JSON.parse(localStorage.getItem('rt.panels') || '{}'); } catch (e) { /* ignore */ }
      const set = (name, collapsed) => {
        const el = $(panels[name]);
        el.classList.toggle('collapsed', collapsed);
        const btn = el.querySelector('.collapse-btn');
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.title = (collapsed ? 'Show ' : 'Hide ') + btn.dataset.label;
        saved[name] = collapsed;
        try { localStorage.setItem('rt.panels', JSON.stringify(saved)); } catch (e) { /* ignore */ }
        this.resize();
      };
      for (const name of Object.keys(panels)) {
        const el = $(panels[name]);
        el.querySelector('.collapse-btn').addEventListener('click', () => set(name, !el.classList.contains('collapsed')));
        if (saved[name]) set(name, true);
      }
      // Waveform panel height: drag its top edge.
      const scopePanel = $('#scopePanel'), grip = scopePanel.querySelector('.scope-grip');
      const setScopeH = (h) => {
        h = Math.round(RT.clamp(h, 90, Math.max(120, window.innerHeight * 0.75)));
        scopePanel.style.height = h + 'px';
        saved.scopeH = h;
        try { localStorage.setItem('rt.panels', JSON.stringify(saved)); } catch (e) { /* ignore */ }
        this.resize();
      };
      if (saved.scopeH) setScopeH(saved.scopeH);
      grip.addEventListener('pointerdown', (e) => {
        const y0 = e.clientY, h0 = scopePanel.getBoundingClientRect().height;
        grip.setPointerCapture(e.pointerId);
        grip.classList.add('dragging');
        const move = (ev) => setScopeH(h0 - (ev.clientY - y0));
        const up = () => { grip.classList.remove('dragging'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
      });
      this.togglePanel = (name) => set(name, !$(panels[name]).classList.contains('collapsed'));
    }

    pickTankGrip(e) {
      if (this.tool !== 'select') return null;
      const r = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const grips = this.r2d.tankGrips();
      // The corner wins where it overlaps an edge grip.
      for (const g of [grips[2], grips[0], grips[1]]) {
        const tolX = g.id === 's' ? 18 : 8, tolY = g.id === 'e' ? 18 : 8;
        if (Math.abs(px - g.sx) <= tolX && Math.abs(py - g.sy) <= tolY) return g;
      }
      return null;
    }

    bindCanvas() {
      const c = $('#c2d');
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        // Pinch-zoom on trackpads arrives as ctrl+wheel with small deltas.
        const k = e.ctrlKey ? 0.01 : 0.0015;
        this.r2d.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * k));
      }, { passive: false });
      c.addEventListener('dblclick', (e) => {
        const [gx, gy] = this.pointerGrid(e);
        if (this.tool === 'select' && !this.pick(gx, gy)) this.r2d.resetView();
      });
      c.addEventListener('pointerdown', (e) => {
        // Give keyboard shortcuts back to the tank (canvas is not focusable).
        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        const [gx, gy] = this.pointerGrid(e);
        c.setPointerCapture(e.pointerId);
        if (e.button === 1) { // middle-drag pans in any mode
          e.preventDefault();
          this.drag = { mode: 'pan', x: e.clientX, y: e.clientY };
          c.style.cursor = 'grabbing';
          return;
        }
        if (e.button === 2) {
          const o = this.pick(gx, gy);
          if (o) this.remove(o);
          return;
        }
        if (this.tool !== 'select') {
          if (gx < 0 || gy < 0 || gx > this.sim.W || gy > this.sim.H) return;
          const opts = RT.TYPES[this.tool].kind === 'obstacle' ? { material: $('#material').value } : {};
          const o = O.create(this.tool, this.snapPos(gx, this.sim.W - 1, e.altKey), this.snapPos(gy, this.sim.H - 1, e.altKey), opts);
          this.add(o);
          this.select(o);
          if (!e.shiftKey) this.setTool('select');
          this.drag = { mode: 'move', o, dx: 0, dy: 0 };
          return;
        }
        const h = this.pickHandle(e);
        if (h) {
          this.drag = { mode: 'handle', o: this.selected, h };
          return;
        }
        const grip = this.pickTankGrip(e);
        if (grip) {
          this.drag = { mode: 'tank', grip };
          this.tankDrag = { W: this.sim.W, H: this.sim.H };
          return;
        }
        const o = this.pick(gx, gy);
        this.select(o);
        if (o) this.drag = { mode: 'move', o, dx: gx - o.x, dy: gy - o.y };
        else if (this.r2d.zoom > 1) { // drag empty water to pan when zoomed in
          this.drag = { mode: 'pan', x: e.clientX, y: e.clientY };
          c.style.cursor = 'grabbing';
        }
      });
      c.addEventListener('pointermove', (e) => {
        const [gx, gy] = this.pointerGrid(e);
        const d = this.drag;
        if (!d) {
          const hov = this.tool === 'select' ? this.pick(gx, gy) : null;
          this.r2d.hover = hov;
          if (this.tool === 'select') {
            const grip = this.pickTankGrip(e);
            c.style.cursor = this.pickHandle(e) ? 'grab' : grip ? grip.cursor : hov ? 'move' : this.r2d.zoom > 1 ? 'grab' : 'default';
          }
          return;
        }
        if (d.mode === 'pan') {
          this.r2d.panBy(e.clientX - d.x, e.clientY - d.y);
          d.x = e.clientX;
          d.y = e.clientY;
          return;
        }
        if (d.mode === 'tank') {
          const [minW, minH] = K.TANK_MIN, [maxW, maxH] = K.TANK_MAX;
          if (d.grip.id !== 's') this.tankDrag.W = Math.round(RT.clamp(gx, minW, maxW));
          if (d.grip.id !== 'e') this.tankDrag.H = Math.round(RT.clamp(gy, minH, maxH));
          return;
        }
        if (d.mode === 'move') {
          d.o.x = this.snapPos(gx - d.dx, this.sim.W - 1, e.altKey);
          d.o.y = this.snapPos(gy - d.dy, this.sim.H - 1, e.altKey);
        } else {
          const [lx, ly] = O.toLocal(d.o, gx, gy);
          const a0 = d.o.angle;
          d.h.apply(d.o, lx, ly, gx, gy);
          if (d.o.angle !== a0) d.o.angle = this.snapAngle(d.o.angle, e.altKey);
        }
        this.objectChanged(d.o);
        this.inspector.refresh();
      });
      const end = () => {
        if (this.drag && this.drag.mode === 'tank') {
          const { W, H } = this.tankDrag;
          this.tankDrag = null;
          this.resizeTank(W, H);
        } else if (this.drag && this.drag.mode === 'pan') {
          c.style.cursor = this.tool === 'select' ? 'default' : 'crosshair';
        } else if (this.drag) this.inspector.build();
        this.drag = null;
      };
      c.addEventListener('pointerup', end);
      c.addEventListener('pointercancel', end);
      c.addEventListener('pointerleave', () => { this.r2d.hover = null; });
    }

    bindKeys() {
      window.addEventListener('keydown', (e) => {
        const tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
        if (e.key === ' ') { e.preventDefault(); this.setRunning(!this.running); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { if (this.selected) { e.preventDefault(); this.remove(this.selected); } }
        else if (e.key === 'Escape') { this.setTool('select'); this.select(null); }
        else if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (this.selected) this.duplicate(this.selected); }
        else if ((e.key === 'q' || e.key === 'e') && this.selected && this.selected.type !== 'point' && this.selected.type !== 'receiver') {
          const step = RT.rad(this.grid.snapRot ? this.grid.rotStep : 5);
          let a = this.selected.angle + (e.key === 'e' ? step : -step);
          a = Math.atan2(Math.sin(a), Math.cos(a)); // keep within ±180°
          this.selected.angle = this.snapAngle(a);
          this.objectChanged(this.selected);
          this.inspector.refresh();
        } else {
          const map = { v: 'select', p: 'point', w: 'linesrc', a: 'array', h: 'headlight', k: 'laser', r: 'receiver', y: 'rxarray', l: 'line', b: 'parabola', x: 'box', c: 'circle', n: 'lens' };
          const t = map[e.key.toLowerCase()];
          if (t && !e.ctrlKey && !e.metaKey) this.setTool(t);
        }
        if (e.key === '0') this.r2d.resetView();
        if (e.key === '=' || e.key === '+') this.r2d.zoomAt(this.r2d.cssW / 2, this.r2d.cssH / 2, 1.25);
        if (e.key === '-') this.r2d.zoomAt(this.r2d.cssW / 2, this.r2d.cssH / 2, 0.8);
        if (e.key === '[') this.togglePanel('tools');
        if (e.key === ']') this.togglePanel('inspector');
        if (e.key === '\\') this.togglePanel('scope');
        if (e.key === '1') this.setView('2d');
        if (e.key === '2') this.setView('3d');
        if (e.key === '3') this.setView('split');
      });
    }
  }

  window.addEventListener('DOMContentLoaded', () => { RT.app = new App(); });
})();
