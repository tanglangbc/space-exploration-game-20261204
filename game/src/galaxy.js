// The sector: seven star systems, their jump lanes, and every planet in them.
// Systems are hand-placed on the galaxy map; planets are seeded per system so the same
// seed always builds the same sector. Planet state (scanned, relic found) lives here, so
// leaving a system and coming back keeps what you found.

import { intBetween, pick } from './random.js';

const PLANET_NAMES = [
  'Torm', 'Ilya', 'Pell', 'Keth', 'Frost', 'Cinder', 'Ashen', 'Ostrum', 'Sable',
  'Glace', 'Lumen', 'Verdant', 'Mira', 'Solenne', 'Brack', 'Nerys', 'Quill', 'Voss',
];

const PLANET_COLOURS = {
  rocky: ['#b08968', '#8d6b4a', '#a9805a'],
  desert: ['#d9a05b', '#c98f4e', '#e0b070'],
  ocean: ['#2e6fb0', '#3a86c8', '#2560a0'],
  ice: ['#bfe3ea', '#a8d8e8', '#cfeef5'],
  volcanic: ['#7a2e1d', '#8f3a22', '#5f2415'],
  gas: ['#c9a86a', '#b98d4f', '#d4b57e'],
  verdant: ['#4a9e5c', '#3d8a4f', '#57ab6b'],
  barren: ['#8a8a8a', '#777777', '#9a9a9a'],
};

/** The sector's systems, in galaxy-map order. `lanes` lists the systems each one jumps to. */
export const SYSTEMS = [
  {
    name: 'Hearth', star: 'Solenne', starColour: '#ffd166', starSize: 64,
    map: { x: 170, y: 360 }, lanes: [1], home: true, drones: 0, belt: 6, flareEvery: 70,
    planets: [
      { name: 'Torm', kind: 'rocky', orbit: 330, size: 26, speed: 0.050 },
      { name: 'Ilya', kind: 'ocean', orbit: 560, size: 34, speed: 0.034 },
      { name: 'Pell', kind: 'gas', orbit: 860, size: 48, speed: 0.022 },
    ],
  },
  {
    name: 'Kethra', star: 'Keth', starColour: '#ff9e5e', starSize: 58,
    map: { x: 420, y: 210 }, lanes: [0, 2, 4], drones: 0, belt: 10, flareEvery: 55,
    planets: [
      { name: 'Dune Keth', kind: 'desert', orbit: 300, size: 30, speed: 0.055 },
      { name: 'Frost Keth', kind: 'ice', orbit: 520, size: 28, speed: 0.038 },
      { name: 'Keth Minor', kind: 'barren', orbit: 780, size: 20, speed: 0.026 },
    ],
  },
  {
    name: 'Veyl Reach', star: 'Veyl', starColour: '#ff6b6b', starSize: 60,
    map: { x: 640, y: 420 }, lanes: [1, 3, 5], drones: 1, belt: 12, flareEvery: 45,
    planets: [
      { name: 'Cinder Veyl', kind: 'volcanic', orbit: 360, size: 32, speed: 0.048, relic: 'Ember Sigil' },
      { name: 'Ashen Veyl', kind: 'barren', orbit: 640, size: 24, speed: 0.030 },
      { name: 'Veyl Shroud', kind: 'gas', orbit: 920, size: 44, speed: 0.020 },
    ],
  },
  {
    name: 'Ostrum Deep', star: 'Ostrum', starColour: '#c084fc', starSize: 56,
    map: { x: 880, y: 180 }, lanes: [2, 4], drones: 3, belt: 14, flareEvery: 60,
    planets: [
      { name: 'Ostrum Prime', kind: 'rocky', orbit: 340, size: 30, speed: 0.052, relic: 'Void Lens' },
      { name: 'Hollow Ostrum', kind: 'ice', orbit: 600, size: 26, speed: 0.036 },
    ],
  },
  {
    name: 'Sable Drift', star: 'Sable', starColour: '#e8eef7', starSize: 52,
    map: { x: 700, y: 620 }, lanes: [1, 3, 5], drones: 1, belt: 26, flareEvery: 65,
    planets: [
      { name: 'Sable Rock', kind: 'rocky', orbit: 420, size: 28, speed: 0.046, relic: 'Drift Compass' },
      { name: 'Dust Sable', kind: 'desert', orbit: 700, size: 24, speed: 0.032 },
    ],
  },
  {
    name: 'Lumen Verge', star: 'Lumen', starColour: '#7dd3fc', starSize: 58,
    map: { x: 1020, y: 470 }, lanes: [2, 4, 6], drones: 0, belt: 8, flareEvery: 50,
    planets: [
      { name: 'Glace', kind: 'ice', orbit: 320, size: 26, speed: 0.054 },
      { name: 'Lumen', kind: 'ocean', orbit: 560, size: 34, speed: 0.036, relic: 'Lumen Seed' },
      { name: 'Lumen Far', kind: 'barren', orbit: 840, size: 22, speed: 0.024 },
    ],
  },
  {
    name: 'Verdant Reach', star: 'Verdant', starColour: '#3ddc97', starSize: 62,
    map: { x: 1150, y: 250 }, lanes: [5], drones: 2, belt: 10, flareEvery: 55,
    planets: [
      { name: 'Verdant', kind: 'verdant', orbit: 380, size: 40, speed: 0.044, relic: 'Verdant Heart' },
      { name: 'Mira', kind: 'ocean', orbit: 640, size: 30, speed: 0.032 },
      { name: 'Brack', kind: 'rocky', orbit: 900, size: 24, speed: 0.022 },
    ],
  },
];

