# Ripple Tank Simulator (prototype)

A browser ripple tank: place sources, receivers and obstacles in a resizable
tank (120 × 80 mm up to 1000 × 800 mm) and watch the waves in a 2D top view or a 3D height-field view, with live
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
| Sources | **Point**; **line source**, which gives parallel (plane) wavefronts from one side or both, over a custom length or the whole tank; **linear array** (length, element count, beam steering); **parabolic headlight** (a point source at the focus of a reflective parabola); and **laser**, a narrow coherent beam with a Gaussian profile, adjustable width, and either collimated or focused at a chosen distance. Each source has frequency, amplitude, phase, and either a continuous sine or a repeating pulse. Any source can also carry up to 8 extra **tones (FDM)**, each with its own frequency, amplitude and phase; it sends their sum (pulses become multi-tone bursts). |
| Receivers | **Receiver**: a probe that records the surface height at its position. **Receiver array**: a line of 2–64 elements, edited like the source array (length, element count, rotation). Its scope lane shows every element as **stacked traces** (wiggle plot) or as an **image** (element × time, in the wave colours), which shows wavefront tilt and interference fringes at a glance. |
| Waveforms | A scrolling scope at the bottom with one lane per source (drive signal) and per receiver (measured signal), each showing its peak and current range. **Span** sets the time window. **Range** sets the vertical scale of receiver lanes: *auto, each lane*, *auto, shared* (one scale across all receivers, so amplitudes compare directly) or *fixed ±value* (values outside are clipped). Source lanes always auto-scale. Drag the panel's top edge to resize it. |
| Obstacles | Shapes: **line, parabola, box, circle, lens**. Materials: **reflective** (hard wall), **opaque** (absorbing) and **refractive** (index *n* slows the wave by 1/*n*). |
| Views | **2D top** (orthographic; scroll to zoom about the cursor, drag empty water or middle-drag to pan, double-click / <kbd>0</kbd> / **Fit** to reset), **3D** (WebGL2 height field: drag to orbit, right-drag / middle-drag / Shift+drag to pan, wheel to zoom, double-click to reset) and **Split**. |
| Playback | **Speed** is a fraction of real time, from 0.01× to 1×, and starts at 0.10×. It doesn't depend on the display's refresh rate. **Step** advances 10 solver steps. |
| Layout | The tools panel, properties panel and waveform panel each collapse (chevron buttons, or <kbd>[</kbd> <kbd>]</kbd> <kbd>\</kbd>). The browser remembers which are collapsed. |
| Grid | Gridlines every *Spacing* mm (default 10), with a stronger line every fifth; the *Opacity* slider fades them (0% hides them). *Snap to grid* makes an object's pivot land on grid points when you place, drag or duplicate it. The pivot is the point the object moves and rotates about, marked with a crosshair on the selected object. *Snap rotation* rounds angles to the interval you type (default 15°) for the rotate handle, end handles, the Rotation slider and <kbd>Q</kbd>/<kbd>E</kbd>. Hold <kbd>Alt</kbd> while dragging to ignore snapping. |
| Page state | The tank survives a refresh: its objects and size, and the speed, gain, edges, wave colours, grid and snap settings, view, waveform options and play/pause are saved in the browser about once a second and when the page closes. The waves restart from still water. Load a preset or *Clear tank* to start over. |
| Themes | **Midnight** (the original dark / cyan look) and **White & Red**: black ink on white panels, one red, square controls, sentence-case labels in Schibsted Grotesk, text at 4.5:1 contrast or better and nothing under 12 px. Pick one under *Appearance*; the browser remembers it. Each theme sets its own wave colours. |
| Colours | Three pickers: **Peak**, **Flat** (still water) and **Trough**. The defaults are cyan / teal / black in Midnight and red / paper-white / ink in White & Red. |
| Tank | Type the width and height (mm), drag the grips on the tank's right or bottom edge in the 2D view, or **Fit to view**, which matches the view's shape and keeps the area. The water in the overlapping region is kept, and objects outside are pulled back in. Edges are absorbing (open water) or reflective. |
| Presets | Double slit, multi-tone (FDM) double slit, two-source interference, plane-wave refraction (Snell's law), parabolic headlight, laser through a glass block, lens focusing, parabolic mirror, steered phased array, obstacle sandbox. Each preset sets its own tank size. |

Any number of sources and receivers can be added.

### Editing

- Pick a tool on the left and click in the tank to place it. Hold <kbd>Shift</kbd> to place several.
- In Select mode, drag an object to move it. Drag the white squares to resize, the cyan dot to rotate.
- The Properties panel edits every parameter of the selected object. Each slider has a number box: valid values apply as you type, and out-of-range values are clamped when you press Enter. Size limits scale with the tank.
- <kbd>Del</kbd> or right-click deletes, <kbd>Q</kbd>/<kbd>E</kbd> rotate, <kbd>Ctrl</kbd>+<kbd>D</kbd> duplicates, <kbd>Space</kbd> pauses, <kbd>Esc</kbd> deselects, and <kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd> switch views. <kbd>+</kbd>/<kbd>-</kbd>/<kbd>0</kbd> zoom the 2D view, and <kbd>[</kbd> <kbd>]</kbd> <kbd>\</kbd> toggle the panels.
- Tool shortcuts: <kbd>V</kbd> select, <kbd>P</kbd> point, <kbd>W</kbd> line source, <kbd>A</kbd> array, <kbd>H</kbd> headlight, <kbd>K</kbd> laser, <kbd>R</kbd> receiver, <kbd>Y</kbd> receiver array, <kbd>L</kbd> line, <kbd>B</kbd> parabola, <kbd>X</kbd> box, <kbd>C</kbd> circle, <kbd>N</kbd> lens.

## Physics

The surface obeys the 2D wave equation `u_tt = c(x,y)² ∇²u`. It is solved in
first-order form (surface height `p` at cell centres, velocities `v` on the cell
faces of a staggered 1 mm grid) with explicit leapfrog steps. In open water this
is exactly the standard 5-point leapfrog scheme: the switch to it changed probe
signals by about 1e-6.

- The open-water speed is 0.3 m/s and the time step is 1/600 s, so the Courant number is 0.5 (stable up to 1/√2). At 20 Hz the wavelength is 15 mm.
- **Reflective** cells pin `p = 0`.
- **Refractive** cells use `c / n`. The index range is 0.75–3, limited by stability.
- **Opaque** cells are a *matched absorber*: equal damping on `p` and `v` keeps their impedance equal to open water's, so waves go in instead of bouncing off. They reflect 1–2.5% and an 8 mm wall passes nothing. The earlier damping-only version reflected 29–61%.
- The **absorbing edge** is a 30-cell *perfectly matched layer* (PML) with a cubic damping profile. Measured echo: about 0.001% of a perfect mirror's at 6–30 Hz, head-on, at 45° and into a corner. The earlier damping sponge reflected 6% (30 Hz) to 48% (6 Hz), which is what made long-running waves look distorted.
- The remaining long-distance effect is *numerical dispersion*. On the grid, short waves travel slightly slow, and slightly slower along the axes than diagonally: about 1.3% vs 0.5% at 30 Hz (λ = 10 mm), and about 0.3% at 15 Hz. Over many wavelengths, high-frequency rings can turn faintly square. Below 20 Hz it is negligible.
- Sources are soft (additive) Gaussian forcing, so they do not scatter waves. A linear array steers with per-element time delays, so steering also works for pulses.
- A one-sided **line source** is a pair of driven strips a quarter wavelength apart. The rear strip is inverted and delayed by its travel time, so the two cancel toward the back (about 1% leakage) and add toward the front. The drive is scaled by frequency, so the plane wave stays at about 0.8 × amplitude across the range. A custom-length line has soft ends to reduce edge diffraction.
- With several tones, a line source gets its own strip pair and frequency-scaled drive for each tone. A single quarter-wave spacing would cancel the forward wave at twice its frequency. Checked: a 15 + 30 Hz line gives exactly the sum of the two single-tone lines, and backward leakage stays at about 1%.
- The **laser** is the same one-sided strip pair, weighted across its aperture by the Gaussian profile exp(−y²/w₀²), where the beam width is the 1/e² intensity diameter 2w₀. To focus, each 1 mm row of the aperture is delayed so that every row arrives at the focus together. The same works for pulses.
- A real laser stays narrow because its beam is thousands of wavelengths wide. Here the wavelength is 7–100 mm, so the beam spreads as a Gaussian beam does, at an angle of about λ/(πw₀). It doubles in width after about 1.7 π w₀²/λ. Checked at 30 Hz with a 50 mm beam: the measured widths 57 / 74 / 96 / 120 mm at 100 / 200 / 300 / 400 mm are within 5% of Gaussian-beam theory. Use a high frequency and a wide beam to keep it narrow. Backward leakage is under 1%.
- A focused beam's narrowest point (waist) sits a little short of the set focus when the beam is narrow compared with λF: this focal shift is real Gaussian-beam physics. Checked: an 80 mm beam focused at 200 mm narrows to a 30 mm waist near 160–180 mm, which matches theory (173 mm).
- The display compresses the amplitude with `tanh`, so faint diffracted waves stay visible next to a strong source. The **Gain** slider sets how hard it compresses.

## Layout

```
html/ripple-tank/
├── index.html            page shell and script order
├── css/style.css     both themes (Midnight on :root, White & Red on body[data-theme='ivory'])
├── fonts/            Schibsted Grotesk (latin subset, SIL Open Font License: fonts/OFL.txt)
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
        ├── themes.js     theme colours for canvases, palettes, wave defaults
        ├── presets.js    ready-made layouts
        ├── inspector.js  properties panel and object list
        └── app.js        controller: state, tools, pointer editing, loop
```

The scripts are plain (not ES modules) and share the `RT` namespace. That is
what lets the page run from `file://`.

## Prototype limitations / next steps

- The solver runs on the CPU, and its cost grows with tank area: about 1.1 ms per step at 400 × 250 and 9 ms at 1000 × 800 (the solver is capped at 20 steps per frame, so big tanks at high speed slow down instead of freezing). A GPU solver, or a coarser cell size for big tanks, would lift that.
- The numerical dispersion of the 5-point stencil slows short waves. Keep the wavelength above about 8 cells (≤ 40 Hz in open water, less inside high-index media).
- Linear arrays radiate both forward and backward, because there is no baffle.
- Still to do: saving and loading scenes, receiver spectra (FFT), intensity (time-averaged) view, and a wave-speed or depth map for gradual refraction.
