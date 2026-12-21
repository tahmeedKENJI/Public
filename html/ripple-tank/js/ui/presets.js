// Ready-made tank layouts. Each sets its own tank size (W x H, in mm) and
// returns a fresh list of objects laid out for that size.
(function () {
  const C = (...a) => RT.objects.create(...a);

  RT.presets = {
    'double-slit': {
      label: 'Double slit',
      tank: [400, 250],
      build: (W, H) => {
        const mid = H / 2;
        const gap = 10;
        const slitY = [mid - 20, mid + 20];
        const top = slitY[0] - gap / 2, mid0 = slitY[0] + gap / 2, mid1 = slitY[1] - gap / 2, bot = slitY[1] + gap / 2;
        const seg = (y0, y1) => C('line', 150, (y0 + y1) / 2, { length: y1 - y0, thickness: 4, angleDeg: 90 });
        return [
          C('linesrc', 70, mid, { span: 'full', freq: 20 }),
          seg(-20, top), seg(mid0, mid1), seg(bot, H + 20),
          C('receiver', 300, mid),
          // A vertical receiver array across the fringes: its image shows the pattern.
          C('rxarray', 340, mid, { length: 190, elements: 32, display: 'image' }),
        ];
      },
    },
    'two-sources': {
      label: 'Two-source interference',
      tank: [400, 250],
      build: (W, H) => [
        C('point', 110, H / 2 - 20, { freq: 15 }),
        C('point', 110, H / 2 + 20, { freq: 15 }),
        C('receiver', 300, H / 2),
        C('receiver', 300, H / 2 + 30),
      ],
    },
    'plane-refraction': {
      label: 'Plane-wave refraction (Snell)',
      tank: [520, 320],
      build: (W, H) => [
        C('linesrc', 70, H / 2, { span: 'full', freq: 15 }),
        C('box', 340, H / 2, { w: 160, h: 520, material: 'refractive', n: 1.6, angleDeg: 25 }),
        C('receiver', 200, H / 2),
        C('receiver', 400, H / 2),
      ],
    },
    headlight: {
      label: 'Parabolic headlight',
      tank: [400, 250],
      build: (W, H) => [
        C('headlight', 80, H / 2, { freq: 20, focal: 10, aperture: 90 }),
        C('receiver', 300, H / 2),
        C('receiver', 300, H / 2 + 70),
      ],
    },
    lens: {
      label: 'Lens focusing',
      tank: [400, 250],
      build: (W, H) => [
        C('linesrc', 60, H / 2, { span: 'full', freq: 20 }),
        C('lens', 155, H / 2, { aperture: 150, thickness: 44, material: 'refractive', n: 1.5 }),
        C('receiver', 285, H / 2),
        C('receiver', 285, H / 2 + 30),
      ],
    },
    mirror: {
      label: 'Parabolic mirror',
      tank: [400, 250],
      build: (W, H) => [
        C('linesrc', 60, H / 2, { length: 190, freq: 20 }),
        C('parabola', 345, H / 2, { focal: 40, aperture: 170, thickness: 4, angleDeg: 180 }),
        C('receiver', 305, H / 2),
        C('receiver', 230, H / 2),
      ],
    },
    laser: {
      label: 'Laser through a glass block',
      tank: [520, 320],
      build: (W, H) => [
        // A tilted beam refracts into a slab (n = 1.5), bends toward the
        // normal, and leaves parallel to where it came in, shifted sideways.
        C('laser', 70, 245, { freq: 30, width: 50, angleDeg: -25 }),
        C('box', 290, H / 2, { w: 110, h: 420, material: 'refractive', n: 1.5 }),
        C('receiver', 440, 70),
        C('rxarray', 450, 95, { length: 170, elements: 24, display: 'image', angleDeg: -25 }),
      ],
    },
    'phased-array': {
      label: 'Phased array (steered)',
      tank: [400, 250],
      build: (W, H) => [
        C('array', 90, H / 2, { length: 120, elements: 13, steer: 25, freq: 15 }),
        C('receiver', 300, H / 2),
        // Arrival times across this array show the steered wavefront's tilt.
        C('rxarray', 320, H / 2, { length: 160, elements: 12, display: 'stacked' }),
      ],
    },
    sandbox: {
      label: 'Obstacle sandbox',
      tank: [400, 250],
      build: (W, H) => [
        C('point', 70, H / 2, { freq: 18 }),
        C('box', 180, H / 2 - 55, { w: 40, h: 50, material: 'opaque' }),
        C('circle', 190, H / 2 + 50, { r: 24, material: 'reflective' }),
        C('box', 290, H / 2, { w: 50, h: 90, material: 'refractive', n: 1.8, angleDeg: 20 }),
        C('receiver', 350, H / 2 - 60),
        C('receiver', 350, H / 2 + 60),
      ],
    },
    fdm: {
      label: 'Multi-tone (FDM)',
      tank: [400, 250],
      build: (W, H) => [
        // One plane wave carrying three tones through a double slit: each tone
        // makes its own fringe spacing; the receiver array shows the mix.
        C('linesrc', 60, H / 2, { span: 'full', freq: 12, amp: 0.8, tones: [{ freq: 20, amp: 0.6, phase: 0 }, { freq: 30, amp: 0.4, phase: 0 }] }),
        C('line', 140, (H / 2 - 18 - 5 - 20) / 2, { length: H / 2 - 18 - 5 + 20, thickness: 4, angleDeg: 90 }),
        C('line', 140, H / 2, { length: 26, thickness: 4, angleDeg: 90 }),
        C('line', 140, (H / 2 + 18 + 5 + H + 20) / 2, { length: H / 2 - 18 - 5 + 20, thickness: 4, angleDeg: 90 }),
        C('receiver', 300, H / 2),
        C('rxarray', 330, H / 2, { length: 180, elements: 24, display: 'image' }),
      ],
    },
    empty: { label: 'Empty tank (keep size)', build: () => [] },
  };
})();
