// Visual themes. The CSS side of a theme lives in css/style.css under
// body[data-theme=...]; everything drawn on canvases (tank, handles, scope,
// 3D) reads its colours from RT.theme, defined here.
(function () {
  RT.themes = {
    midnight: {
      label: 'Midnight',
      wave: { peak: '#00ffff', trough: '#000000' },
      palette: {
        source: ['#ff8c42', '#ff5e5b', '#ffb347', '#e9c46a', '#f4a261'],
        receiver: ['#ffd166', '#ff6b9d', '#a78bfa', '#7cfc8a', '#ff9f43', '#f368e0', '#54a0ff', '#c8d6e5'],
      },
      canvas: {
        bg: '#0b0f14',
        rim: '#3b4652',
        sponge: 'rgba(255,255,255,0.12)',
        grip: 'rgba(160,180,200,0.55)',
        accent: '#00ffff',
        accentLine: 'rgba(0,255,255,0.6)',
        accentInk: '#003b3b',
        select: '#ffffff',
        hover: 'rgba(255,255,255,0.7)',
        handleFill: '#ffffff',
        handleStroke: '#0b0f14',
        halo: 'rgba(0,0,0,0.75)',
        markerHalo: 'rgba(0,0,0,0.55)',
        ink: 'rgba(255,255,255,0.85)',
        focus: 'rgba(255,255,255,0.35)',
        hatch: 'rgba(255,255,255,0.10)',
        nLabel: '#ddd6fe',
        font: '600 11px ui-monospace, SFMono-Regular, Menlo, monospace',
        materials: {
          reflective: { fill: '#cfd8e3', stroke: '#ffffff', shell: '#cfd8e3' },
          opaque: { fill: '#24242c', stroke: '#8a8a99', shell: '#24242c' },
          refractive: { fill: 'rgba(167, 139, 250, 0.22)', stroke: '#c4b5fd', shell: 'rgba(167,139,250,0.55)' },
        },
      },
      scope: {
        bg: '#0d1218', empty: '#6b7785', grid: 'rgba(255,255,255,0.06)', tick: '#5d6975',
        sel: 'rgba(0,255,255,0.06)', lane: 'rgba(255,255,255,0.08)', zero: 'rgba(255,255,255,0.18)',
        sub: '#8b97a5', nameFont: '600 12px ui-monospace, monospace', subFont: '10px ui-monospace, monospace',
        line: 1.5,
      },
      gl: { clear: [0.043, 0.059, 0.078], wall: [0.8, 0.84, 0.89], opaque: [0.15, 0.15, 0.19], refr: [0.65, 0.55, 0.98], refrMix: 0.35, spec: 0.35 },
      swatch: { reflective: '#cfd8e3', opaque: '#8a8a99', refractive: '#c4b5fd' },
    },

    ivory: {
      label: 'Ivory & Crimson',
      wave: { peak: '#9e0b25', trough: '#fffaf6' },
      palette: {
        source: ['#1f1416', '#7a0c1d', '#d0453a', '#4a3a3d', '#b8862b'],
        receiver: ['#b8862b', '#2f4a6d', '#d0453a', '#3d7a5c', '#6d5a5e', '#8c6d9e', '#c26a2e', '#5c0a14'],
      },
      canvas: {
        bg: '#f1ebe8',
        rim: '#1f1416',
        sponge: 'rgba(31,20,22,0.18)',
        grip: 'rgba(31,20,22,0.45)',
        accent: '#a50f2d',
        accentLine: 'rgba(165,15,45,0.55)',
        accentInk: '#ffffff',
        select: '#1f1416',
        hover: 'rgba(31,20,22,0.55)',
        handleFill: '#ffffff',
        handleStroke: '#1f1416',
        halo: 'rgba(255,252,250,0.92)',
        markerHalo: 'rgba(255,255,255,0.9)',
        ink: '#1f1416',
        focus: 'rgba(31,20,22,0.35)',
        hatch: 'rgba(255,255,255,0.16)',
        nLabel: '#5c0a14',
        font: '500 10.5px "Helvetica Neue", Helvetica, Arial, sans-serif',
        materials: {
          reflective: { fill: '#dcd5d2', stroke: '#1f1416', shell: '#3a2e31' },
          opaque: { fill: '#2b2326', stroke: '#2b2326', shell: '#2b2326' },
          refractive: { fill: 'rgba(255,255,255,0.38)', stroke: '#7a0c1d', shell: 'rgba(255,255,255,0.75)' },
        },
      },
      scope: {
        bg: '#fffdfc', empty: '#8c7c7f', grid: 'rgba(31,20,22,0.06)', tick: '#a2959a',
        sel: 'rgba(165,15,45,0.045)', lane: 'rgba(31,20,22,0.08)', zero: 'rgba(31,20,22,0.22)',
        sub: '#8c7c7f', nameFont: '600 11px "Helvetica Neue", Helvetica, Arial, sans-serif',
        subFont: '10px "Helvetica Neue", Helvetica, Arial, sans-serif', line: 1.25,
      },
      gl: { clear: [0.945, 0.922, 0.91], wall: [0.86, 0.835, 0.825], opaque: [0.17, 0.137, 0.149], refr: [1, 1, 1], refrMix: 0.4, spec: 0.22 },
      swatch: { reflective: '#b9afac', opaque: '#2b2326', refractive: '#e8c9cf' },
    },
  };

  RT.theme = RT.themes.midnight;
  RT.themeName = 'midnight';

  /** Switch the active theme (CSS + canvas colours). Returns the theme. */
  RT.applyTheme = (name) => {
    if (!RT.themes[name]) name = 'midnight';
    RT.theme = RT.themes[name];
    RT.themeName = name;
    document.body.dataset.theme = name;
    return RT.theme;
  };
})();
