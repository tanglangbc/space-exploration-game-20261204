// The game's rules and state, with no drawing and no browser in it: the sector, the ship's
// vitals, planets worth scanning, asteroids, drones, solar flares, the warp gate, the log of
// what was found, and the win (bring all five relics home). step() advances one fixed step
// and returns what happened as bit flags, so the caller can react without the world knowing
// about screens or sound. Nothing here allocates after createWorld returns, except the
// small log, particle and floating-text lists, which are capped.

import { PLANET_KINDS, RELIC_TOTAL, SCORE, SHIP, STEP, SYSTEM_RADIUS, VITALS } from './config.js';
import { buildGalaxy, gatePosition, planetPosition } from './galaxy.js';
import { createRandom, intBetween } from './random.js';
import { createShip, fireBolt, placeShip, stepShip } from './ship.js';

export const EVENT_SCAN = 1;
export const EVENT_RELIC = 2;
export const EVENT_HIT = 4;
export const EVENT_DOCK = 8;
export const EVENT_JUMP = 16;
export const EVENT_OVER = 32;
export const EVENT_WON = 64;
export const EVENT_FLARE = 128;
export const EVENT_KILL = 256;
export const EVENT_LOW_FUEL = 512;
export const EVENT_SCOOP = 1024;

const MAX_LOG = 40;
const MAX_PARTICLES = 320;
const MAX_TEXTS = 24;
const STRANDED_GRACE = 8;
const FLARE_WARNING = 4;
const STATION_ORBIT = 380;
const STATION_SPEED = 0.02;

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Yields for a planet, rolled from its own detail seed so every pilot finds the same haul. */
function rollYields(planet) {
  const random = createRandom(planet.detailSeed);
  const kind = PLANET_KINDS[planet.kind];
  const ore = intBetween(random, kind.ore[0], kind.ore[1]);
  const fuel = intBetween(random, kind.fuel[0], kind.fuel[1]);
  const data = intBetween(random, kind.data[0], kind.data[1]);
  return { ore, fuel, data };
}

