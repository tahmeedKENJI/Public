// Wave solver: the 2D wave equation in first-order (pressure / velocity)
// form on a staggered grid, with a perfectly matched layer (PML) at the
// tank edge.
//
//     p_t = -kappa * div(v) - sigma * p          kappa = c(x, y)^2
//     v_t = -grad(p)        - sigma * v
//
// p (the surface height drawn and probed) lives at cell centres; vx at the
// faces between x and x+1, vy at the faces between y and y+1. In open water
// eliminating v gives exactly the standard 5-point leapfrog scheme
//     p_next - 2p + p_prev = kappa * lap(p)
// so wave speed, refraction and source strength match the textbook scheme.
//
// Edges. The old absorbing edge was a damping "sponge". Any damping that
// ramps up over only a wavelength or two looks to the wave like a change of
// medium, so part of it reflects (measured: 6% at 30 Hz up to 48% at 6 Hz).
// A PML splits p into x and y parts and damps each only along its own axis;
// in the continuum that layer is reflectionless at every angle and
// frequency, and on the grid it leaves well under 1%.
//
// Opaque obstacles are a matched absorber: the same damping on p and v keeps
// the impedance equal to open water's, so waves enter without bouncing.
//
// Per-cell media:
//   wall   - reflective obstacle: p is pinned to 0 (hard reflection)
//   c2     - kappa = (c dt/dx)^2; refractive obstacles lower it by 1/n^2
//   opaque - damping rate of absorbing obstacles (blurred into a ramp)
//   mat    - material id for rendering (0 water, 1 reflective, 2 opaque, 3 refractive)
(function () {
  const K = RT.const;

  class Simulation {
    constructor(W, H) {
      this.edges = 'absorb';
      this.steps = 0;
      this.mediumVersion = 0;
      this.alloc(W, H);
    }

    /** (Re)allocate every array for a W x H tank (fields start at rest). */
    alloc(W, H) {
      this.W = W;
      this.H = H;
      const N = W * H;
      // Fields
      this.p = new Float32Array(N);
      this.vx = new Float32Array(N);  // face (x+1/2, y)
      this.vy = new Float32Array(N);  // face (x, y+1/2)
      this.px = new Float32Array(N);  // split parts of p inside the PML
      this.py = new Float32Array(N);
      // Media
      this.c2 = new Float32Array(N);
      this.wall = new Uint8Array(N);
      this.mat = new Uint8Array(N);
      this.opaque = new Float32Array(N);
      this.scratch = new Float32Array(N);
      // PML damping profiles along x (per column) and y (per row), at cell
      // centres and at faces.
      this.sx = new Float32Array(W);
      this.sxF = new Float32Array(W);
      this.sy = new Float32Array(H);
      this.syF = new Float32Array(H);
      this.inPml = new Uint8Array(N);
      // Precomputed update coefficients (semi-implicit damping):
      //   field_next = a * field - b * (difference)
      this.pa = new Float32Array(N); this.pb = new Float32Array(N);   // unsplit p
      this.pxa = new Float32Array(N); this.pxb = new Float32Array(N); // split p (PML)
      this.pya = new Float32Array(N); this.pyb = new Float32Array(N);
      this.vxa = new Float32Array(N); this.vxb = new Float32Array(N);
      this.vya = new Float32Array(N); this.vyb = new Float32Array(N);
      this.elements = []; // driven cells, see model/objects.js buildElements()
      this.resetMedium();
      this.finalizeMedium();
    }

    /**
     * Change the tank size, anchored at the top-left corner. The water in the
     * overlapping region is kept. Obstacles and emitters must be rebuilt.
     */
    resize(W, H) {
      if (W === this.W && H === this.H) return;
      const oldW = this.W, oldH = this.H;
      const old = { p: this.p, vx: this.vx, vy: this.vy };
      this.alloc(W, H);
      const w = Math.min(W, oldW), h = Math.min(H, oldH);
      for (const k of ['p', 'vx', 'vy']) {
        for (let y = 0; y < h; y++) this[k].set(old[k].subarray(y * oldW, y * oldW + w), y * W);
      }
      // Seed the split parts where the new PML overlaps old water.
      for (let i = 0; i < W * H; i++) if (this.inPml[i]) { this.px[i] = this.p[i] / 2; this.py[i] = this.p[i] / 2; }
    }

    /** Current surface displacement. */
    get u() {
      return this.p;
    }

    get time() {
      return this.steps * K.DT;
    }

    /**
     * PML damping profile: sigma rises as (depth / L)^m across the L-cell
     * layer, with its peak chosen for a target round-trip reflection R.
     */
    buildPml() {
      const { W, H, sx, sxF, sy, syF, inPml } = this;
      sx.fill(0); sxF.fill(0); sy.fill(0); syF.fill(0); inPml.fill(0);
      if (this.edges !== 'absorb') return;
      const L = K.SPONGE, m = K.PML_POWER;
      const c = Math.sqrt(K.C2); // cells per step
      const smax = (-(m + 1) * c * Math.log(K.PML_R)) / (2 * L);
      const prof = (pos, n) => {
        // depth into the layer of a point at position pos (cells) on an axis of n cells
        const d = Math.max(L - pos, pos - (n - 1 - L), 0);
        return d > 0 ? smax * Math.pow(Math.min(d, L) / L, m) : 0;
      };
      for (let x = 0; x < W; x++) { sx[x] = prof(x, W); sxF[x] = prof(x + 0.5, W); }
      for (let y = 0; y < H; y++) { sy[y] = prof(y, H); syF[y] = prof(y + 0.5, H); }
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (sx[x] > 0 || sy[y] > 0) inPml[y * W + x] = 1;
    }

    /** Back to open water everywhere (obstacles are re-rasterised after this). */
    resetMedium() {
      this.c2.fill(K.C2);
      this.wall.fill(0);
      this.mat.fill(0);
      this.opaque.fill(0);
    }

    /**
     * Blur the opaque mask into a soft ramp, rebuild the PML for the current
     * edge mode and precompute every update coefficient.
     */
    finalizeMedium() {
      const { W, H, opaque, scratch, wall, c2 } = this;
      let anyOpaque = false;
      for (let i = 0; i < opaque.length; i++) if (opaque[i] > 0) { anyOpaque = true; break; }
      if (anyOpaque) {
        for (let pass = 0; pass < 3; pass++) {
          // separable 3-tap box blur
          for (let y = 0; y < H; y++) {
            const r = y * W;
            for (let x = 1; x < W - 1; x++) scratch[r + x] = (opaque[r + x - 1] + opaque[r + x] + opaque[r + x + 1]) / 3;
          }
          for (let y = 1; y < H - 1; y++) {
            const r = y * W;
            for (let x = 0; x < W; x++) opaque[r + x] = (scratch[r + x - W] + scratch[r + x] + scratch[r + x + W]) / 3;
          }
        }
      }
      this.buildPml();
      const { sx, sxF, sy, syF, inPml } = this;
      const damped = (s) => [(1 - s / 2) / (1 + s / 2), 1 / (1 + s / 2)];
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const so = wall[i] ? 0 : opaque[i];
          const k = c2[i];
          // Unsplit p (open water, opaque, refractive)
          let [a, b] = damped(so);
          this.pa[i] = a; this.pb[i] = k * b;
          // Split p inside the PML
          if (inPml[i]) {
            [a, b] = damped(sx[x] + so); this.pxa[i] = a; this.pxb[i] = k * b;
            [a, b] = damped(sy[y] + so); this.pya[i] = a; this.pyb[i] = k * b;
          }
          // Velocities: PML along their own axis plus the opaque ramp averaged onto the face
          const sox = x < W - 1 ? (opaque[i] + opaque[i + 1]) / 2 : opaque[i];
          const soy = y < H - 1 ? (opaque[i] + opaque[i + W]) / 2 : opaque[i];
          [a, b] = damped(sxF[x] + sox); this.vxa[i] = a; this.vxb[i] = b;
          [a, b] = damped(syF[y] + soy); this.vya[i] = a; this.vyb[i] = b;
        }
      }
      this.mediumVersion++;
    }

    clearField() {
      for (const f of [this.p, this.vx, this.vy, this.px, this.py]) f.fill(0);
      for (const el of this.elements) el.acc = 0;
      this.steps = 0;
    }

    step() {
      const { W, H, p, vx, vy, px, py, wall, inPml } = this;
      const { pa, pb, pxa, pxb, pya, pyb, vxa, vxb, vya, vyb } = this;

      // Velocities from the pressure gradient.
      for (let y = 0; y < H; y++) {
        let i = y * W;
        for (let x = 0; x < W - 1; x++, i++) vx[i] = vxa[i] * vx[i] - vxb[i] * (p[i + 1] - p[i]);
      }
      for (let y = 0; y < H - 1; y++) {
        let i = y * W;
        for (let x = 0; x < W; x++, i++) vy[i] = vya[i] * vy[i] - vyb[i] * (p[i + W] - p[i]);
      }

      // Pressure from the velocity divergence. The outermost ring stays 0,
      // behind the PML (or as the hard wall in reflective-edge mode).
      for (let y = 1; y < H - 1; y++) {
        let i = y * W + 1;
        for (let x = 1; x < W - 1; x++, i++) {
          if (wall[i]) { p[i] = 0; continue; }
          const dvx = vx[i] - vx[i - 1];
          const dvy = vy[i] - vy[i - W];
          if (inPml[i]) {
            px[i] = pxa[i] * px[i] - pxb[i] * dvx;
            py[i] = pya[i] * py[i] - pyb[i] * dvy;
            p[i] = px[i] + py[i];
          } else {
            p[i] = pa[i] * p[i] - pb[i] * (dvx + dvy);
          }
        }
      }

      // Drive the sources: soft (additive) forcing, so they do not scatter
      // waves. In first-order form a forcing f on p_tt enters p as its running
      // sum, which keeps the calibration of the second-order scheme.
      const t = (this.steps + 1) * K.DT;
      const els = this.elements;
      for (let e = 0; e < els.length; e++) {
        const el = els[e];
        el.acc = (el.acc || 0) + RT.signal(el.src, t - el.delay, el.tone ?? -1) * el.gain;
        const v = el.acc;
        if (v === 0) continue;
        const cells = el.cells;
        const w = el.w;
        for (let k = 0; k < cells.length; k++) {
          const i = cells[k];
          if (wall[i]) continue;
          p[i] += v * w[k];
          if (inPml[i]) { px[i] += (v * w[k]) / 2; py[i] += (v * w[k]) / 2; }
        }
      }
      this.steps++;
    }

    /** Bilinear sample of the surface at a fractional grid position. */
    sample(x, y) {
      const { W, H } = this;
      const u = this.p;
      x = RT.clamp(x, 0, W - 1.001);
      y = RT.clamp(y, 0, H - 1.001);
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const fx = x - x0, fy = y - y0;
      const i = y0 * W + x0;
      return (
        u[i] * (1 - fx) * (1 - fy) +
        u[i + 1] * fx * (1 - fy) +
        u[i + W] * (1 - fx) * fy +
        u[i + W + 1] * fx * fy
      );
    }
  }

  RT.Simulation = Simulation;
})();
