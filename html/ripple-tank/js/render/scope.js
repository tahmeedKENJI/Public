// Waveform panel: one lane per source (its drive signal), per receiver
// (surface height at its position) and per receiver array (every element,
// as stacked traces or as an element x time image), scrolling with sim time.
(function () {
  const K = RT.const;

  /** Number of recorded channels for an object. */
  const channels = (o) => (o.type === 'rxarray' ? RT.objects.elementPositions(o).length : 1);

  /** Ring buffers of per-step samples: one Float32Array per channel per object. */
  class Recorder {
    constructor() {
      this.buffers = new Map(); // id -> Float32Array[]
      this.head = 0;            // next write position (shared by all buffers)
      this.count = 0;           // valid samples (<= HISTORY)
    }

    clear() {
      for (const list of this.buffers.values()) for (const b of list) b.fill(0);
      this.head = 0;
      this.count = 0;
    }

    /** Match buffers to the objects (new objects, removed ones, changed element counts). */
    sync(objects) {
      const live = new Set();
      for (const o of objects) {
        if (o.kind === 'obstacle') continue;
        live.add(o.id);
        const ch = channels(o);
        const cur = this.buffers.get(o.id);
        if (!cur || cur.length !== ch) {
          this.buffers.set(o.id, Array.from({ length: ch }, () => new Float32Array(K.HISTORY)));
        }
      }
      for (const id of [...this.buffers.keys()]) if (!live.has(id)) this.buffers.delete(id);
    }

    record(sim, objects) {
      const t = sim.time;
      const h = this.head;
      for (const o of objects) {
        if (o.kind === 'obstacle') continue;
        const list = this.buffers.get(o.id);
        if (!list) continue;
        if (o.kind === 'source') list[0][h] = RT.signal(o, t);
        else if (o.type === 'rxarray') {
          const pts = RT.objects.elementPositions(o);
          for (let k = 0; k < list.length && k < pts.length; k++) list[k][h] = sim.sample(pts[k][0], pts[k][1]);
        } else list[0][h] = sim.sample(o.x, o.y);
      }
      this.head = (h + 1) % K.HISTORY;
      if (this.count < K.HISTORY) this.count++;
    }

    channelCount(id) {
      const list = this.buffers.get(id);
      return list ? list.length : 0;
    }

    /** Copy the newest n samples (oldest first) of one channel into out. */
    latest(id, n, out, ch = 0) {
      const list = this.buffers.get(id);
      out.fill(0);
      const b = list && list[ch];
      if (!b) return out;
      const m = Math.min(n, this.count);
      for (let k = 0; k < m; k++) {
        const idx = (this.head - m + k + K.HISTORY) % K.HISTORY;
        out[n - m + k] = b[idx];
      }
      return out;
    }
  }

  const GUTTER = 96;
  const AXIS_H = 18;
  const LANE_MIN = 46;
  const RIGHT = 30; // right margin: element numbers of receiver arrays

  /** Minimum lane height for a trace: arrays get room for their elements. */
  function laneMin(o) {
    if (o.type !== 'rxarray') return LANE_MIN;
    const N = channels(o);
    return o.display === 'image' ? Math.max(70, Math.min(160, N * 4)) : Math.max(90, Math.min(240, N * 12));
  }

  function peakOf(data, n) {
    let p = 0;
    for (let i = 0; i < n; i++) { const a = Math.abs(data[i]); if (a > p) p = a; }
    return p;
  }

  class Scope {
    constructor(canvas, app) {
      this.canvas = canvas;
      this.app = app;
      this.ctx = canvas.getContext('2d');
      this.scales = new Map(); // id -> smoothed autoscale
      this.sharedScale = 0;
      this.tmp = new Float32Array(K.HISTORY);
      this.img = document.createElement('canvas');
      this.imgCtx = this.img.getContext('2d');
      this.layoutKey = '';
    }

    traces() {
      const objs = this.app.objects;
      return [...objs.filter((o) => o.kind === 'source'), ...objs.filter((o) => o.kind === 'receiver')];
    }

    resize() {
      const wrap = this.canvas.parentElement;
      const dpr = window.devicePixelRatio || 1;
      const traces = this.traces();
      const need = traces.reduce((s, o) => s + laneMin(o), 0) + AXIS_H + 2;
      this.cssW = Math.max(10, wrap.clientWidth);
      this.cssH = Math.max(wrap.clientHeight, need);
      this.canvas.width = Math.round(this.cssW * dpr);
      this.canvas.height = Math.round(this.cssH * dpr);
      this.canvas.style.width = this.cssW + 'px';
      this.canvas.style.height = this.cssH + 'px';
      this.dpr = dpr;
      this.layoutKey = this.keyOf(traces);
    }

    keyOf(traces) {
      return traces.map((o) => o.id + ':' + laneMin(o)).join(',');
    }

    /** Lane heights: each lane's minimum, with spare height shared in proportion. */
    layout(traces) {
      const mins = traces.map(laneMin);
      const sum = mins.reduce((a, b) => a + b, 0);
      const spare = Math.max(0, this.cssH - AXIS_H - sum);
      return mins.map((m) => m + (spare * m) / sum);
    }

    /** Scale (the value drawn at the lane edge) for a trace given its peak. */
    scaleFor(o, peak) {
      const app = this.app;
      if (o.kind === 'receiver' && app.scopeRange === 'fixed') return app.scopeFixed;
      if (o.kind === 'receiver' && app.scopeRange === 'shared') return this.sharedScale;
      // Smoothed autoscale so lanes do not jitter: jump up, ease down.
      const target = Math.max(peak, o.kind === 'source' ? 0.05 : 0.01);
      const prev = this.scales.get(o.id) || target;
      const s = target > prev ? target : prev + (target - prev) * 0.05;
      this.scales.set(o.id, s);
      return s;
    }

    /** Polyline of n samples across [x0, x0 + W], centred on mid, amp px per unit. */
    trace(data, n, x0, W, mid, amp) {
      const ctx = this.ctx;
      ctx.beginPath();
      const stepPx = W / (n - 1);
      // Decimate to about one point per pixel (min/max per column keeps peaks).
      const per = Math.max(1, Math.floor(n / W));
      for (let i = 0, first = true; i < n; i += per) {
        let lo = data[i], hi = data[i];
        for (let j = 1; j < per && i + j < n; j++) { const v = data[i + j]; if (v < lo) lo = v; if (v > hi) hi = v; }
        const x = x0 + i * stepPx;
        if (first) { ctx.moveTo(x, mid - hi * amp); first = false; } else ctx.lineTo(x, mid - hi * amp);
        if (per > 1) ctx.lineTo(x, mid - lo * amp);
      }
      ctx.stroke();
    }

    /** Three-stop wave colour (trough -> flat -> peak) for v in [-1, 1]. */
    colorMap() {
      const c = this.app.colors;
      const key = c.peak + c.flat + c.trough;
      if (this.lutKey === key) return this.lut;
      const p = RT.hexToRgb(c.peak), f = RT.hexToRgb(c.flat), q = RT.hexToRgb(c.trough);
      const lut = new Uint32Array(256);
      for (let k = 0; k < 256; k++) {
        const t = k / 255;
        const [a, b, u] = t < 0.5 ? [q, f, t * 2] : [f, p, t * 2 - 1];
        const rgb = [0, 1, 2].map((j) => Math.round(a[j] + (b[j] - a[j]) * u));
        lut[k] = (255 << 24) | (rgb[2] << 16) | (rgb[1] << 8) | rgb[0];
      }
      this.lut = lut;
      this.lutKey = key;
      return lut;
    }

    draw() {
      const app = this.app;
      const traces = this.traces();
      if (this.keyOf(traces) !== this.layoutKey) this.resize();
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const T = RT.theme.scope;
      ctx.fillStyle = T.bg;
      ctx.fillRect(0, 0, this.cssW, this.cssH);

      const W = this.cssW - GUTTER - RIGHT;
      if (!traces.length) {
        ctx.fillStyle = T.empty;
        ctx.font = T.subFont.replace('10px', '12px');
        ctx.fillText('Add a source or a receiver to see its waveform here.', 14, 26);
        return;
      }
      const heights = this.layout(traces);
      const totalH = heights.reduce((a, b) => a + b, 0);
      const n = Math.max(16, Math.min(K.HISTORY, Math.round(app.scopeSpan / K.DT)));
      const span = n * K.DT;

      // Peaks first: the shared receiver scale needs all of them.
      const peaks = new Map();
      let rxPeak = 0;
      for (const o of traces) {
        let p = 0;
        const ch = app.recorder.channelCount(o.id);
        for (let c = 0; c < ch; c++) p = Math.max(p, peakOf(app.recorder.latest(o.id, n, this.tmp, c), n));
        peaks.set(o.id, p);
        if (o.kind === 'receiver') rxPeak = Math.max(rxPeak, p);
      }
      const target = Math.max(rxPeak, 0.01);
      this.sharedScale = !this.sharedScale || target > this.sharedScale ? target : this.sharedScale + (target - this.sharedScale) * 0.05;

      // Time grid aligned to absolute sim time.
      const tNow = app.sim.time;
      const tick = span > 1.2 ? 0.25 : span > 0.5 ? 0.1 : 0.05;
      ctx.strokeStyle = T.grid;
      ctx.fillStyle = T.tick;
      ctx.font = T.subFont;
      ctx.lineWidth = 1;
      const firstTick = Math.ceil((tNow - span) / tick) * tick;
      for (let tt = firstTick; tt <= tNow + 1e-9; tt += tick) {
        const x = GUTTER + ((tt - (tNow - span)) / span) * W;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, totalH); ctx.stroke();
        ctx.fillText(tt.toFixed(2) + 's', x - 14, totalH + 12);
      }

      let y0 = 0;
      traces.forEach((o, k) => {
        const laneH = heights[k];
        const peak = peaks.get(o.id);
        const scale = this.scaleFor(o, peak);
        if (o === app.selected) { ctx.fillStyle = T.sel; ctx.fillRect(0, y0, this.cssW, laneH); }
        ctx.strokeStyle = T.lane;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, y0 + laneH - 0.5); ctx.lineTo(this.cssW, y0 + laneH - 0.5); ctx.stroke();

        // Clip traces to their lane so a fixed range shows clipping instead of overlap.
        ctx.save();
        ctx.beginPath();
        ctx.rect(GUTTER, y0 + 1, W, laneH - 2);
        ctx.clip();
        if (o.type === 'rxarray') this.drawArray(o, n, y0, laneH, W, scale, T);
        else {
          const mid = y0 + laneH / 2;
          ctx.strokeStyle = T.zero;
          ctx.setLineDash([2, 3]);
          ctx.beginPath(); ctx.moveTo(GUTTER, mid); ctx.lineTo(GUTTER + W, mid); ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = o.color;
          ctx.lineWidth = T.line;
          ctx.lineJoin = 'round';
          this.trace(app.recorder.latest(o.id, n, this.tmp), n, GUTTER, W, mid, (laneH / 2 - 5) / scale);
        }
        ctx.restore();
        if (this.pendingLabels) {
          const { N, top, band, x } = this.pendingLabels;
          ctx.fillStyle = T.sub;
          ctx.font = T.subFont;
          // Every k-th number that fits, then always the last one, never crowding it.
          const every = Math.max(1, Math.ceil(13 / band));
          for (let c = 0; c < N - 1; c += every) {
            if ((N - 1 - c) * band < 13) break;
            ctx.fillText(String(c + 1), x, top + (c + 0.5) * band + 4);
          }
          ctx.fillText(String(N), x, top + (N - 0.5) * band + 4);
          this.pendingLabels = null;
        }

        // Gutter: name, kind, peak; scale at the top-left of the plot.
        ctx.fillStyle = o.color;
        ctx.font = T.nameFont;
        ctx.fillText(o.name, 10, y0 + 16);
        ctx.fillStyle = T.sub;
        ctx.font = T.subFont;
        const kindLabel = o.kind === 'source'
          ? { array: 'array', headlight: 'reflector', linesrc: 'line', point: 'point', laser: 'laser' }[o.type] + ' drive'
          : o.type === 'rxarray' ? `array, ${app.recorder.channelCount(o.id)} el.` : 'receiver';
        ctx.fillText(kindLabel, 10, y0 + 29);
        ctx.fillText('pk ' + peak.toFixed(3), 10, y0 + 42);
        const fixed = o.kind === 'receiver' && app.scopeRange !== 'auto';
        const rangeText = '±' + (scale < 0.1 ? scale.toFixed(3) : scale.toFixed(2)) + (fixed ? (app.scopeRange === 'fixed' ? ' fixed' : ' shared') : '');
        const tw = ctx.measureText(rangeText).width;
        ctx.fillStyle = T.bg;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(GUTTER + 1, y0 + 2, tw + 8, 14);
        ctx.globalAlpha = 1;
        ctx.fillStyle = T.sub;
        ctx.fillText(rangeText, GUTTER + 5, y0 + 13);
        y0 += laneH;
      });
    }

    /** One lane for a receiver array: stacked traces or an element x time image. */
    drawArray(o, n, y0, laneH, W, scale, T) {
      const ctx = this.ctx;
      const app = this.app;
      const N = app.recorder.channelCount(o.id);
      if (!N) return;
      const top = y0 + 16, plotH = laneH - 20; // leave the top strip for the scale label
      if (o.display === 'image') {
        const cols = Math.max(2, Math.min(n, Math.round(W)));
        if (this.img.width !== cols || this.img.height !== N) { this.img.width = cols; this.img.height = N; }
        const id = this.imgCtx.createImageData(cols, N);
        const px = new Uint32Array(id.data.buffer);
        const lut = this.colorMap();
        for (let c = 0; c < N; c++) {
          const data = app.recorder.latest(o.id, n, this.tmp, c);
          for (let x = 0; x < cols; x++) {
            const v = data[Math.floor((x * (n - 1)) / (cols - 1))] / scale;
            const k = Math.round((Math.max(-1, Math.min(1, v)) * 0.5 + 0.5) * 255);
            px[c * cols + x] = lut[k];
          }
        }
        this.imgCtx.putImageData(id, 0, 0);
        ctx.imageSmoothingEnabled = N < plotH / 2; // soften rows only when they are tall
        ctx.drawImage(this.img, GUTTER, top, W, plotH);
        ctx.imageSmoothingEnabled = true;
      } else {
        const band = plotH / N;
        const amp = (band * 0.8) / scale; // neighbouring traces may overlap a little, as in a wiggle plot
        ctx.lineWidth = Math.max(1, T.line - 0.25);
        ctx.lineJoin = 'round';
        for (let c = 0; c < N; c++) {
          const mid = top + (c + 0.5) * band;
          ctx.strokeStyle = T.zero;
          ctx.globalAlpha = 0.6;
          ctx.beginPath(); ctx.moveTo(GUTTER, mid); ctx.lineTo(GUTTER + W, mid); ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.strokeStyle = o.color;
          this.trace(app.recorder.latest(o.id, n, this.tmp, c), n, GUTTER, W, mid, amp);
        }
      }
      // Element numbers in the right margin, as many as fit.
      this.pendingLabels = { N, top, band: plotH / N, x: GUTTER + W + 5 };
    }
  }

  RT.Recorder = Recorder;
  RT.Scope = Scope;
})();
