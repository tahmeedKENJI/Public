// Tank objects: sources, receivers and obstacles.
//
// Every object is a plain record { id, type, kind, x, y, angle, ...params }
// positioned in grid coordinates (1 unit = 1 cell = 1 mm, y pointing down).
// Shapes are described in the object's local frame (rotated by `angle`) and
// are rasterised into the simulation's media arrays by rasterize().
(function () {
  const K = RT.const;
  const clamp = RT.clamp;

  const RECEIVER_COLORS = ['#ffd166', '#ff6b9d', '#a78bfa', '#7cfc8a', '#ff9f43', '#f368e0', '#54a0ff', '#c8d6e5'];
  const SOURCE_COLORS = ['#ff8c42', '#ff5e5b', '#ffb347', '#e9c46a', '#f4a261'];

  const MATERIALS = {
    reflective: { id: 1, label: 'Reflective' },
    opaque: { id: 2, label: 'Opaque (absorbing)' },
    refractive: { id: 3, label: 'Refractive' },
  };

  const SOURCE_DEFAULTS = { freq: 15, amp: 1, phase: 0, wave: 'sine', repeat: 1 };

  const TYPES = {
    point: { kind: 'source', label: 'Point source', defaults: () => ({ ...SOURCE_DEFAULTS }) },
    array: {
      kind: 'source', label: 'Linear array',
      defaults: () => ({ ...SOURCE_DEFAULTS, length: 100, elements: 51, steer: 0 }),
    },
    headlight: {
      kind: 'source', label: 'Parabolic reflector',
      defaults: () => ({ ...SOURCE_DEFAULTS, focal: 10, aperture: 70, thickness: 3 }),
    },
    receiver: { kind: 'receiver', label: 'Receiver', defaults: () => ({}) },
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
  const counterKey = (o) => (o.kind === 'obstacle' ? o.type : o.kind);
  const nextCount = (o) => (counters[counterKey(o)] = (counters[counterKey(o)] || 0) + 1);

  function resetCounters() {
    for (const k of Object.keys(counters)) delete counters[k];
  }

  function assignName(o) {
    const k = nextCount(o);
    if (o.kind === 'source') {
      o.name = 'S' + k;
      o.color = SOURCE_COLORS[(k - 1) % SOURCE_COLORS.length];
    } else if (o.kind === 'receiver') {
      o.name = 'R' + k;
      o.color = RECEIVER_COLORS[(k - 1) % RECEIVER_COLORS.length];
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
  function signal(src, t) {
    const ts = t - src.start;
    if (ts < 0 || src.amp === 0) return 0;
    const f = src.freq;
    const w = 2 * Math.PI * f;
    if (src.wave === 'pulse') {
      const period = Math.max(src.repeat, 0.05);
      const tp = ts % period;
      const tc = 1.5 / f;
      const sg = 0.55 / f;
      const z = (tp - tc) / sg;
      const g = Math.exp(-z * z);
      return src.amp * g * Math.sin(w * (tp - tc));
    }
    const r = Math.min(1, (ts * f) / 2); // ramp in over two periods
    const env = r * r * (3 - 2 * r);
    return src.amp * env * Math.sin(w * t + RT.rad(src.phase));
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
      default: return 4;
    }
  }

  // ---------------------------------------------------------- rasterisation

  /** Rebuild the simulation media from the obstacles (and headlight reflectors). */
  function rasterize(sim, objects) {
    sim.resetMedium();
    const { W, H, wall, mat, c2, damp, opaque } = sim;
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
          damp[i] = sim.edgeDamp(i);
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
        apply: (o, _lx, _ly, wx, wy) => { o.angle = Math.atan2(wy - o.y, wx - o.x) - offset; },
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
    if (o.type === 'array') {
      const cy = clamp(ly, -o.length / 2, o.length / 2);
      return Math.hypot(lx, ly - cy) <= tol + 2;
    }
    if (o.type === 'headlight') return Math.hypot(lx, ly) <= tol + 4 || insideLocal(o, lx, ly, tol);
    return insideLocal(o, lx, ly, tol);
  }

  /** Field schema for the inspector. */
  function schema(o) {
    const f = [];
    if (o.kind === 'source') {
      f.push({ key: 'freq', label: 'Frequency', unit: 'Hz', min: 3, max: 40, step: 0.5 });
      f.push({ key: 'amp', label: 'Amplitude', min: 0, max: 3, step: 0.05 });
      f.push({ key: 'phase', label: 'Phase', unit: '°', min: -180, max: 180, step: 5 });
      f.push({ key: 'wave', label: 'Waveform', options: [['sine', 'Continuous sine'], ['pulse', 'Repeating pulse']] });
      f.push({ key: 'repeat', label: 'Pulse every', unit: 's', min: 0.1, max: 3, step: 0.05, showIf: (o) => o.wave === 'pulse' });
    }
    if (o.type === 'array') {
      f.push({ key: 'length', label: 'Length', unit: 'mm', min: 2, max: 400, step: 1 });
      f.push({ key: 'elements', label: 'Elements', min: 1, max: 150, step: 1 });
      f.push({ key: 'steer', label: 'Steering', unit: '°', min: -70, max: 70, step: 1 });
    }
    if (o.type === 'headlight') {
      f.push({ key: 'focal', label: 'Focal length', unit: 'mm', min: 3, max: 60, step: 1 });
      f.push({ key: 'aperture', label: 'Aperture', unit: 'mm', min: 10, max: 240, step: 1 });
    }
    if (o.kind === 'obstacle') {
      f.push({ key: 'material', label: 'Material', options: Object.entries(MATERIALS).map(([k, v]) => [k, v.label]) });
      f.push({ key: 'n', label: 'Refr. index', min: K.N_MIN, max: K.N_MAX, step: 0.05, showIf: (o) => o.material === 'refractive' });
    }
    switch (o.type) {
      case 'line':
        f.push({ key: 'length', label: 'Length', unit: 'mm', min: 4, max: 500, step: 1 });
        f.push({ key: 'thickness', label: 'Thickness', unit: 'mm', min: 2, max: 30, step: 1 });
        break;
      case 'parabola':
        f.push({ key: 'focal', label: 'Focal length', unit: 'mm', min: 3, max: 200, step: 1 });
        f.push({ key: 'aperture', label: 'Aperture', unit: 'mm', min: 6, max: 400, step: 1 });
        f.push({ key: 'thickness', label: 'Thickness', unit: 'mm', min: 2, max: 20, step: 1 });
        break;
      case 'box':
        f.push({ key: 'w', label: 'Width', unit: 'mm', min: 4, max: 400, step: 1 });
        f.push({ key: 'h', label: 'Height', unit: 'mm', min: 4, max: 250, step: 1 });
        break;
      case 'circle':
        f.push({ key: 'r', label: 'Radius', unit: 'mm', min: 3, max: 150, step: 1 });
        break;
      case 'lens':
        f.push({ key: 'aperture', label: 'Aperture', unit: 'mm', min: 10, max: 250, step: 1 });
        f.push({ key: 'thickness', label: 'Thickness', unit: 'mm', min: 2, max: 120, step: 1 });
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
  RT.objects = {
    create, clone, resetCounters, toLocal, toWorld, lensGeom, parabolaDepth,
    insideLocal, boundRadius, rasterize, buildElements, handles, hit, schema,
  };
})();
