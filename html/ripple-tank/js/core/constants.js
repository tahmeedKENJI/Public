// Global namespace and physical constants for the ripple tank.
//
// The tank is a W x H grid of 1 mm cells. Waves travel at C_CELLS cells per
// second (0.3 m/s, roughly a shallow-water ripple tank). The time step is
// chosen so the Courant number c*dt/dx = 0.5, comfortably below the 2D
// stability limit of 1/sqrt(2); refractive media slow the wave further.
window.RT = window.RT || {};

RT.const = {
  W: 400,            // grid width in cells
  H: 250,            // grid height in cells
  DX_MM: 1,          // cell size in mm (for readouts only)
  C_CELLS: 300,      // open-water wave speed, cells / second
  DT: 1 / 600,       // seconds per simulation step
  C2: 0.25,          // (c dt / dx)^2 in open water
  SPONGE: 30,        // width in cells of the absorbing layer at the tank edge
  SPONGE_MAX: 0.35,  // damping at the outermost cell of that layer
  OPAQUE_DAMP: 0.6,  // damping inside opaque (absorbing) obstacles
  HISTORY: 4096,     // waveform samples kept per trace
  N_MIN: 0.75,       // refractive index range (lower bound keeps the solver stable)
  N_MAX: 3,
};

RT.clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
RT.deg = (rad) => (rad * 180) / Math.PI;
RT.rad = (deg) => (deg * Math.PI) / 180;
