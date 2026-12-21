// Finite-difference solver for the damped 2D wave equation
//
//     u_tt + gamma * u_t = c(x, y)^2 * laplacian(u)
//
// discretised with the standard leapfrog scheme on a unit grid:
//
//     u_next (1 + d) = 2 u - (1 - d) u_prev + C2 * lap(u),   d = gamma dt / 2
//
// Per-cell media:
//   wall   - reflective obstacle: u is pinned to 0 (hard reflection)
//   c2     - local (c dt/dx)^2; refractive obstacles lower it by 1/n^2
//   damp   - d above; the absorbing tank edge and opaque obstacles raise it
//   mat    - material id for rendering (0 water, 1 reflective, 2 opaque, 3 refractive)
(function () {
  const K = RT.const;

  class Simulation {
    constructor(W, H) {
      this.edges = 'absorb';
      this.steps = 0;
      this.mediumVersion = 0;
      this.alloc(W, H);
      this.buf = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)];
    }

    /** (Re)allocate every per-cell array except the field for a W x H tank. */
    alloc(W, H) {
      this.W = W;
      this.H = H;
      const N = W * H;
      this.c2 = new Float32Array(N);
      this.damp = new Float32Array(N);
      this.wall = new Uint8Array(N);
      this.mat = new Uint8Array(N);
      this.sponge = new Float32Array(N);
      this.opaque = new Float32Array(N);
      this.scratch = new Float32Array(N);
      // Precomputed update coefficients: a = 1 - d, b = 1 / (1 + d).
      this.ca = new Float32Array(N);
      this.cb = new Float32Array(N);
      this.elements = []; // driven cells, see model/objects.js buildElements()
      this.buildSponge();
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
      const old = this.buf;
      this.alloc(W, H);
      const w = Math.min(W, oldW), h = Math.min(H, oldH);
      this.buf = old.map((b) => {
        const nb = new Float32Array(W * H);
        for (let y = 0; y < h; y++) nb.set(b.subarray(y * oldW, y * oldW + w), y * W);
        return nb;
      });
    }

    /** Current surface displacement (newest buffer). */
    get u() {
      return this.buf[1];
    }

    get time() {
      return this.steps * K.DT;
    }

    buildSponge() {
      const { W, H, sponge } = this;
      const S = K.SPONGE;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const d = Math.min(x, y, W - 1 - x, H - 1 - y);
          const s = d < S ? (S - d) / S : 0;
          sponge[y * W + x] = K.SPONGE_MAX * s * s;
        }
      }
    }

    /** Back to open water everywhere (obstacles are re-rasterised after this). */
    resetMedium() {
      this.c2.fill(K.C2);
      this.wall.fill(0);
      this.mat.fill(0);
      this.opaque.fill(0);
      if (this.edges === 'absorb') this.damp.set(this.sponge);
      else this.damp.fill(0);
    }

    edgeDamp(i) {
      return this.edges === 'absorb' ? this.sponge[i] : 0;
    }

    /**
     * Turn the raw opaque mask into a soft damping ramp (a blurred mask
     * reflects far less than a hard step) and precompute the coefficients.
     */
    finalizeMedium() {
      const { W, H, opaque, scratch, damp, ca, cb, wall } = this;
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
        for (let i = 0; i < opaque.length; i++) {
          if (opaque[i] > damp[i]) damp[i] = opaque[i];
        }
      }
      for (let i = 0; i < damp.length; i++) {
        const d = wall[i] ? 0 : damp[i];
        ca[i] = 1 - d;
        cb[i] = 1 / (1 + d);
      }
      this.mediumVersion++;
    }

    clearField() {
      for (const b of this.buf) b.fill(0);
      this.steps = 0;
    }

    step() {
      const { W, H, c2, ca, cb, wall } = this;
      const up = this.buf[0];
      const u = this.buf[1];
      const un = this.buf[2];

      for (let y = 1; y < H - 1; y++) {
        let i = y * W + 1;
        for (let x = 1; x < W - 1; x++, i++) {
          if (wall[i]) { un[i] = 0; continue; }
          const ui = u[i];
          const lap = u[i - 1] + u[i + 1] + u[i - W] + u[i + W] - 4 * ui;
          un[i] = (2 * ui - ca[i] * up[i] + c2[i] * lap) * cb[i];
        }
      }

      // Drive the sources (soft, additive forcing so they do not scatter waves).
      const t = (this.steps + 1) * K.DT;
      const els = this.elements;
      for (let e = 0; e < els.length; e++) {
        const el = els[e];
        const v = RT.signal(el.src, t - el.delay, el.tone ?? -1) * el.gain;
        if (v === 0) continue;
        const cells = el.cells;
        const w = el.w;
        for (let k = 0; k < cells.length; k++) {
          const i = cells[k];
          if (!wall[i]) un[i] += v * w[k];
        }
      }

      this.buf[0] = u;
      this.buf[1] = un;
      this.buf[2] = up;
      this.steps++;
    }

    /** Bilinear sample of the surface at a fractional grid position. */
    sample(x, y) {
      const { W, H } = this;
      const u = this.buf[1];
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