export function createWorld(seed) {
  const random = createRandom(seed);
  const galaxy = buildGalaxy(random);
  const ship = createShip();

  const state = {
    galaxy,
    systemIndex: 0,
    systemElapsed: 0,
    ship,
    fuel: VITALS.fuelStart,
    hull: VITALS.hullStart,
    ore: 0,
    data: 0,
    relics: [],
    score: 0,
    elapsed: 0,
    log: [],
    planets: [],
    asteroids: [],
    drones: [],
    bolts: [],
    particles: [],
    texts: [],
    gate: { x: 0, y: 0, target: 1 },
    jumpTarget: 1,
    stationAngle: 0.6,
    flareTimer: 0,
    flareWarning: 0,
    jumpRefusalAt: -100,
    scoopLogAt: -100,
    strandedTimer: 0,
    scoopActive: false,
    lowFuelWarned: false,
    over: false,
    won: false,
    overReason: '',
    winBreakdown: null,
    navTarget: null,
    scannedCount: 0,
  };

  function log(text) {
    state.log.push({ t: state.elapsed, text });
    if (state.log.length > MAX_LOG) state.log.splice(0, state.log.length - MAX_LOG);
  }

  function burst(x, y, count, colour, speed) {
    for (let i = 0; i < count; i += 1) {
      if (state.particles.length >= MAX_PARTICLES) return;
      const angle = random() * Math.PI * 2;
      const v = (0.3 + random() * 0.7) * speed;
      state.particles.push({
        x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v,
        life: 0.5 + random() * 0.7, maxLife: 1.2, size: 1.5 + random() * 2.5, colour,
      });
    }
  }

  function floatText(x, y, text, colour) {
    if (state.texts.length >= MAX_TEXTS) state.texts.shift();
    state.texts.push({ x, y, text, colour, life: 1.6 });
  }

  function damage(amount, cause) {
    if (ship.invulnerable > 0 || state.over || state.won) return 0;
    state.hull = Math.max(0, state.hull - amount);
    ship.invulnerable = 1.2;
    burst(ship.x, ship.y, 18, '#ff6b6b', 220);
    log(`Hull hit — ${cause}. Hull ${Math.round(state.hull)}.`);
    if (state.hull <= 0) {
      state.over = true;
      state.overReason = cause === 'solar flare' ? 'Consumed by a solar flare.' : 'Hull breached — the Stardrift is lost.';
      return EVENT_HIT | EVENT_OVER;
    }
    return EVENT_HIT;
  }

  function currentSystem() {
    return galaxy.systems[state.systemIndex];
  }

  function loadSystem(index, arriveFrom) {
    const system = galaxy.systems[index];
    system.visited = true;
    state.systemIndex = index;
    state.systemElapsed = 0;
    state.planets = system.planets;
    state.asteroids = [];
    state.drones = [];
    state.bolts = [];
    state.jumpTarget = system.lanes[0];
    state.flareTimer = system.flareEvery * 0.6;
    state.flareWarning = 0;
    state.navTarget = null;
    // The gate points at the jump target; arriving ships appear beside it.
    const gate = gatePosition(system, galaxy.systems[state.jumpTarget]);
    state.gate = { x: gate.x, y: gate.y, target: state.jumpTarget };
    // Asteroids: a belt band plus a few strays, drifting slowly.
    const beltCount = system.belt;
    for (let i = 0; i < beltCount; i += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 700 + random() * 500;
      const verts = [];
      const n = 7 + Math.floor(random() * 4);
      for (let v = 0; v < n; v += 1) verts.push(0.7 + random() * 0.6);
      state.asteroids.push({
        x: Math.cos(angle) * radius, y: Math.sin(angle) * radius,
        vx: (random() - 0.5) * 24, vy: (random() - 0.5) * 24,
        r: 10 + random() * 16, rot: random() * Math.PI * 2, vr: (random() - 0.5) * 0.6, verts,
      });
    }
    for (let i = 0; i < system.drones; i += 1) {
      const angle = random() * Math.PI * 2;
      state.drones.push({
        x: Math.cos(angle) * 700, y: Math.sin(angle) * 700,
        vx: 0, vy: 0, angle: 0, hitTimer: 0,
      });
    }
    if (arriveFrom !== undefined && arriveFrom !== null) {
      // Arrive at the rim, on the side the old system lies, nose toward the star.
      const from = galaxy.systems[arriveFrom];
      const dx = from.map.x - system.map.x;
      const dy = from.map.y - system.map.y;
      const len = Math.hypot(dx, dy) || 1;
      placeShip(ship, (dx / len) * (SYSTEM_RADIUS - 90), (dy / len) * (SYSTEM_RADIUS - 90));
    } else {
      placeShip(ship, 480, 120);
    }
    state.stationAngle = 0.6;
  }

  function nearestPlanet(maxRange) {
    let best = null;
    let bestD = maxRange;
    for (const planet of state.planets) {
      const p = planetPosition(planet, state.systemElapsed);
      const d = dist(ship.x, ship.y, p.x, p.y) - planet.size;
      if (d < bestD) {
        bestD = d;
        best = { planet, pos: p, d };
      }
    }
    return best;
  }

  function stationPosition() {
    return {
      x: Math.cos(state.stationAngle) * STATION_ORBIT,
      y: Math.sin(state.stationAngle) * STATION_ORBIT,
    };
  }

  function scanPlanet(found) {
    const { planet, pos } = found;
    planet.scanned = true;
    state.scannedCount += 1;
    const yields = rollYields(planet);
    let gained = SCORE.discovery;
    state.ore += yields.ore;
    state.data += yields.data;
    state.fuel = Math.min(VITALS.fuelMax, state.fuel + yields.fuel);
    gained += yields.ore * SCORE.orePerUnit + yields.data * SCORE.dataPerUnit;
    const kind = PLANET_KINDS[planet.kind];
    let text = `Scanned ${planet.name} (${kind.label}) — ${kind.note}. +${yields.ore} ore, +${yields.data} data`;
    if (yields.fuel > 0) text += `, +${yields.fuel} fuel`;
    if (planet.anomaly) {
      state.data += 4;
      gained += 40;
      text += '. Anomaly logged: a signal that should not be there.';
    }
    let events = EVENT_SCAN;
    if (planet.relic && !state.relics.includes(planet.relic)) {
      state.relics.push(planet.relic);
      gained += SCORE.relic;
      events |= EVENT_RELIC;
      text += ` RELIC FOUND: the ${planet.relic} (${state.relics.length}/${RELIC_TOTAL}).`;
    }
    state.score += gained;
    log(`${text} (+${gained})`);
    floatText(pos.x, pos.y - planet.size - 14, `+${gained}`, '#ffd166');
    burst(pos.x, pos.y, 24, '#7dd3fc', 160);
    return events;
  }

  function dock() {
    if (state.relics.length >= RELIC_TOTAL) {
      state.won = true;
      const hullBonus = Math.round(state.hull) * 2;
      const timeBonus = Math.max(0, Math.round(1200 - state.elapsed));
      const total = state.score + hullBonus + timeBonus;
      state.winBreakdown = {
        score: state.score, hullBonus, timeBonus, total,
        elapsed: state.elapsed, scanned: state.scannedCount,
      };
      state.score = total;
      log('All five relics home. The Verdant Reach is charted — mission complete.');
      return EVENT_DOCK | EVENT_WON;
    }
    state.fuel = VITALS.fuelMax;
    state.hull = VITALS.hullMax;
    state.strandedTimer = 0;
    log(`Docked at Hearthgate Station — refuelled, hull repaired. Relics ${state.relics.length}/${RELIC_TOTAL}.`);
    return EVENT_DOCK;
  }

  function jump() {
    const target = galaxy.systems[state.jumpTarget];
    if (state.fuel < SHIP.jumpFuel) {
      if (state.elapsed - state.jumpRefusalAt > 5) {
        state.jumpRefusalAt = state.elapsed;
        log(`Jump needs ${SHIP.jumpFuel} fuel — only ${Math.round(state.fuel)} left. Find fuel first.`);
      }
      return 0;
    }
    const d = dist(ship.x, ship.y, state.gate.x, state.gate.y);
    if (d > VITALS.gateRange) {
      log(`Fly to the warp gate to jump to ${target.name}.`);
      return 0;
    }
    state.fuel -= SHIP.jumpFuel;
    burst(ship.x, ship.y, 30, '#4cc9f0', 260);
    const from = state.systemIndex;
    loadSystem(state.jumpTarget, from);
    burst(ship.x, ship.y, 30, '#4cc9f0', 260);
    log(`Jumped to ${galaxy.systems[state.systemIndex].name}. Fuel ${Math.round(state.fuel)}.`);
    return EVENT_JUMP;
  }

  function reset() {
    const fresh = buildGalaxy(createRandom(seed));
    state.galaxy.systems = fresh.systems;
    state.fuel = VITALS.fuelStart;
    state.hull = VITALS.hullStart;
    state.ore = 0;
    state.data = 0;
    state.relics = [];
    state.score = 0;
    state.elapsed = 0;
    state.log = [];
    state.particles = [];
    state.texts = [];
    state.strandedTimer = 0;
    state.lowFuelWarned = false;
    state.over = false;
    state.won = false;
    state.overReason = '';
    state.winBreakdown = null;
    state.navTarget = null;
    state.scannedCount = 0;
    loadSystem(0, null);
    log('Mission start: chart the sector, find all five relics, bring them home to Hearthgate.');
    log('Fly with W A S D or arrows. E scans a planet, J jumps at the warp gate, M shows the map.');
  }

  /**
   * One fixed step. `controls` is { turn, thrust, brake, fire, interact, jump, cycleTarget }.
   * Returns bit flags (EVENT_*): the caller plays sounds and announces from them.
   */
  function step(dt, controls) {
    let events = 0;
    if (state.over || state.won) return events;
    state.elapsed += dt;
    state.systemElapsed += dt;
    state.stationAngle += STATION_SPEED * dt;
    const system = currentSystem();

    // Solar flare: a warning, then the strike. Near the star it hurts far more.
    if (state.flareWarning > 0) {
      state.flareWarning -= dt;
      if (state.flareWarning <= 0) {
        const nearStar = Math.hypot(ship.x, ship.y) < VITALS.scoopRadius + 60;
        const dmg = nearStar ? VITALS.flareStarDamage : VITALS.flareDamage;
        log(nearStar ? 'Solar flare — caught in the open near the star!' : 'Solar flare sweeps the system.');
        events |= damage(dmg, 'solar flare') | EVENT_FLARE;
        state.flareTimer = system.flareEvery + random() * 15;
      }
    } else {
      state.flareTimer -= dt;
      if (state.flareTimer <= 0) {
        state.flareWarning = FLARE_WARNING;
        log('WARNING: solar flare building — move away from the star.');
        events |= EVENT_FLARE;
      }
    }

    // Ship: thrust burns fuel; an empty tank starts the stranded clock.
    const wantThrust = controls.thrust && state.fuel > 0;
    if (stepShip(ship, dt, { ...controls, thrust: wantThrust })) {
      state.bolts.push(fireBolt(ship));
    }
    if (controls.thrust && state.fuel > 0) {
      state.fuel = Math.max(0, state.fuel - SHIP.thrustFuel * dt);
      if (state.fuel <= 0) {
        log('Fuel empty — emergency power only. Scan a fuel world or scoop the star, fast.');
        state.strandedTimer = STRANDED_GRACE;
      }
    }
    if (state.fuel > 0 && state.fuel <= VITALS.lowFuel && !state.lowFuelWarned) {
      state.lowFuelWarned = true;
      log('Fuel low. Gas giants, ice worlds and Hearthgate can refuel you.');
      events |= EVENT_LOW_FUEL;
    }
    if (state.fuel > VITALS.lowFuel) state.lowFuelWarned = false;
    if (state.strandedTimer > 0) {
      state.strandedTimer -= dt;
      if (state.fuel > 0) state.strandedTimer = 0;
      else if (state.strandedTimer <= 0) {
        state.over = true;
        state.overReason = 'Out of fuel — adrift in the dark between the stars.';
        return events | EVENT_OVER;
      }
    }

    // Solar scoop: skimming the star refuels, at the flare's risk.
    const starDist = Math.hypot(ship.x, ship.y);
    const scooping = starDist < VITALS.scoopRadius && state.fuel < VITALS.fuelMax;
    if (scooping) {
      state.fuel = Math.min(VITALS.fuelMax, state.fuel + VITALS.scoopRate * dt);
      if (!state.scoopActive) {
        state.scoopActive = true;
        if (state.elapsed - state.scoopLogAt > 10) {
          state.scoopLogAt = state.elapsed;
          log('Solar scoop engaged — drinking starlight. Mind the flares.');
        }
        events |= EVENT_SCOOP;
      }
    } else state.scoopActive = false;

    // The star itself burns: a ship that touches the corona is shoved clear.
    const coronaR = system.starSize + 18;
    if (starDist < coronaR) {
      const nx = ship.x / (starDist || 1);
      const ny = ship.y / (starDist || 1);
      ship.x = nx * coronaR;
      ship.y = ny * coronaR;
      ship.vx = nx * 200;
      ship.vy = ny * 200;
      events |= damage(5, 'corona burn');
    }

    // Target cycling: pick the next system on a jump lane.
    if (controls.cycleTarget) {
      const lanes = system.lanes;
      const at = lanes.indexOf(state.jumpTarget);
      state.jumpTarget = lanes[(at + 1) % lanes.length];
      const gate = gatePosition(system, galaxy.systems[state.jumpTarget]);
      state.gate = { x: gate.x, y: gate.y, target: state.jumpTarget };
      log(`Warp gate retuned to ${galaxy.systems[state.jumpTarget].name}.`);
    }
    if (controls.jump) events |= jump();

    // Interact: dock at Hearthgate, else scan the nearest planet in range.
    if (controls.interact) {
      if (state.systemIndex === 0) {
        const station = stationPosition();
        if (dist(ship.x, ship.y, station.x, station.y) < VITALS.dockRange + 30) {
          events |= dock();
        }
      }
      if (!state.over && !state.won) {
        const found = nearestPlanet(VITALS.scanRange);
        if (found && !found.planet.scanned) events |= scanPlanet(found);
        else if (found) log(`${found.planet.name} already charted — its yields are spent.`);
      }
    }

    // Bolts fly, expire, and break asteroids and drones.
    for (let i = state.bolts.length - 1; i >= 0; i -= 1) {
      const bolt = state.bolts[i];
      bolt.x += bolt.vx * dt;
      bolt.y += bolt.vy * dt;
      bolt.life -= dt;
      if (bolt.life <= 0 || Math.hypot(bolt.x, bolt.y) > SYSTEM_RADIUS + 60) {
        state.bolts.splice(i, 1);
        continue;
      }
      let spent = false;
      for (let a = state.asteroids.length - 1; a >= 0; a -= 1) {
        const rock = state.asteroids[a];
        if (dist(bolt.x, bolt.y, rock.x, rock.y) < rock.r + 4) {
          burst(rock.x, rock.y, 16, '#e0a458', 200);
          floatText(rock.x, rock.y, `+${SCORE.asteroid}`, '#e0a458');
          state.score += SCORE.asteroid;
          state.ore += SCORE.salvageOre;
          state.asteroids.splice(a, 1);
          state.bolts.splice(i, 1);
          spent = true;
          events |= EVENT_KILL;
          break;
        }
      }
      if (spent) continue;
      for (let d = state.drones.length - 1; d >= 0; d -= 1) {
        const drone = state.drones[d];
        if (dist(bolt.x, bolt.y, drone.x, drone.y) < 18) {
          burst(drone.x, drone.y, 22, '#ff6b6b', 240);
          floatText(drone.x, drone.y, `+${SCORE.drone}`, '#ffd166');
          state.score += SCORE.drone;
          state.drones.splice(d, 1);
          state.bolts.splice(i, 1);
          log('Pirate drone destroyed. The lane is a little safer.');
          events |= EVENT_KILL;
          break;
        }
      }
    }

    // Asteroids drift and spin; a hit costs hull and shoves the ship clear.
    for (const rock of state.asteroids) {
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      rock.rot += rock.vr * dt;
      const rr = Math.hypot(rock.x, rock.y);
      if (rr > SYSTEM_RADIUS + 80) {
        rock.x *= -0.9;
        rock.y *= -0.9;
      }
      if (ship.invulnerable <= 0 && dist(ship.x, ship.y, rock.x, rock.y) < rock.r + ship.radius - 2) {
        const nx = (ship.x - rock.x) / (dist(ship.x, ship.y, rock.x, rock.y) || 1);
        const ny = (ship.y - rock.y) / (dist(ship.x, ship.y, rock.x, rock.y) || 1);
        ship.x = rock.x + nx * (rock.r + ship.radius + 2);
        ship.y = rock.y + ny * (rock.r + ship.radius + 2);
        ship.vx = nx * 160;
        ship.vy = ny * 160;
        events |= damage(VITALS.asteroidDamage, 'asteroid impact');
      }
    }

    // Drones hunt the ship inside their range and ram it.
    for (let d = state.drones.length - 1; d >= 0; d -= 1) {
      const drone = state.drones[d];
      const dx = ship.x - drone.x;
      const dy = ship.y - drone.y;
      const dd = Math.hypot(dx, dy) || 1;
      if (dd < 620) {
        drone.vx += (dx / dd) * 190 * dt;
        drone.vy += (dy / dd) * 190 * dt;
      }
      const damp = Math.exp(-0.6 * dt);
      drone.vx *= damp;
      drone.vy *= damp;
      const speed = Math.hypot(drone.vx, drone.vy);
      if (speed > 210) {
        drone.vx = (drone.vx / speed) * 210;
        drone.vy = (drone.vy / speed) * 210;
      }
      drone.x += drone.vx * dt;
      drone.y += drone.vy * dt;
      drone.angle = Math.atan2(drone.vy, drone.vx);
      if (drone.hitTimer > 0) drone.hitTimer -= dt;
      if (dd < ship.radius + 14 && drone.hitTimer <= 0) {
        drone.hitTimer = 1.5;
        drone.vx = (-dx / dd) * 200;
        drone.vy = (-dy / dd) * 200;
        events |= damage(VITALS.droneDamage, 'pirate drone ram');
      }
    }

    // Particles and floating texts age out.
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) state.particles.splice(i, 1);
    }
    for (let i = state.texts.length - 1; i >= 0; i -= 1) {
      const t = state.texts[i];
      t.y -= 22 * dt;
      t.life -= dt;
      if (t.life <= 0) state.texts.splice(i, 1);
    }
    return events;
  }

  reset();
  return { state, reset, step, stationPosition, currentSystem, nearestPlanet };
}
