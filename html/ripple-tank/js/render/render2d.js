// Top-down orthographic view: the water surface as an image (user-chosen
// peak and trough colours, cyan / black by default) with obstacles, sources, receivers and edit handles drawn
// as vectors on top.
(function () {
  const K = RT.const;
  const O = RT.objects;

  // All colours come from the active theme (js/ui/themes.js).
  const TC = () => RT.theme.canvas;

  // Colour map indexed by the gained displacement v in [-LUT_RANGE, LUT_RANGE].
  // v is soft-compressed with tanh so faint diffracted waves stay visible
  // next to a strong source; flat water is halfway between the two colours.
  const LUT_RANGE = 4;
  const LUT_SIZE = 1024;

  RT.hexToRgb = (hex) => {
    const v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  };

  /** Three-stop map: trough -> flat (still water) -> peak. */
  function buildLut(peakHex, troughHex, flatHex) {
    const p = RT.hexToRgb(peakHex), q = RT.hexToRgb(troughHex), f = RT.hexToRgb(flatHex);
    const lut = new Uint32Array(LUT_SIZE);
    for (let k = 0; k < LUT_SIZE; k++) {
      const v = ((k + 0.5) / LUT_SIZE) * 2 * LUT_RANGE - LUT_RANGE;
      const t = 0.5 + 0.5 * Math.tanh(v);
      const [a, b, u] = t < 0.5 ? [q, f, t * 2] : [f, p, t * 2 - 1];
      const c = [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * u));
      lut[k] = (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]; // ABGR (little-endian RGBA)
    }
    return lut;
  }

  class Render2D {
    constructor(canvas, app) {
      this.canvas = canvas;
      this.app = app;
      this.ctx = canvas.getContext('2d');
      this.off = document.createElement('canvas');
      this.offCtx = this.off.getContext('2d');
      this.setColors(RT.theme.wave.peak, RT.theme.wave.trough, RT.theme.wave.flat);
      this.scale = 1;
      this.ox = 0;
      this.oy = 0;
      // View zoom/pan on top of the fit-to-view transform.
      this.fit = 1;
      this.zoom = 1;
      this.panX = 0; // CSS px offset of the tank from its centred position
      this.panY = 0;
      this.hover = null;
    }

    setColors(peak, trough, flat) {
      this.lut = buildLut(peak, trough, flat);
    }

    /** Match the offscreen field image to the current grid size. */
    allocGrid() {
      const { W, H } = this.app.sim;
      if (this.img && this.off.width === W && this.off.height === H) return;
      this.off.width = W;
      this.off.height = H;
      this.img = this.offCtx.createImageData(W, H);
      this.pix = new Uint32Array(this.img.data.buffer);
    }

    get W() { return this.app.sim.W; }
    get H() { return this.app.sim.H; }

    resize() {
      const r = this.canvas.parentElement.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this.cssW = Math.max(10, r.width);
      this.cssH = Math.max(10, r.height);
      this.canvas.width = Math.round(this.cssW * dpr);
      this.canvas.height = Math.round(this.cssH * dpr);
      this.canvas.style.width = this.cssW + 'px';
      this.canvas.style.height = this.cssH + 'px';
      this.dpr = dpr;
      const pad = 18; // room for the tank resize grips
      this.fit = Math.min((this.cssW - 2 * pad) / this.W, (this.cssH - 2 * pad) / this.H);
      this.updateTransform();
    }

    static get MAX_ZOOM() { return 24; }

    updateTransform() {
      if (this.zoom <= 1.0001) { this.zoom = 1; this.panX = this.panY = 0; }
      this.scale = this.fit * this.zoom;
      const w = this.W * this.scale, h = this.H * this.scale;
      // Keep at least a strip of the tank on screen.
      const m = 60;
      const cx = (this.cssW - w) / 2, cy = (this.cssH - h) / 2;
      this.panX = RT.clamp(this.panX, m - w - cx, this.cssW - m - cx);
      this.panY = RT.clamp(this.panY, m - h - cy, this.cssH - m - cy);
      this.ox = cx + this.panX;
      this.oy = cy + this.panY;
      if (this.onViewChange) this.onViewChange(this.zoom);
    }

    /** Zoom by `factor`, keeping the tank point under (px, py) fixed on screen. */
    zoomAt(px, py, factor) {
      const [gx, gy] = this.toGrid(px, py);
      this.zoom = RT.clamp(this.zoom * factor, 1, Render2D.MAX_ZOOM);
      const s = this.fit * this.zoom;
      // Solve ox' + gx * s = px for the pan that keeps (gx, gy) under the cursor.
      this.panX = px - gx * s - (this.cssW - this.W * s) / 2;
      this.panY = py - gy * s - (this.cssH - this.H * s) / 2;
      this.updateTransform();
    }

    panBy(dx, dy) {
      this.panX += dx;
      this.panY += dy;
      this.updateTransform();
    }

    resetView() {
      this.zoom = 1;
      this.updateTransform();
    }

    /** CSS pixel -> grid coordinates. */
    toGrid(px, py) {
      return [(px - this.ox) / this.scale, (py - this.oy) / this.scale];
    }

    toScreen(gx, gy) {
      return [this.ox + gx * this.scale, this.oy + gy * this.scale];
    }

    drawField() {
      this.allocGrid();
      const { sim, gain } = this.app;
      const u = sim.u, mat = sim.mat, pix = this.pix, lut = this.lut;
      const N = u.length;
      const kScale = (gain * LUT_SIZE) / (2 * LUT_RANGE);
      const kOff = LUT_SIZE / 2;
      const kMax = LUT_SIZE - 1;
      for (let i = 0; i < N; i++) {
        if (mat[i] === 1) { pix[i] = 0xff2a2620; continue; }
        let k = (u[i] * kScale + kOff) | 0;
        k = k < 0 ? 0 : k > kMax ? kMax : k;
        pix[i] = lut[k];
      }
      this.offCtx.putImageData(this.img, 0, 0);
    }

    draw() {
      const { ctx, scale: s } = this;
      const app = this.app;
      const W = this.W, H = this.H;
      this.drawField();

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const T = TC();
      ctx.fillStyle = T.bg;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.off, this.ox, this.oy, W * s, H * s);
      this.drawGrid();

      // Tank rim and the absorbing margin.
      ctx.strokeStyle = T.rim;
      ctx.lineWidth = 1;
      ctx.strokeRect(this.ox - 0.5, this.oy - 0.5, W * s + 1, H * s + 1);
      if (app.sim.edges === 'absorb') {
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = T.sponge;
        const m = K.SPONGE * 0.5 * s;
        ctx.strokeRect(this.ox + m, this.oy + m, W * s - 2 * m, H * s - 2 * m);
        ctx.setLineDash([]);
      }

      const order = { obstacle: 0, source: 1, receiver: 2 };
      const objs = [...app.objects].sort((a, b) => order[a.kind] - order[b.kind]);
      ctx.save();
      ctx.beginPath();
      ctx.rect(this.ox, this.oy, W * s, H * s); // objects may hang over the rim
      ctx.clip();
      for (const o of objs) this.drawObject(o, o === app.selected, o === this.hover);
      ctx.restore();
      if (app.selected) this.drawHandles(app.selected);
      this.drawScaleBar();
      if (app.tool === 'select') this.drawTankGrips();
      if (app.tankDrag) this.drawTankPreview(app.tankDrag);
    }

    /**
     * Gridlines every grid.step mm from the tank's top-left corner, with a
     * stronger line every fifth. Lines closer than 5 px are left out.
     */
    drawGrid() {
      const g = this.app.grid;
      if (!(g.opacity > 0)) return;
      const { ctx, scale: s } = this;
      const W = this.W, H = this.H;
      const step = g.step;
      if (step * 5 * s < 5) return;
      const minor = step * s >= 5;
      // Visible part of the tank only (matters when zoomed in).
      const gx0 = Math.max(0, -this.ox / s), gx1 = Math.min(W, (this.cssW - this.ox) / s);
      const gy0 = Math.max(0, -this.oy / s), gy1 = Math.min(H, (this.cssH - this.oy) / s);
      const kx0 = Math.ceil(gx0 / step), kx1 = Math.floor(gx1 / step);
      const ky0 = Math.ceil(gy0 / step), ky1 = Math.floor(gy1 / step);
      const xa = this.ox + gx0 * s, xb = this.ox + gx1 * s, ya = this.oy + gy0 * s, yb = this.oy + gy1 * s;
      ctx.save();
      ctx.strokeStyle = TC().ink;
      ctx.lineWidth = 1;
      for (const major of [false, true]) {
        if (!major && !minor) continue;
        ctx.globalAlpha = major ? g.opacity : g.opacity * 0.5;
        ctx.beginPath();
        for (let k = kx0; k <= kx1; k++) {
          if ((k % 5 === 0) !== major) continue;
          const x = Math.round(this.ox + k * step * s) + 0.5;
          ctx.moveTo(x, ya); ctx.lineTo(x, yb);
        }
        for (let k = ky0; k <= ky1; k++) {
          if ((k % 5 === 0) !== major) continue;
          const y = Math.round(this.oy + k * step * s) + 0.5;
          ctx.moveTo(xa, y); ctx.lineTo(xb, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    /** Screen positions of the tank resize grips (right edge, bottom edge, corner). */
    tankGrips() {
      const s = this.scale, x1 = this.ox + this.W * s, y1 = this.oy + this.H * s;
      return [
        { id: 'e', sx: x1 + 7, sy: this.oy + (this.H * s) / 2, cursor: 'ew-resize' },
        { id: 's', sx: this.ox + (this.W * s) / 2, sy: y1 + 7, cursor: 'ns-resize' },
        { id: 'se', sx: x1 + 7, sy: y1 + 7, cursor: 'nwse-resize' },
      ];
    }

    drawTankGrips() {
      const ctx = this.ctx;
      ctx.fillStyle = TC().grip;
      for (const g of this.tankGrips()) {
        ctx.beginPath();
        if (g.id === 'e') ctx.roundRect(g.sx - 2.5, g.sy - 14, 5, 28, 2.5);
        else if (g.id === 's') ctx.roundRect(g.sx - 14, g.sy - 2.5, 28, 5, 2.5);
        else ctx.roundRect(g.sx - 4, g.sy - 4, 8, 8, 2);
        ctx.fill();
      }
    }

    drawTankPreview(d) {
      const ctx = this.ctx, s = this.scale;
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = TC().accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(this.ox, this.oy, d.W * s, d.H * s);
      ctx.restore();
      this.label(`${d.W} × ${d.H} mm`, this.ox + d.W * s - 92, this.oy + d.H * s - 8, TC().accent);
    }

    withLocal(o, fn) {
      const { ctx, scale: s } = this;
      ctx.save();
      ctx.translate(this.ox + o.x * s, this.oy + o.y * s);
      ctx.rotate(o.angle);
      ctx.scale(s, s);
      fn(ctx, 1 / s); // second arg: one CSS pixel in local units
      ctx.restore();
    }

    shapePath(ctx, o) {
      ctx.beginPath();
      switch (o.type) {
        case 'line':
          ctx.rect(-o.length / 2, -o.thickness / 2, o.length, o.thickness);
          break;
        case 'box':
          ctx.rect(-o.w / 2, -o.h / 2, o.w, o.h);
          break;
        case 'circle':
          ctx.arc(0, 0, o.r, 0, Math.PI * 2);
          break;
        case 'lens': {
          const { R, d, a } = O.lensGeom(o);
          const al = Math.asin(Math.min(1, a / R));
          ctx.arc(d, 0, R, Math.PI - al, Math.PI + al);
          ctx.arc(-d, 0, R, -al, al);
          ctx.closePath();
          break;
        }
        default:
          break;
      }
    }

    parabolaPath(ctx, f, aperture, xShift) {
      ctx.beginPath();
      const n = 48;
      for (let k = 0; k <= n; k++) {
        const ly = -aperture / 2 + (aperture * k) / n;
        const lx = (ly * ly) / (4 * f) + xShift;
        if (k === 0) ctx.moveTo(lx, ly);
        else ctx.lineTo(lx, ly);
      }
    }

    drawObject(o, selected, hovered) {
      const T = TC();
      const glow = selected ? T.select : hovered ? T.hover : null;
      if (o.kind === 'obstacle') {
        const st = T.materials[o.material];
        this.withLocal(o, (ctx, px) => {
          if (o.type === 'parabola') {
            this.parabolaPath(ctx, o.focal, o.aperture, 0);
            ctx.lineWidth = o.thickness;
            ctx.strokeStyle = st.shell;
            ctx.stroke();
            if (glow) { ctx.lineWidth = o.thickness + 3 * px; ctx.strokeStyle = glow; ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1; }
            // focus marker
            ctx.fillStyle = T.focus;
            ctx.beginPath(); ctx.arc(o.focal, 0, 2.5 * px, 0, Math.PI * 2); ctx.fill();
          } else {
            this.shapePath(ctx, o);
            ctx.fillStyle = st.fill;
            ctx.fill();
            if (o.material === 'opaque') this.hatch(ctx, o, px);
            ctx.lineWidth = (glow ? 2 : 1) * px;
            ctx.strokeStyle = glow || st.stroke;
            ctx.stroke();
          }
        });
        if (o.material === 'refractive' && (selected || hovered)) {
          const [sx, sy] = this.toScreen(o.x, o.y);
          this.label('n = ' + o.n.toFixed(2), sx + 6, sy - 6, T.nLabel);
        }
        return;
      }

      if (o.type === 'rxarray') {
        // Receiver array: a thin bar with a ring at every element; element 1 is marked.
        const ctx = this.ctx;
        const pts = O.elementPositions(o).map(([x, y]) => this.toScreen(x, y));
        const [a, b] = [pts[0], pts[pts.length - 1]];
        const r = Math.max(2, Math.min(4.5, (Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1, pts.length - 1)) * 0.4));
        ctx.lineCap = 'round';
        for (const [w, col] of [[5, T.markerHalo], [2, o.color]]) {
          ctx.lineWidth = w;
          ctx.strokeStyle = col;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        ctx.lineCap = 'butt';
        pts.forEach(([x, y], k) => {
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = k === 0 ? o.color : T.markerHalo;
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = o.color;
          ctx.stroke();
        });
        if (glow) {
          ctx.strokeStyle = glow; ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
          ctx.setLineDash([]);
        }
        this.label(o.name, a[0] + 8, a[1] - 8, o.color);
        return;
      }

      if (o.kind === 'receiver') {
        const [sx, sy] = this.toScreen(o.x, o.y);
        const ctx = this.ctx;
        const cross = () => {
          ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2);
          ctx.moveTo(sx - 11, sy); ctx.lineTo(sx - 3, sy);
          ctx.moveTo(sx + 3, sy); ctx.lineTo(sx + 11, sy);
          ctx.moveTo(sx, sy - 11); ctx.lineTo(sx, sy - 3);
          ctx.moveTo(sx, sy + 3); ctx.lineTo(sx, sy + 11);
        };
        cross();
        ctx.lineWidth = (selected ? 2.5 : 1.75) + 2.5; // halo keeps it legible on any water colour
        ctx.strokeStyle = T.markerHalo;
        ctx.stroke();
        cross();
        ctx.lineWidth = selected ? 2.5 : 1.75;
        ctx.strokeStyle = o.color;
        ctx.stroke();
        if (glow) { ctx.strokeStyle = glow; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(sx, sy, 10, 0, Math.PI * 2); ctx.stroke(); }
        this.label(o.name, sx + 12, sy - 9, o.color);
        return;
      }

      // Sources
      if (o.type === 'headlight') {
        this.withLocal(o, (ctx, px) => {
          this.parabolaPath(ctx, o.focal, o.aperture, -o.focal);
          ctx.lineWidth = o.thickness;
          ctx.strokeStyle = T.materials.reflective.shell;
          ctx.stroke();
          if (glow) { ctx.lineWidth = o.thickness + 3 * px; ctx.strokeStyle = glow; ctx.globalAlpha = 0.35; ctx.stroke(); ctx.globalAlpha = 1; }
          this.arrow(ctx, px, Math.max(O.parabolaDepth(o.focal, o.aperture) - o.focal, 6) + 4, o.color);
        });
      } else if (o.type === 'linesrc') {
        const L = O.spanLength(o);
        this.withLocal(o, (ctx, px) => {
          ctx.fillStyle = o.color;
          ctx.globalAlpha = 0.85;
          ctx.fillRect(-1.5, -L / 2, 3, L);
          ctx.globalAlpha = 1;
          if (glow) {
            ctx.strokeStyle = glow; ctx.lineWidth = 1 * px;
            ctx.strokeRect(-5, -L / 2 - 2, 10, L + 4);
          }
          // Arrows along the line show the emission direction(s).
          const n = Math.max(1, Math.min(5, Math.floor(Math.min(L, this.H * 1.2) / 60)));
          for (let k = 0; k < n; k++) {
            const ly = n === 1 ? 0 : (-0.4 + (0.8 * k) / (n - 1)) * Math.min(L, this.H);
            ctx.save();
            ctx.translate(0, ly);
            this.arrow(ctx, px, 5, o.color);
            if (o.emit === 'both') { ctx.rotate(Math.PI); this.arrow(ctx, px, 5, o.color); }
            ctx.restore();
          }
        });
      } else if (o.type === 'laser') {
        // Housing behind the emitting face; the bright bar is the 1/e² beam width.
        const hh = O.laserHalfHeight(o), B = O.LASER_BODY;
        this.withLocal(o, (ctx, px) => {
          ctx.fillStyle = T.markerHalo;
          ctx.globalAlpha = 0.85;
          ctx.fillRect(-B, -hh, B, 2 * hh);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = o.color;
          ctx.lineWidth = 1.5 * px;
          ctx.strokeRect(-B, -hh, B, 2 * hh);
          ctx.fillStyle = o.color;
          ctx.fillRect(-1.5, -o.width / 2, 3, o.width);
          if (o.focus === 'focused') {
            // Geometric rays to the focus.
            const F = o.focusDist;
            ctx.setLineDash([4 * px, 4 * px]);
            ctx.globalAlpha = 0.7;
            ctx.beginPath();
            ctx.moveTo(0, -o.width / 2); ctx.lineTo(F, 0); ctx.lineTo(0, o.width / 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.moveTo(F - 4 * px, -4 * px); ctx.lineTo(F + 4 * px, 4 * px);
            ctx.moveTo(F - 4 * px, 4 * px); ctx.lineTo(F + 4 * px, -4 * px);
            ctx.stroke();
          }
          this.arrow(ctx, px, 5, o.color);
          if (glow) {
            ctx.strokeStyle = glow; ctx.lineWidth = 1 * px;
            ctx.strokeRect(-B - 3, -hh - 3, B + 6, 2 * hh + 6);
          }
        });
        const [lx, ly] = this.toScreen(...O.toWorld(o, -B, -hh));
        this.label(o.name, lx + 2, ly - 6, o.color);
        return;
      } else if (o.type === 'array') {
        this.withLocal(o, (ctx, px) => {
          ctx.strokeStyle = o.color;
          ctx.globalAlpha = 0.5;
          ctx.lineWidth = 2 * px;
          ctx.beginPath(); ctx.moveTo(0, -o.length / 2); ctx.lineTo(0, o.length / 2); ctx.stroke();
          ctx.globalAlpha = 1;
          const N = Math.max(1, Math.round(o.elements));
          const sp = N > 1 ? o.length / (N - 1) : 0;
          ctx.fillStyle = o.color;
          const r = Math.max(1, Math.min(2.5, sp / 2.5)) ;
          for (let k = 0; k < N; k++) {
            ctx.beginPath(); ctx.arc(0, N === 1 ? 0 : -o.length / 2 + sp * k, Math.max(r, 1.6 * px), 0, Math.PI * 2); ctx.fill();
          }
          if (glow) {
            ctx.strokeStyle = glow; ctx.lineWidth = 1 * px;
            ctx.strokeRect(-4, -o.length / 2 - 4, 8, o.length + 8);
          }
          // Beam direction (with steering)
          ctx.save();
          ctx.rotate(RT.rad(o.steer));
          this.arrow(ctx, px, 8, o.color);
          ctx.restore();
        });
      }
      const [sx, sy] = this.toScreen(o.x, o.y);
      if (o.type !== 'array' && o.type !== 'linesrc') {
        const ctx = this.ctx;
        const pulse = 0.5 + 0.5 * Math.sin(this.app.sim.time * 2 * Math.PI * Math.min(o.freq, 4));
        ctx.fillStyle = o.color;
        ctx.strokeStyle = T.markerHalo;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, sy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = o.color;
        ctx.globalAlpha = 0.4 + 0.4 * pulse;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, 8.5, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        if (glow) { ctx.strokeStyle = glow; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(sx, sy, 11, 0, Math.PI * 2); ctx.stroke(); }
      }
      this.label(o.name, sx + 10, sy - 10, o.color);
    }

    arrow(ctx, px, x0, color) {
      const len = 16 * px;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + len, 0); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x0 + len + 5 * px, 0);
      ctx.lineTo(x0 + len - 2 * px, -4 * px);
      ctx.lineTo(x0 + len - 2 * px, 4 * px);
      ctx.closePath();
      ctx.fill();
    }

    hatch(ctx, o, px) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = TC().hatch;
      ctx.lineWidth = 1 * px;
      const r = O.boundRadius(o) + 4;
      ctx.beginPath();
      for (let k = -r; k <= r; k += 7 * px) { ctx.moveTo(k - r, -r); ctx.lineTo(k + r, r); }
      ctx.stroke();
      ctx.restore();
      this.shapePath(ctx, o); // the path is not part of save/restore: put the outline back
    }

    label(text, x, y, color) {
      const ctx = this.ctx;
      ctx.font = TC().font;
      ctx.lineWidth = TC().haloWidth || 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = TC().halo;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    }

    /** Screen positions of the selected object's handles. */
    handlePositions(o) {
      return O.handles(o).map((h) => {
        const [wx, wy] = O.toWorld(o, h.lx, h.ly);
        const [sx, sy] = this.toScreen(wx, wy);
        return { ...h, sx, sy };
      });
    }

    drawHandles(o) {
      const ctx = this.ctx;
      const T = TC();
      const [cx, cy] = this.toScreen(o.x, o.y);
      // Pivot: the point that moves, snaps to the grid and is rotated about.
      if (o.type !== 'point' && o.type !== 'receiver') {
        ctx.lineWidth = 3;
        ctx.strokeStyle = T.markerHalo;
        const cross = () => {
          ctx.beginPath();
          ctx.moveTo(cx - 7, cy); ctx.lineTo(cx + 7, cy);
          ctx.moveTo(cx, cy - 7); ctx.lineTo(cx, cy + 7);
          ctx.stroke();
          ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.stroke();
        };
        cross();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = T.accent;
        cross();
      }
      for (const h of this.handlePositions(o)) {
        if (h.rotate) {
          ctx.strokeStyle = T.accentLine;
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(h.sx, h.sy); ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = T.accent;
          ctx.beginPath(); ctx.arc(h.sx, h.sy, 5.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = T.accentInk; ctx.lineWidth = 1.5; ctx.stroke();
        } else {
          ctx.fillStyle = T.handleFill;
          ctx.strokeStyle = T.handleStroke;
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.rect(h.sx - 5, h.sy - 5, 10, 10); ctx.fill(); ctx.stroke();
        }
      }
    }

    drawScaleBar() {
      const ctx = this.ctx;
      const s = this.scale;
      const mm = 50;
      const x = this.ox + 10, y = this.oy + this.H * s - 10;
      ctx.strokeStyle = TC().ink;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y); ctx.lineTo(x + mm * s, y); ctx.lineTo(x + mm * s, y - 4); ctx.stroke();
      this.label(mm + ' mm', x + 4, y - 6, TC().ink);
    }
  }

  RT.Render2D = Render2D;
})();
