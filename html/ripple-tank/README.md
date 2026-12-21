# Ripple Tank Simulator (prototype)

A browser ripple tank: place sources, receivers and obstacles in a 400 × 250 mm
tank and watch the waves in a 2D top view or a 3D height-field view, with live
waveforms for every source and receiver.

Open `index.html` in a modern browser. It uses no build step and no
dependencies, and it works straight from disk (`file://`) or from any static
server, for example:

```bash
python3 -m http.server -d html/ripple-tank 8000
```

## Features

| Area | What you get |
|---|---|
| Sources | **Point**, **linear array** (length, element count, beam steering) and **parabolic headlight** (a point source at the focus of a reflective parabola). Each source has frequency, amplitude, phase, and either a continuous sine or a repeating pulse. |
| Receivers | Probes that record the surface height at their position. |
| Waveforms | A scrolling scope at the bottom with one lane per source (drive signal) and per receiver (measured signal), each autoscaled and showing its peak value. |
| Obstacles | Shapes: **line, parabola, box, circle, lens**. Materials: **reflective** (hard wall), **opaque** (absorbing) and **refractive** (index *n* slows the wave by 1/*n*). |
| Views | **2D top** (orthographic), **3D** (WebGL2 height field: drag to orbit, wheel to zoom, double-click to reset) and **Split**. Peaks are cyan and troughs black in both. |
| Tank edges | Absorbing (open water) or reflective. |
| Presets | Double slit, two-source interference, parabolic headlight, lens focusing, parabolic mirror, steered phased array, obstacle sandbox. |

Any number of sources and receivers can be added.

### Editing

- Pick a tool on the left and click in the tank to place it. Hold <kbd>Shift</kbd> to place several.
- In Select mode, drag an object to move it. Drag the white squares to resize, the cyan dot to rotate.
- The Properties panel edits every parameter of the selected object.
- <kbd>Del</kbd> or right-click deletes, <kbd>Q</kbd>/<kbd>E</kbd> rotate, <kbd>Ctrl</kbd>+<kbd>D</kbd> duplicates, <kbd>Space</kbd> pauses, <kbd>Esc</kbd> deselects, and <kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd> switch views.
- Tool shortcuts: <kbd>V</kbd> select, <kbd>P</kbd> point, <kbd>A</kbd> array, <kbd>H</kbd> headlight, <kbd>R</kbd> receiver, <kbd>L</kbd> line, <kbd>B</kbd> parabola, <kbd>X</kbd> box, <kbd>C</kbd> circle, <kbd>N</kbd> lens.

## Physics

The surface obeys the damped 2D wave equation `u_tt + γ u_t = c(x,y)² ∇²u`. It is
solved with an explicit leapfrog finite-difference scheme on a 1 mm grid:

- The open-water speed is 0.3 m/s and the time step is 1/600 s, so the Courant number is 0.5 (stable up to 1/√2). At 20 Hz the wavelength is 15 mm.
- **Reflective** cells pin `u = 0`.
- **Refractive** cells use `c / n`. The index range is 0.75–3, limited by stability.
- **Opaque** cells add damping. The damping mask is blurred so it absorbs gradually instead of acting as a hard edge.
- The **absorbing edge** is a 30-cell sponge layer with quadratic damping.
- Sources are soft (additive) Gaussian forcing, so they do not scatter waves. A linear array steers with per-element time delays, so steering also works for pulses.
- The display compresses the amplitude with `tanh`, so faint diffracted waves stay visible next to a strong source. The **Gain** slider sets how hard it compresses.

## Layout

```
html/ripple-tank/
├── index.html            page shell and script order
├── css/style.css
└── js/
    ├── core/
    │   ├── constants.js  namespace (RT), grid and physical constants
    │   ├── math.js       4x4 matrix helpers for the 3D view
    │   └── simulation.js FDTD wave solver, media arrays, sampling
    ├── model/
    │   └── objects.js    object types, geometry, rasterisation, emitters,
    │                     drag handles, hit tests, inspector schema
    ├── render/
    │   ├── render2d.js   top view (field image and vector overlay)
    │   ├── render3d.js   WebGL2 height field and source/receiver posts
    │   └── scope.js      waveform recorder and scope panel
    └── ui/
        ├── presets.js    ready-made layouts
        ├── inspector.js  properties panel and object list
        └── app.js        controller: state, tools, pointer editing, loop
```

The scripts are plain (not ES modules) and share the `RT` namespace. That is
what lets the page run from `file://`.

## Prototype limitations / next steps

- The solver runs on the CPU (about 1 ms per step at 400 × 250). Moving it to a WebGL compute pass would allow larger tanks and finer grids.
- The numerical dispersion of the 5-point stencil slows short waves. Keep the wavelength above about 8 cells (≤ 40 Hz in open water, less inside high-index media).
- Linear arrays radiate both forward and backward, because there is no baffle.
- Still to do: saving and loading scenes, receiver spectra (FFT), intensity (time-averaged) view, and a wave-speed or depth map for gradual refraction.
