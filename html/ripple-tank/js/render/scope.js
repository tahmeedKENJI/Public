// Waveform panel: one lane per source (its drive signal) and per receiver
// (surface displacement at its position), scrolling with sim time.
(function () {
  const K = RT.const;

  /** Ring buffers of per-step samples, one per traced object. */
  class Recorder {
    constructor() {
      this.buffers = new Map(); // id -> Float32Array
      this.head = 0;            // next write position
      this.count = 0;           // valid samples (<= HISTORY)
    }

    clear() {
      for (const b of this.buffers.values()) b.fill(0);
      this.head = 0;
      this.count = 0;
    }

    sync(objects) {
      const live = new Set();
      for (const o of objects) {
        if (o.kind === 'obstacle') continue;
        live.add(o.id);
        if (!this.buffers.has(o.id)) this.buffers.set(o.id, new Float32Array(K.HISTORY));
      }
      for (const id of [...this.buffers.keys()]) if (!live.has(id)) this.buffers.delete(id);
    }

    record(sim, objects) {
      const t = sim.time;
      for (const o of objects) {
        if (o.kind === 'obstacle') continue;
        const b = this.buffers.get(o.id);
        if (!b) continue;
        b[this.head] = o.kind === 'source' ? RT.signal(o, t) : sim.sample(o.x, o.y);
      }
      this.head = (this.head + 1) % K.HISTORY;
      if (this.count < K.HISTORY) this.count++;
    }

    /** Copy the newest n samples (oldest first) of a trace into out. */
    latest(id, n, out) {
      const b = this.buffers.get(id);
      out.fill(0);
      if (!b) return out;
      const m = Math.min(n, this.count);
      for (let k = 0; k < m; k++) {
        const idx = (this.head - m + k + K.HISTORY) % K.HISTORY;
        out[n - m + k] = b[idx];
      }
      return out;
    }
  }

  class Scope {
    constructor(canvas, app) {
      this.canvas = canvas;
      this.app = app;
      this.ctx = canvas.getContext('2d');
      this.scales = new Map(); // id -> smoothed autoscale
      this.tmp = new Float32Array(K.HISTORY);
      this.laneMin = 46;
    }

    resize() {
      const wrap = this.canvas.parentElement;
      const dpr = window.devicePixelRatio || 1;
      const traces = this.app.objects.filter((o) => o.kind !== 'obstacle').length;
      this.cssW = Math.max(10, wrap.clientWidth);
      this.cssH = Math.max(wrap.clientHeight, traces * this.laneMin + 20);
      this.canvas.width = Math.round(this.cssW * dpr);
      this.canvas.height = Math.round(this.cssH * dpr);
      this.canvas.style.width = this.cssW + 'px';
      this.canvas.style.height = this.cssH + 'px';
      this.dpr = dpr;
      this.traceCount = traces;
    }

    draw() {
      const app = this.app;
      const traces = [
        ...app.objects.filter((o) => o.kind === 'source'),
        ...app.objects.filter((o) => o.kind === 'receiver'),
      ];
      if (traces.length !== this.traceCount) this.resize();
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = '#0d1218';
      ctx.fillRect(0, 0, this.cssW, this.cssH);

      const gutter = 92;
      const W = this.cssW - gutter - 8;
      const axisH = 18;
      if (!traces.length) {
        ctx.fillStyle = '#6b7785';
        ctx.font = '12px system-ui, sans-serif';
        ctx.fillText('Add a source or a receiver to see its waveform here.', 14, 26);
        return;
      }
      const laneH = Math.max(this.laneMin, (this.cssH - axisH) / traces.length);
      const n = Math.max(16, Math.min(K.HISTORY, Math.round(app.scopeSpan / K.DT)));
      const span = n * K.DT;

      // Time grid: a line every 0.1 s (of sim time), aligned to absolute time.
      const tNow = app.sim.time;
      const tick = span > 1.2 ? 0.25 : span > 0.5 ? 0.1 : 0.05;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.fillStyle = '#5d6975';
      ctx.font = '10px ui-monospace, monospace';
      ctx.lineWidth = 1;
      const firstTick = Math.ceil((tNow - span) / tick) * tick;
      for (let tt = firstTick; tt <= tNow + 1e-9; tt += tick) {
        const x = gutter + ((tt - (tNow - span)) / span) * W;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, laneH * traces.length); ctx.stroke();
        ctx.fillText(tt.toFixed(2) + 's', x - 14, laneH * traces.length + 12);
      }

      traces.forEach((o, k) => {
        const y0 = k * laneH;
        const mid = y0 + laneH / 2;
        const isSel = o === app.selected;
        if (isSel) { ctx.fillStyle = 'rgba(0,255,255,0.06)'; ctx.fillRect(0, y0, this.cssW, laneH); }
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.beginPath(); ctx.moveTo(0, y0 + laneH - 0.5); ctx.lineTo(this.cssW, y0 + laneH - 0.5); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(gutter, mid); ctx.lineTo(gutter + W, mid); ctx.stroke();
        ctx.setLineDash([]);

        const data = app.recorder.latest(o.id, n, this.tmp);
        let peak = 0;
        for (let i = 0; i < n; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; }
        // Smoothed autoscale so lanes do not jitter.
        const target = Math.max(peak, o.kind === 'source' ? 0.05 : 0.01);
        const prev = this.scales.get(o.id) || target;
        const scale = target > prev ? target : prev + (target - prev) * 0.05;
        this.scales.set(o.id, scale);

        const amp = (laneH / 2 - 5) / scale;
        ctx.strokeStyle = o.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const stepPx = W / (n - 1);
        // Decimate to about one point per pixel (min/max per column keeps peaks).
        const per = Math.max(1, Math.floor(n / W));
        for (let i = 0, first = true; i < n; i += per) {
          let lo = data[i], hi = data[i];
          for (let j = 1; j < per && i + j < n; j++) { const v = data[i + j]; if (v < lo) lo = v; if (v > hi) hi = v; }
          const x = gutter + i * stepPx;
          if (first) { ctx.moveTo(x, mid - hi * amp); first = false; } else ctx.lineTo(x, mid - hi * amp);
          if (per > 1) ctx.lineTo(x, mid - lo * amp);
        }
        ctx.stroke();

        // Label gutter
        ctx.fillStyle = o.color;
        ctx.font = '600 12px ui-monospace, monospace';
        ctx.fillText(o.name, 10, y0 + 16);
        ctx.fillStyle = '#8b97a5';
        ctx.font = '10px ui-monospace, monospace';
        const kindLabel = o.kind === 'source' ? ({ array: 'array', headlight: 'reflector', linesrc: 'line', point: 'point' }[o.type]) + ' drive' : 'receiver';
        ctx.fillText(kindLabel, 10, y0 + 29);
        ctx.fillText('pk ' + peak.toFixed(3), 10, y0 + 41);
      });
    }
  }

  RT.Recorder = Recorder;
  RT.Scope = Scope;
})();
