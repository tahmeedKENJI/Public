// Properties panel for the selected object and the object list.
(function () {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const KIND_ICON = { source: '◉', receiver: '⊕', obstacle: '▭' };

  function getVal(o, key) {
    return key === 'angleDeg' ? Math.round(RT.deg(o.angle) * 10) / 10 : o[key];
  }

  /** Round to the field's step resolution for display (keeps typed precision sane). */
  function fmt(v, step) {
    if (typeof v !== 'number') return v;
    const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
    return String(+v.toFixed(dec));
  }

  /** Open-water wavelength of each tone, e.g. "λ ≈ 25.0 / 15.0 mm in open water". */
  function lambdaText(o) {
    const l = RT.tonesOf(o).filter((t) => t.freq > 0).map((t) => (RT.const.C_CELLS / t.freq).toFixed(1));
    return `λ ≈ ${l.join(' / ')} mm in open water`;
  }

  class Inspector {
    constructor(propsEl, listEl, app) {
      this.propsEl = propsEl;
      this.listEl = listEl;
      this.app = app;
      this.current = null;
      this.fields = [];
    }

    /** Rebuild the form for the selected object. */
    build() {
      const o = this.app.selected;
      this.current = o;
      const el = this.propsEl;
      if (!o) {
        el.innerHTML = '<p class="muted">Select an object in the tank, or pick a tool on the left and click in the tank to add one.</p>';
        this.fields = [];
        return;
      }
      const typeLabel = RT.TYPES[o.type].label;
      let html = `<div class="prop-head"><span class="swatch" style="background:${o.color || RT.theme.swatch[o.material]}"></span>
        <input class="name" data-key="name" value="${esc(o.name)}" spellcheck="false">
        <span class="muted small">${esc(typeLabel)}</span></div>`;
      this.fields = RT.objects.schema(o);
      for (const f of this.fields) {
        const v = getVal(o, f.key);
        const hidden = f.showIf && !f.showIf(o) ? ' hidden' : '';
        if (f.options) {
          html += `<label class="row${hidden}" data-row="${f.key}"><span>${f.label}</span><select data-key="${f.key}">` +
            f.options.map(([val, lab]) => `<option value="${val}"${val === v ? ' selected' : ''}>${esc(lab)}</option>`).join('') +
            '</select></label>';
        } else {
          html += `<div class="row num${hidden}" data-row="${f.key}"><span>${f.label}</span>
            <input type="range" data-key="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}" aria-label="${f.label}">
            <input type="number" data-num="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${fmt(v, f.step)}" aria-label="${f.label} value">
            <span class="unit">${f.unit || ''}</span></div>`;
        }
      }
      if (o.kind === 'source') html += this.tonesHtml(o);
      html += `<div class="pos muted small" data-pos></div>`;
      if (o.kind === 'source' || o.kind === 'obstacle' || o.kind === 'receiver') {
        html += '<div class="btn-row"><button data-act="dup">Duplicate</button><button data-act="del" class="danger">Delete</button></div>';
      }
      if (o.kind === 'source') {
        html += `<p class="muted small" data-lambda>${lambdaText(o)}</p>`;
      }
      el.innerHTML = html;

      el.querySelectorAll('[data-key]').forEach((input) => {
        const key = input.dataset.key;
        const evt = input.tagName === 'SELECT' ? 'change' : 'input';
        input.addEventListener(evt, () => {
          let v = input.value;
          if (input.type === 'range') v = parseFloat(v);
          if (key === 'angleDeg') o.angle = this.app.snapAngle(RT.rad(v)); // the slider follows rotation snap
          else o[key] = v;
          this.app.objectChanged(o);
          this.refresh();
          if (key === 'name' || key === 'material') this.buildList();
          if (input.tagName === 'SELECT') this.build(); // option changes can show/hide rows
        });
      });
      // Number boxes: apply valid values as you type, clamp on Enter / blur.
      el.querySelectorAll('[data-num]').forEach((box) => {
        const f = this.fields.find((x) => x.key === box.dataset.num);
        const apply = (v) => {
          if (f.key === 'angleDeg') o.angle = RT.rad(v);
          else o[f.key] = v;
          this.app.objectChanged(o);
          this.refresh();
        };
        box.addEventListener('input', () => {
          const v = parseFloat(box.value);
          if (Number.isFinite(v) && v >= f.min && v <= f.max) apply(v);
        });
        box.addEventListener('change', () => {
          let v = parseFloat(box.value);
          if (!Number.isFinite(v)) v = getVal(o, f.key);
          v = RT.clamp(v, f.min, f.max);
          if (f.step >= 1) v = Math.round(v);
          apply(v);
          box.value = fmt(v, f.step);
        });
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); });
      });
      this.bindTones(o);
      el.querySelector('[data-act="dup"]')?.addEventListener('click', () => this.app.duplicate(o));
      el.querySelector('[data-act="del"]')?.addEventListener('click', () => this.app.remove(o));
      this.refresh();
    }

    /** Extra tones (FDM) editor: one row per tone, frequency / amplitude / phase. */
    tonesHtml(o) {
      const tones = o.tones || [];
      const num = (i, k, v, min, max, step, label) =>
        `<input type="number" data-tone="${i}" data-tk="${k}" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="Tone ${i + 2} ${label}">`;
      const rows = tones.map((tn, i) => `<div class="tone-row">
          <span class="tone-n">${i + 2}</span>
          ${num(i, 'freq', tn.freq, 3, 40, 0.5, 'frequency')}<span class="unit">Hz</span>
          ${num(i, 'amp', tn.amp, 0, 3, 0.05, 'amplitude')}
          ${num(i, 'phase', tn.phase, -180, 180, 5, 'phase')}<span class="unit">°</span>
          <button class="x" data-deltone="${i}" title="Remove tone ${i + 2}" aria-label="Remove tone ${i + 2}">×</button>
        </div>`).join('');
      const full = tones.length >= RT.MAX_TONES;
      return `<div class="tones">
          <div class="tones-head"><span>Tones (FDM)</span>
            <button data-act="addtone"${full ? ' disabled' : ''}>Add tone</button></div>
          ${tones.length ? `<div class="tone-row tone-cols muted small"><span class="tone-n">#</span><span>Freq.</span><span></span><span>Amp.</span><span>Phase</span><span></span><span></span></div>` : ''}
          ${rows}
          <p class="muted small tone-note">${tones.length
            ? `Tone 1 is the main frequency above; the source sends the sum of all ${tones.length + 1}.`
            : 'Add tones to send several frequencies at once; tone 1 is the main frequency above.'}</p>
        </div>`;
    }

    bindTones(o) {
      const el = this.propsEl;
      const add = el.querySelector('[data-act="addtone"]');
      if (!add) return;
      add.addEventListener('click', () => {
        o.tones = o.tones || [];
        if (o.tones.length >= RT.MAX_TONES) return;
        // Next free frequency above the highest so far, wrapping inside 3..40 Hz.
        const used = RT.tonesOf(o).map((t) => t.freq);
        let f = Math.max(...used) + 5;
        if (f > 40) f = Math.max(3, Math.min(...used) - 3);
        o.tones.push({ freq: f, amp: o.amp || 1, phase: 0 });
        this.app.objectChanged(o);
        this.build();
      });
      el.querySelectorAll('[data-deltone]').forEach((b) => b.addEventListener('click', () => {
        o.tones.splice(+b.dataset.deltone, 1);
        this.app.objectChanged(o);
        this.build();
      }));
      el.querySelectorAll('[data-tone]').forEach((box) => {
        box.addEventListener('input', () => this.refresh());
        const tn = () => o.tones[+box.dataset.tone];
        const k = box.dataset.tk;
        const lo = +box.min, hi = +box.max;
        box.addEventListener('input', () => {
          const v = parseFloat(box.value);
          if (Number.isFinite(v) && v >= lo && v <= hi) { tn()[k] = v; this.app.objectChanged(o); }
        });
        box.addEventListener('change', () => {
          let v = parseFloat(box.value);
          if (!Number.isFinite(v)) v = tn()[k];
          v = RT.clamp(v, lo, hi);
          tn()[k] = v;
          box.value = v;
          this.app.objectChanged(o);
        });
        box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); });
      });
    }

    /** Push current object values into the existing form (e.g. while dragging). */
    refresh() {
      const o = this.current;
      if (!o) return;
      const el = this.propsEl;
      for (const f of this.fields) {
        const v = getVal(o, f.key);
        const input = el.querySelector(`[data-key="${f.key}"]`);
        if (input && document.activeElement !== input) input.value = v;
        const box = el.querySelector(`[data-num="${f.key}"]`);
        if (box && document.activeElement !== box) box.value = fmt(v, f.step);
        const row = el.querySelector(`[data-row="${f.key}"]`);
        if (row && f.showIf) row.classList.toggle('hidden', !f.showIf(o));
      }
      const pos = el.querySelector('[data-pos]');
      if (pos) pos.textContent = `x ${o.x.toFixed(0)} mm, y ${o.y.toFixed(0)} mm`;
      const lam = el.querySelector('[data-lambda]');
      if (lam) lam.textContent = lambdaText(o);
    }

    buildList() {
      const app = this.app;
      const items = app.objects.map((o) => {
        const color = o.color || RT.theme.swatch[o.material];
        const sub = o.kind === 'obstacle' ? RT.MATERIALS[o.material].label.split(' ')[0] : RT.TYPES[o.type].label;
        return `<li data-id="${o.id}" class="${o === app.selected ? 'sel' : ''}">
          <span class="ico" style="color:${color}">${KIND_ICON[o.kind]}</span>
          <span class="nm">${esc(o.name)}</span><span class="muted small">${esc(sub)}</span>
          <button class="x" title="Delete" data-del="${o.id}">×</button></li>`;
      });
      this.listEl.innerHTML = items.join('') || '<li class="muted small">Tank is empty.</li>';
      this.listEl.querySelectorAll('li[data-id]').forEach((li) => {
        li.addEventListener('click', (e) => {
          const o = app.objects.find((x) => x.id === +li.dataset.id);
          if (e.target.dataset.del) app.remove(o);
          else app.select(o);
        });
      });
    }
  }

  RT.Inspector = Inspector;
})();
