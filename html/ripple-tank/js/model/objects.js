// Tank objects: sources, receivers and obstacles.
//
// Every object is a plain record { id, type, kind, x, y, angle, ...params }
// positioned in grid coordinates (1 unit = 1 cell = 1 mm, y pointing down).
// Shapes are described in the object's local frame (rotated by `angle`) and
// are rasterised into the simulation's media arrays by rasterize().
(function () {
  const K = RT.const;
  const clamp = RT.clamp;

  // Source / receiver colours come from the active theme's palette; each
  // object keeps its palette index so it can be recoloured on a theme change.
  function paletteColor(o) {
    const list = RT.theme.palette[o.kind];
    return list[o.colorIndex % list.length];
  }

  function recolor(objects) {
    for (const o of objects) if (o.kind !== 'obstacle') o.color = paletteColor(o);
  }

  const MATERIALS = {
    reflective: { id: 1, label: 'Reflective' },
    opaque: { id: 2, label: 'Opaque (absorbing)' },
    refractive: { id: 3, label: 'Refractive' },
  };

  // freq / amp / phase are the main tone; `tones` holds any extra tones
  // ({ freq, amp, phase }) for frequency-division multiplexing (FDM).
  const SOURCE_DEFAULTS = { freq: 15, amp: 1, phase: 0, wave: 'sine', repeat: 1, tones: [] };
  const MAX_TONES = 8; // extra tones per source

  const TYPES = {
    point: { kind: 'source', label: 'Point source', defaults: () => ({ ...SOURCE_DEFAULTS }) },
    array: {
      kind: 'source', label: 'Linear array',
      defaults: () => ({ ...SOURCE_DEFAULTS, length: 100, elements: 51, steer: 0 }),
    },
    linesrc: {
      kind: 'source', label: 'Line source',
      // emit: 'forward' radiates one parallel wavefront toward local +x;
      // 'both' radiates to both sides like a vibrating bar.
      // span: 'full' stretches the line across the whole tank.
      defaults: () => ({ ...SOURCE_DEFAULTS, length: 160, emit: 'forward', span: 'custom' }),
    },
    headlight: {
      kind: 'source', label: 'Parabolic reflector',
      defaults: () => ({ ...SOURCE_DEFAULTS, focal: 10, aperture: 70, thickness: 3 }),
    },
    // A narrow coherent beam: a one-sided line emitter with a Gaussian
    // (TEM00-like) profile across it. width is the 1/e² intensity diameter;
    // focus 'focused' curves the wavefront to converge at focusDist ahead.
    laser: {
      kind: 'source', label: 'Laser',
      defaults: () => ({ ...SOURCE_DEFAULTS, freq: 30, width: 50, focus: 'collimated', focusDist: 160 }),
    },
    receiver: { kind: 'receiver', label: 'Receiver', defaults: () => ({}) },
    // A line of receiver elements along the local y axis. display: how the
    // scope shows it ('stacked' traces or an element x time 'image').
    rxarray: { kind: 'receiver', label: 'Receiver array', defaults: () => ({ length: 120, elements: 16, display: 'stacked' }) },
    line: { kind: 'obstacle', label: 'Line', defaults: () => ({ length: 100, thickness: 3 }) },
    parabola: { kind: 'obstacle', label: 'Parabola', defaults: () => ({ focal: 25, aperture: 120, thickness: 3 }) },
    box: { kind: 'obstacle', label: 'Box', defaults: () => ({ w: 60, h: 40 }) },
    circle: { kind: 'obstacle', label: 'Circle', defaults: () => ({ r: 25 }) },
    lens: { kind: 'obstacle', label: 'Lens', defaults: () => ({ aperture: 110, thickness: 34 }) },
  };

  // Name counters: sources and receivers share one each (S1, S2… / R1, R2…),
  // obstacles count per shape (Line 1, Box 1…).
  const counters = {};
  let nextId = 1;

  // Current tank size (cells). Full-span line sources and inspector limits depend on it.
  const tank = { W: K.W, H: K.H };
  function setTank(W, H) { tank.W = W; tank.H = H; }

  /** World positions of a receiver array's elements, first to last along local +y. */
  function elementPositions(o) {
    const N = Math.max(1, Math.round(o.elements));
    const out = [];
    for (let k = 0; k < N; k++) out.push(toWorld(o, 0, N === 1 ? 0 : -o.length / 2 + (o.length * k) / (N - 1)));
    return out;
  }

  /** Effective length of a line source or array. */
  function spanLength(o) {
    return o.type === 'linesrc' && o.span === 'full' ? 2 * Math.hypot(tank.W, tank.H) : o.length;
  }
  const counterKey = (o) => (o.kind === 'obstacle' ? o.type : o.kind);
  const nextCount = (o) => (counters[counterKey(o)] = (counters[counterKey(o)] || 0) + 1);

  function resetCounters() {
    for (const k of Object.keys(counters)) delete counters[k];
  }

  /** Naming counters and the next id, for saving the page state. */
  function exportCounters() {
    return { counters: { ...counters }, nextId };
  }

  function importCounters(s, objects) {
    resetCounters();
    if (s && s.counters) for (const [k, v] of Object.entries(s.counters)) if (Number.isFinite(v)) counters[k] = v;
    const maxId = objects.reduce((m, o) => Math.max(m, o.id), 0);
    nextId = Math.max(nextId, maxId + 1, (s && s.nextId) || 0);
  }

  /** Rebuild a saved object: defaults first, so older saves gain new fields. */
  function restore(saved) {
    if (!saved || !TYPES[saved.type]) return null;
    const { type, x, y, ...rest } = saved;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const keep = nextId;
    const o = create(type, x, y, rest);
    if (!Number.isFinite(o.id)) o.id = keep;
    o.kind = TYPES[type].kind;
    if (o.kind !== 'obstacle') o.color = paletteColor(o);
    return o;
  }

  function assignName(o) {
    const k = nextCount(o);
    if (o.kind === 'source' || o.kind === 'receiver') {
      o.name = (o.kind === 'source' ? 'S' : 'R') + k;
      o.colorIndex = k - 1;
      o.color = paletteColor(o);
    } else {
      o.name = TYPES[o.type].label + ' ' + k;
    }
  }

  function create(type, x, y, opts = {}) {
    const T = TYPES[type];
    if (!T) throw new Error('Unknown object type ' + type);
    const o = { id: nextId++, type, kind: T.kind, x, y, angle: 0, ...T.defaults() };
    assignName(o);
    if (T.kind === 'source') {
      o.start = 0; // sim time the source was switched on (for its envelope)
    } else if (T.kind === 'obstacle') {
      o.material = 'reflective';
      o.n = 1.5;
    }
    Object.assign(o, opts);
    if (opts.angleDeg !== undefined) { o.angle = RT.rad(opts.angleDeg); delete o.angleDeg; }
    // Each source owns its tone list (the defaults object is shared).
    if (T.kind === 'source') o.tones = (o.tones || []).map((tn) => ({ ...tn }));
    return o;
  }

  function clone(o) {
    const c = JSON.parse(JSON.stringify(o));
    c.id = nextId++;
    assignName(c);
    return c;
  }

  // ---------------------------------------------------------------- signals

  /**
   * Drive signal of a source at sim time t (seconds). The carrier uses the
   * absolute time so equal-frequency sources stay mutually coherent; the
   * envelope uses the time since the source was switched on.
   */
  /** All tones of a source: the main one first, then the extra (FDM) tones. */
  function tonesOf(src) {
    const list = [{ freq: src.freq, amp: src.amp, phase: src.phase }];
    if (src.tones) for (const tn of src.tones) list.push(tn);
    return list;
  }

  /**
   * Drive signal of a source at sim time t (seconds): the sum of its tones,
   * or only tone `only` (0 = main) when given. Every tone shares one
   * envelope, so the per-tone parts add up to the whole.
   */
  function signal(src, t, only = -1) {
    const ts = t - src.start;
    if (ts < 0) return 0;
    const list = tonesOf(src);
    let fmin = Infinity;
    for (const tn of list) if (tn.freq > 0 && tn.freq < fmin) fmin = tn.freq;
    if (!Number.isFinite(fmin)) return 0;
    let sum = 0;
    if (src.wave === 'pulse') {
      // A Gaussian burst per tone, all centred together; widths scale with 1/f.
      const tp = ts % Math.max(src.repeat, 0.05);
      const tc = 1.5 / fmin;
      for (let i = 0; i < list.length; i++) {
        if (only >= 0 && i !== only) continue;
        const { freq, amp, phase } = list[i];
        if (!amp || !(freq > 0)) continue;
        const z = ((tp - tc) * freq) / 0.55;
        sum += amp * Math.exp(-z * z) * Math.sin(2 * Math.PI * freq * (tp - tc) + RT.rad(phase));
      }
      return sum;
    }
    // Continuous: ramp in over two periods of the lowest tone. The carrier
    // uses absolute time so equal-frequency sources stay mutually coherent.
    const r = Math.min(1, (ts * fmin) / 2);
    const env = r * r * (3 - 2 * r);
    for (let i = 0; i < list.length; i++) {
      if (only >= 0 && i !== only) continue;
      const { freq, amp, phase } = list[i];
      if (!amp || !(freq > 0)) continue;
      sum += amp * Math.sin(2 * Math.PI * freq * t + RT.rad(phase));
    }
    return env * sum;
  }

  // --------------------------------------------------------------- geometry

  function toLocal(o, wx, wy) {
    const c = Math.cos(o.angle), s = Math.sin(o.angle);
    const dx = wx - o.x, dy = wy - o.y;
    return [dx * c + dy * s, -dx * s + dy * c];
  }

  function toWorld(o, lx, ly) {
    const c = Math.cos(o.angle), s = Math.sin(o.angle);
    return [o.x + lx * c - ly * s, o.y + lx * s + ly * c];
  }

  function lensGeom(o) {
    const a = o.aperture / 2;
    const t = Math.min(o.thickness, o.aperture - 1) / 2; // half thickness
    const R = (a * a + t * t) / (2 * t);
    return { R, d: R - t, a, t };
  }

  /** Depth of a parabola y^2 = 4 f x at half-aperture A/2. */
  function parabolaDepth(f, aperture) {
    return (aperture * aperture) / (16 * f);
  }

  /** Is local point on a parabolic shell x = y^2/(4f) (opening toward +x)? */
  function parabolaHit(lx, ly, f, aperture, th, pad) {
    if (Math.abs(ly) > aperture / 2 + pad) return false;
    const g = ly / (2 * f);
    const dist = Math.abs(lx - (ly * ly) / (4 * f)) / Math.sqrt(1 + g * g);
    return dist <= th / 2 + pad;
  }

  /** Point-in-shape test in the object's local frame, grown by `pad` cells. */
  function insideLocal(o, lx, ly, pad = 0) {
    switch (o.type) {
      case 'line': {
        const h = o.length / 2;
        const cx = clamp(lx, -h, h);
        return Math.hypot(lx - cx, ly) <= o.thickness / 2 + pad;
      }
      case 'parabola':
        return parabolaHit(lx, ly, o.focal, o.aperture, o.thickness, pad);
      case 'headlight':
        // Reflector shell; the object origin is the focus, the vertex sits at -f.
        return parabolaHit(lx + o.focal, ly, o.focal, o.aperture, o.thickness, pad);
      case 'box':
        return Math.abs(lx) <= o.w / 2 + pad && Math.abs(ly) <= o.h / 2 + pad;
      case 'circle':
        return lx * lx + ly * ly <= (o.r + pad) * (o.r + pad);
      case 'lens': {
        const { R, d } = lensGeom(o);
        const r2 = (R + pad) * (R + pad);
        return (lx - d) * (lx - d) + ly * ly <= r2 && (lx + d) * (lx + d) + ly * ly <= r2;
      }
      default:
        return false;
    }
  }

  function boundRadius(o) {
    switch (o.type) {
      case 'line': return o.length / 2 + o.thickness;
      case 'parabola': return Math.hypot(parabolaDepth(o.focal, o.aperture), o.aperture / 2) + o.thickness;
      case 'headlight': return Math.hypot(o.focal + parabolaDepth(o.focal, o.aperture), o.aperture / 2) + o.thickness;
      case 'box': return Math.hypot(o.w, o.h) / 2;
      case 'circle': return o.r;
      case 'lens': return Math.hypot(o.aperture, o.thickness) / 2;
      case 'array': return o.length / 2;
      case 'linesrc': return spanLength(o) / 2;
      case 'rxarray': return o.length / 2;
      case 'laser': return Math.hypot(LASER_BODY, o.width);
      default: return 4;
    }
  }

  // ---------------------------------------------------------- rasterisation

  /** Rebuild the simulation media from the obstacles (and headlight reflectors). */
  function rasterize(sim, objects) {
    sim.resetMedium();
    const { W, H, wall, mat, c2, opaque } = sim;
    for (const o of objects) {
      const isShell = o.type === 'headlight';
      if (o.kind !== 'obstacle' && !isShell) continue;
      const material = isShell ? 'reflective' : o.material;
      const mid = MATERIALS[material].id;
      const c2n = K.C2 / (clamp(o.n, K.N_MIN, K.N_MAX) ** 2);
      const br = boundRadius(o) + 2;
      const x0 = Math.max(1, Math.floor(o.x - br)), x1 = Math.min(W - 2, Math.ceil(o.x + br));
      const y0 = Math.max(1, Math.floor(o.y - br)), y1 = Math.min(H - 2, Math.ceil(o.y + br));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const [lx, ly] = toLocal(o, x, y);
          if (!insideLocal(o, lx, ly)) continue;
          const i = y * W + x;
          // Later objects override earlier ones.
          mat[i] = mid;
          wall[i] = mid === 1 ? 1 : 0;
          c2[i] = mid === 3 ? c2n : K.C2;
          opaque[i] = mid === 2 ? K.OPAQUE_DAMP : 0;
        }
      }
    }
    sim.finalizeMedium();
  }

  // ---------------------------------------------------------------- emitters

  /** A small Gaussian blob of driven cells centred on (px, py). */
  function blob(sim, px, py) {
    const { W, H } = sim;
    const cells = [], w = [];
    const sigma = 1.0;
    let sum = 0;
    for (let y = Math.floor(py) - 2; y <= Math.ceil(py) + 2; y++) {
      for (let x = Math.floor(px) - 2; x <= Math.ceil(px) + 2; x++) {
        if (x < 1 || y < 1 || x > W - 2 || y > H - 2) continue;
        const r2 = (x - px) ** 2 + (y - py) ** 2;
        if (r2 > 6.25) continue;
        const v = Math.exp(-r2 / (2 * sigma * sigma));
        cells.push(y * W + x);
        w.push(v);
        sum += v;
      }
    }
    return { cells: Int32Array.from(cells), w: Float32Array.from(w, (v) => v / (sum || 1)) };
  }

  /** Forcing gain so a unit-amplitude point source gives a field of order 1 nearby. */
  const POINT_GAIN = 1.5;

  /**
   * Line-source drive per unit length at 15 Hz. A line forcing's plane-wave
   * response falls as 1/f, so the drive is scaled by f / 15 to keep the
   * radiated amplitude roughly independent of frequency (~0.8 per unit amp).
   */
  const LINE_GAIN = 0.06;

  /**
   * A continuous strip of driven cells along the local y axis at local
   * x = off: Gaussian across the strip, with soft ends (unless it spans the
   * tank) to limit edge diffraction.
   */
  function strip(sim, o, off, L) {
    const { W, H } = sim;
    const cells = [], w = [];
    const half = L / 2;
    const taper = o.span === 'full' ? 0 : Math.min(12, L / 4);
    const br = half + Math.abs(off) + 4;
    const x0 = Math.max(1, Math.floor(o.x - br)), x1 = Math.min(W - 2, Math.ceil(o.x + br));
    const y0 = Math.max(1, Math.floor(o.y - br)), y1 = Math.min(H - 2, Math.ceil(o.y + br));
    const norm = 1 / Math.sqrt(2 * Math.PI);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [lx, ly] = toLocal(o, x, y);
        const dx = lx - off;
        if (dx < -3 || dx > 3 || Math.abs(ly) > half) continue;
        let v = Math.exp(-0.5 * dx * dx) * norm;
        if (taper > 0) {
          const t = Math.min(1, (half - Math.abs(ly)) / taper);
          v *= Math.sin((t * Math.PI) / 2) ** 2;
        }
        if (v < 1e-4) continue;
        cells.push(y * W + x);
        w.push(v);
      }
    }
    return { cells: Int32Array.from(cells), w: Float32Array.from(w) };
  }

  /** Length of a laser's drawn housing behind its emitting face (mm). */
  const LASER_BODY = 26;

  /**
   * A laser's emitter rows: the aperture split into 1-cell rows along local
   * y at local x = off, each Gaussian across the strip and weighted by the
   * beam profile exp(-(y/w0)²). Rows are separate so a focused beam can
   * delay each one. Returns [{ ly, cells, w }].
   */
  function beamRows(sim, o, off) {
    const { W, H } = sim;
    const w0 = o.width / 2;
    const half = 2 * w0; // amplitude has fallen to e^-4 here
    const rows = new Map();
    const br = Math.hypot(half, Math.abs(off) + 4);
    const x0 = Math.max(1, Math.floor(o.x - br)), x1 = Math.min(W - 2, Math.ceil(o.x + br));
    const y0 = Math.max(1, Math.floor(o.y - br)), y1 = Math.min(H - 2, Math.ceil(o.y + br));
    const norm = 1 / Math.sqrt(2 * Math.PI);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [lx, ly] = toLocal(o, x, y);
        const dx = lx - off;
        if (dx < -3 || dx > 3 || Math.abs(ly) > half) continue;
        const v = Math.exp(-0.5 * dx * dx) * norm * Math.exp(-(ly * ly) / (w0 * w0));
        if (v < 1e-4) continue;
        const k = Math.round(ly);
        if (!rows.has(k)) rows.set(k, { ly: k, cells: [], w: [] });
        const r = rows.get(k);
        r.cells.push(y * W + x);
        r.w.push(v);
      }
    }
    return [...rows.values()].map((r) => ({ ly: r.ly, cells: Int32Array.from(r.cells), w: Float32Array.from(r.w) }));
  }

  /** Merge emitter rows into one element's cells and weights. */
  function mergeRows(rows) {
    const n = rows.reduce((a, r) => a + r.cells.length, 0);
    const cells = new Int32Array(n), w = new Float32Array(n);
    let k = 0;
    for (const r of rows) { cells.set(r.cells, k); w.set(r.w, k); k += r.cells.length; }
    return { cells, w };
  }

  function buildElements(sim, objects) {
    const els = [];
    for (const o of objects) {
      if (o.kind !== 'source') continue;
      if (o.type === 'point' || o.type === 'headlight') {
        els.push({ ...blob(sim, o.x, o.y), src: o, delay: 0, gain: POINT_GAIN });
      } else if (o.type === 'array') {
        const N = Math.max(1, Math.round(o.elements));
        const spacing = N > 1 ? o.length / (N - 1) : o.length;
        // Dense arrays behave as a continuous line: scale per-element drive
        // with spacing so the radiated plane wave does not grow with N.
        const gain = POINT_GAIN * Math.min(1, spacing / 12);
        const sinS = Math.sin(RT.rad(o.steer));
        const ys = [];
        for (let k = 0; k < N; k++) ys.push(N === 1 ? 0 : -o.length / 2 + spacing * k);
        // Steering is a linear time delay across the aperture (works for pulses too).
        const delays = ys.map((ly) => (ly * sinS) / K.C_CELLS);
        const dmin = Math.min(...delays);
        ys.forEach((ly, k) => {
          const [wx, wy] = toWorld(o, 0, ly);
          els.push({ ...blob(sim, wx, wy), src: o, delay: delays[k] - dmin, gain });
        });
      } else if (o.type === 'linesrc') {
        // Each tone gets its own strips: the drive is scaled by its own
        // frequency, and a one-sided line needs a quarter-wave spacing per
        // tone (one spacing would cancel the forward wave at twice its frequency).
        const L = spanLength(o);
        const front = strip(sim, o, 0, L);
        tonesOf(o).forEach((tn, i) => {
          if (!tn.amp || !(tn.freq > 0)) return;
          const g = LINE_GAIN * (tn.freq / 15);
          if (o.emit === 'both') {
            els.push({ ...front, src: o, delay: 0, gain: g * 1.7, tone: i });
          } else {
            // One-sided plane wave: a second strip a quarter wavelength behind,
            // driven inverted and delayed by its travel time. Toward -x the two
            // arrive in antiphase and cancel; toward +x they add.
            const d = K.C_CELLS / tn.freq / 4;
            els.push({ ...front, src: o, delay: 0, gain: g, tone: i });
            els.push({ ...strip(sim, o, -d, L), src: o, delay: d / K.C_CELLS, gain: -g, tone: i });
          }
        });
      } else if (o.type === 'laser') {
        // A one-sided line source (front strip plus an inverted strip a
        // quarter wave behind, per tone) with a Gaussian profile. Focusing
        // delays each row so all of them arrive at the focus together.
        const F = o.focusDist;
        const focused = o.focus === 'focused';
        const front = beamRows(sim, o, 0);
        const reach = (ly) => Math.hypot(F, ly);
        const far = Math.max(0, ...front.map((r) => reach(r.ly)));
        const lag = (ly) => (focused ? (far - reach(ly)) / K.C_CELLS : 0);
        tonesOf(o).forEach((tn, i) => {
          if (!tn.amp || !(tn.freq > 0)) return;
          const g = LINE_GAIN * (tn.freq / 15);
          const d = K.C_CELLS / tn.freq / 4;
          const back = beamRows(sim, o, -d);
          if (!focused) {
            els.push({ ...mergeRows(front), src: o, delay: 0, gain: g, tone: i });
            els.push({ ...mergeRows(back), src: o, delay: d / K.C_CELLS, gain: -g, tone: i });
            return;
          }
          for (const r of front) els.push({ cells: r.cells, w: r.w, src: o, delay: lag(r.ly), gain: g, tone: i });
          for (const r of back) els.push({ cells: r.cells, w: r.w, src: o, delay: lag(r.ly) + d / K.C_CELLS, gain: -g, tone: i });
        });
      }
    }
    sim.elements = els;
  }

  // ------------------------------------------------------------- interaction

  /**
   * Drag handles for the selected object, in local coordinates. Each one's
   * apply(o, lx, ly, wx, wy) updates the object from the pointer position.
   */
  function handles(o) {
    const out = [];
    const rotateAt = (lx, ly = 0, offset = 0) =>
      out.push({
        lx, ly, rotate: true,
        apply: (o, _lx, _ly, wx, wy) => {
          const a = Math.atan2(wy - o.y, wx - o.x) - offset;
          o.angle = Math.atan2(Math.sin(a), Math.cos(a)); // keep within ±180°
        },
      });
    switch (o.type) {
      case 'line':
        for (const sgn of [1, -1]) {
          out.push({
            lx: (sgn * o.length) / 2, ly: 0,
            apply: (o, lx, ly, wx, wy) => {
              o.length = clamp(2 * Math.hypot(wx - o.x, wy - o.y), 4, 2000);
              o.angle = Math.atan2(wy - o.y, wx - o.x) + (sgn < 0 ? Math.PI : 0);
            },
          });
        }
        break;
      case 'linesrc':
        if (o.span === 'full') { rotateAt(22); break; }
      // falls through: a custom-length line source edits like an array
      case 'rxarray':
      case 'array':
        for (const sgn of [1, -1]) {
          out.push({
            lx: 0, ly: (sgn * o.length) / 2,
            apply: (o, lx, ly, wx, wy) => {
              o.length = clamp(2 * Math.hypot(wx - o.x, wy - o.y), 2, 2000);
              o.angle = Math.atan2(wy - o.y, wx - o.x) - (sgn > 0 ? Math.PI / 2 : -Math.PI / 2);
            },
          });
        }
        rotateAt(22);
        break;
      case 'box':
        out.push({
          lx: o.w / 2, ly: o.h / 2,
          apply: (o, lx, ly) => { o.w = clamp(2 * Math.abs(lx), 4, 2000); o.h = clamp(2 * Math.abs(ly), 4, 2000); },
        });
        rotateAt(o.w / 2 + 20);
        break;
      case 'circle':
        out.push({ lx: o.r, ly: 0, apply: (o, lx, ly) => { o.r = clamp(Math.hypot(lx, ly), 3, 1000); } });
        break;
      case 'lens':
        out.push({
          lx: 0, ly: o.aperture / 2,
          apply: (o, lx, ly) => {
            o.aperture = clamp(2 * Math.abs(ly), 10, 1000);
            o.thickness = Math.min(o.thickness, o.aperture - 1);
          },
        });
        out.push({ lx: o.thickness / 2, ly: 0, apply: (o, lx) => { o.thickness = clamp(2 * Math.abs(lx), 2, o.aperture - 1); } });
        rotateAt(o.thickness / 2 + 20);
        break;
      case 'parabola': {
        const depth = parabolaDepth(o.focal, o.aperture);
        out.push({ lx: depth, ly: o.aperture / 2, apply: (o, lx, ly) => { o.aperture = clamp(2 * Math.abs(ly), 6, 1000); } });
        out.push({ lx: o.focal, ly: 0, focus: true, apply: (o, lx) => { o.focal = clamp(lx, 3, 500); } });
        rotateAt(Math.max(depth, o.focal) + 22);
        break;
      }
      case 'laser':
        for (const sgn of [1, -1]) {
          out.push({ lx: 0, ly: (sgn * o.width) / 2, apply: (o, lx, ly) => { o.width = clamp(2 * Math.abs(ly), 6, 0.8 * Math.max(tank.W, tank.H)); } });
        }
        if (o.focus === 'focused') out.push({ lx: o.focusDist, ly: 0, focus: true, apply: (o, lx) => { o.focusDist = clamp(lx, 10, 1.5 * Math.max(tank.W, tank.H)); } });
        rotateAt(-LASER_BODY - 18, 0, Math.PI);
        break;
      case 'headlight': {
        const depth = parabolaDepth(o.focal, o.aperture);
        out.push({ lx: depth - o.focal, ly: o.aperture / 2, apply: (o, lx, ly) => { o.aperture = clamp(2 * Math.abs(ly), 10, 600); } });
        out.push({ lx: -o.focal, ly: 0, apply: (o, lx) => { o.focal = clamp(-lx, 3, 200); } });
        rotateAt(Math.max(depth - o.focal, 0) + 24);
        break;
      }
      default:
        break;
    }
    return out;
  }

  /** Does the world point (wx, wy) hit the object, with a tolerance in cells? */
  function hit(o, wx, wy, tol) {
    if (o.type === 'point' || o.type === 'receiver') return Math.hypot(wx - o.x, wy - o.y) <= Math.max(tol, 4);
    const [lx, ly] = toLocal(o, wx, wy);
    if (o.type === 'array' || o.type === 'linesrc' || o.type === 'rxarray') {
      const half = spanLength(o) / 2;
      const cy = clamp(ly, -half, half);
      return Math.hypot(lx, ly - cy) <= tol + 2;
    }
    if (o.type === 'headlight') return Math.hypot(lx, ly) <= tol + 4 || insideLocal(o, lx, ly, tol);
    if (o.type === 'laser') return lx >= -LASER_BODY - tol && lx <= tol + 3 && Math.abs(ly) <= laserHalfHeight(o) + tol;
    return insideLocal(o, lx, ly, tol);
  }

  /** Half-height of a laser's drawn housing. */
  function laserHalfHeight(o) {
    return Math.max(6, o.width / 2 + 3);
  }

  /** Field schema for the inspector. Size limits scale with the tank. */
  function schema(o) {
    const f = [];
    const D = Math.max(tank.W, tank.H);
    const big = Math.round(1.5 * D);
    if (o.kind === 'source') {
      f.push({ key: 'freq', label: 'Frequency', unit: 'Hz', min: 3, max: 40, step: 0.5 });
      f.push({ key: 'amp', label: 'Amplitude', min: 0, max: 3, step: 0.05 });
      f.push({ key: 'phase', label: 'Phase', unit: '°', min: -180, max: 180, step: 5 });
      f.push({ key: 'wave', label: 'Waveform', options: [['sine', 'Continuous sine'], ['pulse', 'Repeating pulse']] });
      f.push({ key: 'repeat', label: 'Pulse every', unit: 's', min: 0.1, max: 3, step: 0.05, showIf: (o) => o.wave === 'pulse' });
    }
    if (o.type === 'linesrc') {
      f.push({ key: 'emit', label: 'Emits', options: [['forward', 'One side (plane wave)'], ['both', 'Both sides']] });
      f.push({ key: 'span', label: 'Span', options: [['custom', 'Custom length'], ['full', 'Whole tank']] });
      f.push({ key: 'length', label: 'Length', unit: 'mm', min: 4, max: big, step: 1, showIf: (o) => o.span !== 'full' });
    }
    if (o.type === 'rxarray') {
      f.push({ key: 'length', label: 'Length', unit: 'mm', min: 4, max: big, step: 1 });
      f.push({ key: 'elements', label: 'Elements', min: 2, max: 64, step: 1 });
      f.push({ key: 'display', label: 'Waveforms', options: [['stacked', 'Stacked traces'], ['image', 'Image (element × time)']] });
    }
    if (o.type === 'array') {
      f.push({ key: 'length', label: 'Length', unit: 'mm', min: 2, max: big, step: 1 });
      f.push({ key: 'elements', label: 'Elements', min: 1, max: 150, step: 1 });
      f.push({ key: 'steer', label: 'Steering', unit: '°', min: -70, max: 70, step: 1 });
    }
    if (o.type === 'laser') {
      f.push({ key: 'width', label: 'Beam width', unit: 'mm', min: 6, max: Math.round(0.8 * D), step: 1 });
      f.push({ key: 'focus', label: 'Beam', options: [['collimated', 'Collimated'], ['focused', 'Focused']] });
      f.push({ key: 'focusDist', label: 'Focus at', unit: 'mm', min: 10, max: big, step: 1, showIf: (o) => o.focus === 'focused' });
    }
    if (o.type === 'headlight') {
      f.push({ key: 'focal', label: 'Focal length', unit: 'mm', min: 3, max: 60, step: 1 });
      f.push({ key: 'aperture', label: 'Aperture', unit: 'mm', min: 10, max: Math.round(0.8 * D), step: 1 });
    }
    if (o.kind === 'obstacle') {
      f.push({ key: 'material', label: 'Material', options: Object.entries(MATERIALS).map(([k, v]) => [k, v.label]) });
      f.push({ key: 'n', label: 'Refr. index', min: K.N_MIN, max: K.N_MAX, step: 0.05, showIf: (o) => o.material === 'refractive' });
    }
    switch (o.type) {
      case 'line':
        f.push({ key: 'length', label: 'Length', unit: 'mm', min: 4, max: big, step: 1 });
        f.push({ key: 'thickness', label: 'Thickness', unit: 'mm', min: 2, max: 30, step: 1 });
        break;
      case 'parabola':
        f.push({ key: 'focal', label: 'Focal length', unit: 'mm', min: 3, max: Math.round(D / 2), step: 1 });
        f.push({ key: 'aperture', label: 'Aperture', unit: 'mm', min: 6, max: big, step: 1 });
        f.push({ key: 'thickness', label: 'Thickness', unit: 'mm', min: 2, max: 20, step: 1 });
        break;
      case 'box':
        f.push({ key: 'w', label: 'Width', unit: 'mm', min: 4, max: big, step: 1 });
        f.push({ key: 'h', label: 'Height', unit: 'mm', min: 4, max: big, step: 1 });
        break;
      case 'circle':
        f.push({ key: 'r', label: 'Radius', unit: 'mm', min: 3, max: Math.round(D / 2), step: 1 });
        break;
      case 'lens':
        f.push({ key: 'aperture', label: 'Aperture', unit: 'mm', min: 10, max: big, step: 1 });
        f.push({ key: 'thickness', label: 'Thickness', unit: 'mm', min: 2, max: Math.round(D / 2), step: 1 });
        break;
      default:
        break;
    }
    if (o.type !== 'point' && o.type !== 'receiver' && o.type !== 'circle') {
      f.push({ key: 'angleDeg', label: 'Rotation', unit: '°', min: -180, max: 180, step: 1 });
    }
    return f;
  }

  RT.MATERIALS = MATERIALS;
  RT.TYPES = TYPES;
  RT.signal = signal;
  RT.tonesOf = tonesOf;
  RT.MAX_TONES = MAX_TONES;
  RT.objects = {
    create, clone, resetCounters, toLocal, toWorld, lensGeom, parabolaDepth,
    insideLocal, boundRadius, rasterize, buildElements, handles, hit, schema,
    setTank, spanLength, recolor, elementPositions, laserHalfHeight, LASER_BODY,
    exportCounters, importCounters, restore,
  };
})();