/**
 * Build the sector from a seed. Planet angles, yields and surface detail are seeded; the
 * layout above (names, orbits, lanes, relic homes) is fixed, so every pilot flies the same map.
 */
export function buildGalaxy(random) {
  const usedNames = new Set();
  const systems = SYSTEMS.map((def, index) => {
    const planets = def.planets.map((p) => {
      const colour = pick(random, PLANET_COLOURS[p.kind]);
      const angle = random() * Math.PI * 2;
      const detailSeed = Math.floor(random() * 4294967296);
      return {
        ...p,
        colour,
        angle,
        angle0: angle,
        scanned: false,
        anomaly: random() < 0.45,
        detailSeed,
        ore: 0,
        fuel: 0,
        data: 0,
      };
    });
    // A couple of extra unnamed rocks fill out the bigger systems, seeded, never relic worlds.
    const extras = index === 3 || index === 4 ? 1 : 0;
    for (let i = 0; i < extras; i += 1) {
      let name = pick(random, PLANET_NAMES);
      while (usedNames.has(name)) name = pick(random, PLANET_NAMES);
      usedNames.add(name);
      planets.push({
        name, kind: 'barren', orbit: intBetween(random, 950, 1150), size: intBetween(random, 14, 20),
        speed: 0.018 + random() * 0.008, colour: pick(random, PLANET_COLOURS.barren),
        angle: random() * Math.PI * 2, angle0: 0, scanned: false, anomaly: false,
        detailSeed: Math.floor(random() * 4294967296), ore: 0, fuel: 0, data: 0,
      });
      planets[planets.length - 1].angle0 = planets[planets.length - 1].angle;
    }
    return { ...def, index, planets, visited: index === 0 };
  });
  return { systems };
}

/** Where a planet is right now: it orbits its star at its own speed. */
export function planetPosition(planet, elapsed) {
  const angle = planet.angle0 + planet.speed * elapsed;
  return { x: Math.cos(angle) * planet.orbit, y: Math.sin(angle) * planet.orbit, angle };
}

/** The warp gate's position: on the rim, toward the target system on the galaxy map. */
export function gatePosition(system, target) {
  const dx = target.map.x - system.map.x;
  const dy = target.map.y - system.map.y;
  const len = Math.hypot(dx, dy) || 1;
  const radius = 1250;
  return { x: (dx / len) * radius, y: (dy / len) * radius };
}
