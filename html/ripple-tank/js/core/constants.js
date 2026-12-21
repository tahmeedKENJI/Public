// Global namespace and physical constants for the ripple tank.
//
// The tank is a W x H grid of 1 mm cells. Waves travel at C_CELLS cells per
// second (0.3 m/s, roughly a shallow-water ripple tank). The time step is
// chosen so the Courant number c*dt/dx = 0.5, comfortably below the 2D
// stability limit of 1/sqrt(2); refractive media slow the wave further.
window.RT = window.RT || {};

RT.const = {
  W: 400,            // default tank width in cells (the tank is resizable)
  H: 250,            // default tank height in cells
  TANK_MIN: [120, 80],   // smallest tank, cells (w, h)
  TANK_MAX: [1000, 800], // largest tank; cost grows with area (~1 ms per 100k cells per step)
  DX_MM: 1,          // cell size in mm (for readouts only)
  C_CELLS: 300,      // open-water wave speed, cells / second
  DT: 1 / 600,       // seconds per simulation step
  C2: 0.25,          // (c dt / dx)^2 in open water
  SPONGE: 30,        // thickness in cells of the absorbing layer (PML) at the tank edge
  PML_R: 1e-5,       // PML design reflection (sets its peak damping)
  PML_POWER: 3,      // PML damping profile exponent across the layer
  OPAQUE_DAMP: 0.6,  // damping rate (per step) inside opaque obstacles, before blurring
  HISTORY: 4096,     // waveform samples kept per trace
  N_MIN: 0.75,       // refractive index range (lower bound keeps the solver stable)
  N_MAX: 3,
  SPEED_MIN: 0.01,         // playback speed range, fraction of real time
  SPEED_MAX: 1,
  MAX_STEPS_PER_FRAME: 20, // cap so large tanks slow down instead of freezing
  STEP_BUTTON_STEPS: 10,   // solver steps per press of "Step"
  // Colours (UI, canvases, default wave colours) live in js/ui/themes.js.
};

RT.clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
RT.deg = (rad) => (rad * 180) / Math.PI;
RT.rad = (deg) => (deg * Math.PI) / 180;
