// STARDRIFT — Chart the Verdant Reach. Every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the window,
// so no rule below depends on the screen size. Local space is centred on the system's star.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Radius of a star system in local space; the warp gate sits on its rim. */
export const SYSTEM_RADIUS = 1500;

export const SHIP = {
  radius: 13,
  accel: 300,
  maxSpeed: 340,
  turnSpeed: 3.4,
  damping: 0.35,
  brakeDamping: 2.6,
  boltSpeed: 560,
  boltCooldown: 0.22,
  boltLife: 1.1,
  thrustFuel: 0.85,
  jumpFuel: 20,
};

export const VITALS = {
  hullMax: 100,
  fuelMax: 100,
  fuelStart: 100,
  hullStart: 100,
  lowFuel: 22,
  asteroidDamage: 10,
  droneDamage: 8,
  flareDamage: 7,
  flareStarDamage: 20,
  scoopRadius: 320,
  scoopRate: 4,
  scanRange: 110,
  dockRange: 130,
  gateRange: 130,
};

export const SCORE = {
  discovery: 100,
  orePerUnit: 1,
  dataPerUnit: 10,
  relic: 500,
  asteroid: 10,
  drone: 25,
  salvageOre: 5,
};

/** How many relics win the game; one hides on a planet in each of five systems. */
export const RELIC_TOTAL = 5;

export const PALETTE = {
  backdrop: '#05070f',
  panel: 'rgba(10, 16, 32, 0.82)',
  panelBorder: '#2b3d5e',
  text: '#e8eef7',
  muted: '#93a3bd',
  accent: '#ffd166',
  fuel: '#3ddc97',
  hull: '#ff6b6b',
  ore: '#e0a458',
  data: '#7dd3fc',
  relic: '#c084fc',
  star: '#fff3c4',
  gate: '#4cc9f0',
  log: '#a7f3d0',
  danger: '#ff5964',
  ship: '#f4f6fb',
  flame: '#ffb703',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'stardrift.best';

/** Planet kinds: colour, what a scan yields, and a one-line flavour note for the log. */
export const PLANET_KINDS = {
  rocky: { label: 'Rocky world', ore: [30, 60], fuel: [0, 0], data: [0, 2], note: 'cracked highlands, rich veins' },
  desert: { label: 'Desert world', ore: [25, 55], fuel: [0, 0], data: [0, 3], note: 'dune seas under a pale sun' },
  ocean: { label: 'Ocean world', ore: [10, 30], fuel: [15, 30], data: [2, 5], note: 'endless blue, strange currents' },
  ice: { label: 'Ice world', ore: [10, 25], fuel: [25, 45], data: [1, 4], note: 'frozen methane lakes, clean volatiles' },
  volcanic: { label: 'Volcanic world', ore: [40, 70], fuel: [0, 0], data: [2, 6], note: 'lava rivers, fresh minerals' },
  gas: { label: 'Gas giant', ore: [0, 0], fuel: [40, 70], data: [1, 3], note: 'storm bands, scoopable hydrogen' },
  verdant: { label: 'Verdant world', ore: [15, 35], fuel: [10, 20], data: [6, 10], note: 'green continents, old signals' },
  barren: { label: 'Barren rock', ore: [20, 45], fuel: [0, 0], data: [0, 2], note: 'silent dust, old impacts' },
};
