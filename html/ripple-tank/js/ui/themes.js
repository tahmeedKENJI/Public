// Visual themes. The CSS side of a theme lives in css/style.css under
// body[data-theme=...]; everything drawn on canvases (tank, handles, scope,
// 3D) reads its colours from RT.theme, defined here.
(function () {
  RT.themes = {
    midnight: {
      label: 'Midnight',
      wave: { peak: '#00ffff', flat: '#008080', trough: '#000000' }, // flat = the old linear midpoint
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
      label: 'White & Red',
      // Still water is paper-white; crests red, troughs ink, like a lit ripple tank.
      wave: { peak: '#c42b1c', flat: '#fbfaf8', trough: '#3b3633' },
      palette: {
        // All dark enough to read as text on white (>= 4.5:1).
        source: ['#1b1917', '#c42b1c', '#7a1d12', '#4a4540', '#9c4316'],
        receiver: ['#1f4e8c', '#7a5200', '#2d6a4f', '#6b3fa0', '#0f6670', '#7a4b2a', '#4a4540', '#a3215a'],
      },
      canvas: {
        bg: '#e7e4df',
        rim: '#1b1917',
        sponge: 'rgba(27,25,23,0.28)',
        grip: 'rgba(27,25,23,0.6)',
        accent: '#c42b1c',
        accentLine: 'rgba(196,43,28,0.7)',
        accentInk: '#ffffff',
        select: '#1b1917',
        hover: 'rgba(27,25,23,0.6)',
        handleFill: '#ffffff',
        handleStroke: '#1b1917',
        halo: '#ffffff',
        haloWidth: 4,
        markerHalo: '#ffffff',
        ink: '#1b1917',
        focus: 'rgba(27,25,23,0.5)',
        hatch: 'rgba(255,255,255,0.2)',
        nLabel: '#1b1917',
        font: '600 12.5px "Schibsted Grotesk", "Helvetica Neue", Arial, sans-serif',
        materials: {
          reflective: { fill: '#d6d1cb', stroke: '#1b1917', shell: '#2e2a27' },
          opaque: { fill: '#2e2a27', stroke: '#1b1917', shell: '#2e2a27' },
          refractive: { fill: 'rgba(255,255,255,0.45)', stroke: '#1b1917', shell: 'rgba(255,255,255,0.85)' },
        },
      },
      scope: {
        bg: '#ffffff', empty: '#57514b', grid: 'rgba(27,25,23,0.08)', tick: '#57514b',
        sel: '#fbe9e6', lane: 'rgba(27,25,23,0.12)', zero: 'rgba(27,25,23,0.3)',
        sub: '#57514b', nameFont: '700 13px "Schibsted Grotesk", "Helvetica Neue", Arial, sans-serif', subFont: '12px "Schibsted Grotesk", "Helvetica Neue", Arial, sans-serif', line: 1.6,
      },
      gl: { clear: [0.906, 0.894, 0.875], wall: [0.84, 0.82, 0.8], opaque: [0.18, 0.165, 0.153], refr: [1, 1, 1], refrMix: 0.4, spec: 0.22 },
      swatch: { reflective: '#756d65', opaque: '#2e2a27', refractive: '#a6534a' },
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
