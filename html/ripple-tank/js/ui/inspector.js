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
      let html = `<div class="prop-head"><span class="swatch" style="background:${o.color || '#cfd8e3'}"></span>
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
      html += `<div class="pos muted small" data-pos></div>`;
      if (o.kind === 'source' || o.kind === 'obstacle' || o.kind === 'receiver') {
        html += '<div class="btn-row"><button data-act="dup">Duplicate</button><button data-act="del" class="danger">Delete</button></div>';
      }
      if (o.kind === 'source') {
        const lam = RT.const.C_CELLS / o.freq;
        html += `<p class="muted small" data-lambda>λ ≈ ${lam.toFixed(1)} mm in open water</p>`;
      }
      el.innerHTML = html;

      el.querySelectorAll('[data-key]').forEach((input) => {
        const key = input.dataset.key;
        const evt = input.tagName === 'SELECT' ? 'change' : 'input';
        input.addEventListener(evt, () => {
          let v = input.value;
          if (input.type === 'range') v = parseFloat(v);
          if (key === 'angleDeg') o.angle = RT.rad(v);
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
      el.querySelector('[data-act="dup"]')?.addEventListener('click', () => this.app.duplicate(o));
      el.querySelector('[data-act="del"]')?.addEventListener('click', () => this.app.remove(o));
      this.refresh();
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
      if (lam) lam.textContent = `λ ≈ ${(RT.const.C_CELLS / o.freq).toFixed(1)} mm in open water`;
    }

    buildList() {
      const app = this.app;
      const items = app.objects.map((o) => {
        const color = o.color || (o.material === 'refractive' ? '#c4b5fd' : o.material === 'opaque' ? '#8a8a99' : '#cfd8e3');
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
