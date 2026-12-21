// Ready-made tank layouts. Each returns a fresh list of objects.
(function () {
  const C = (...a) => RT.objects.create(...a);
  const MID = RT.const.H / 2;

  RT.presets = {
    'double-slit': {
      label: 'Double slit',
      build: () => {
        const slitY = [MID - 20, MID + 20];
        const gap = 10;
        const top = slitY[0] - gap / 2, mid0 = slitY[0] + gap / 2, mid1 = slitY[1] - gap / 2, bot = slitY[1] + gap / 2;
        const seg = (y0, y1) => C('line', 150, (y0 + y1) / 2, { length: y1 - y0, thickness: 4, angleDeg: 90 });
        return [
          C('array', 60, MID, { length: 200, freq: 20 }),
          seg(-20, top), seg(mid0, mid1), seg(bot, RT.const.H + 20),
          C('receiver', 320, MID),
          C('receiver', 320, MID + 22),
        ];
      },
    },
    'two-sources': {
      label: 'Two-source interference',
      build: () => [
        C('point', 110, MID - 20, { freq: 15 }),
        C('point', 110, MID + 20, { freq: 15 }),
        C('receiver', 300, MID),
        C('receiver', 300, MID + 30),
      ],
    },
    headlight: {
      label: 'Parabolic headlight',
      build: () => [
        C('headlight', 80, MID, { freq: 20, focal: 10, aperture: 90 }),
        C('receiver', 300, MID),
        C('receiver', 300, MID + 70),
      ],
    },
    lens: {
      label: 'Lens focusing',
      build: () => [
        C('array', 55, MID, { length: 180, freq: 20 }),
        C('lens', 155, MID, { aperture: 150, thickness: 44, material: 'refractive', n: 1.5 }),
        C('receiver', 285, MID),
        C('receiver', 285, MID + 30),
      ],
    },
    mirror: {
      label: 'Parabolic mirror',
      build: () => [
        C('array', 60, MID, { length: 170, freq: 20 }),
        C('parabola', 345, MID, { focal: 40, aperture: 170, thickness: 4, angleDeg: 180 }),
        C('receiver', 305, MID),
        C('receiver', 230, MID),
      ],
    },
    'phased-array': {
      label: 'Phased array (steered)',
      build: () => [
        C('array', 90, MID, { length: 120, elements: 13, steer: 25, freq: 15 }),
        C('receiver', 300, MID),
        C('receiver', 300, MID + 95),
      ],
    },
    sandbox: {
      label: 'Obstacle sandbox',
      build: () => [
        C('point', 70, MID, { freq: 18 }),
        C('box', 180, MID - 55, { w: 40, h: 50, material: 'opaque' }),
        C('circle', 190, MID + 50, { r: 24, material: 'reflective' }),
        C('box', 290, MID, { w: 50, h: 90, material: 'refractive', n: 1.8, angleDeg: 20 }),
        C('receiver', 350, MID - 60),
        C('receiver', 350, MID + 60),
      ],
    },
    empty: { label: 'Empty tank', build: () => [] },
  };
})();
