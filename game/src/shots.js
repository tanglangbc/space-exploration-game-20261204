// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules forward
// from a fresh world, steered by an autopilot, so the frame is what a short game really looks
// like and the same seed always gives the same frame. The careful pilot heads for the nearest
// uncharted planet, scans it, then moves on; the reckless one (the end scene) burns straight
// at the star and ignores the rocks, as a hurried player is caught out.

import { RELIC_TOTAL, STEP, VITALS } from './config.js';
import { planetPosition } from './galaxy.js';
import { EVENT_OVER, EVENT_WON } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WON } from './render.js';

const START_SECONDS = 6;
const PLAY_SECONDS = 56;
const END_LIMIT_SECONDS = 420;

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Steer toward a point: turn the nose to it, thrust when lined up, brake when close. */
function steerTo(ship, tx, ty, brakeDist) {
  const dx = tx - ship.x;
  const dy = ty - ship.y;
  const d = Math.hypot(dx, dy);
  const want = Math.atan2(dy, dx);
  const diff = angleDiff(want, ship.angle);
  const turn = diff > 0.18 ? 1 : diff < -0.18 ? -1 : 0;
  const speed = Math.hypot(ship.vx, ship.vy);
  return {
    turn,
    // Coast once up to speed: burning the whole tank to cross a system is a rookie mistake.
    thrust: Math.abs(diff) < 0.5 && d > brakeDist && speed < 230,
    brake: d < brakeDist && speed > 60,
    fire: false,
    interact: false,
    jump: false,
    cycleTarget: false,
  };
}

/** The careful pilot: scan the nearest uncharted world, then fly to the gate and jump on. */
export function carefulPilot(world) {
  const state = world.state;
  const ship = state.ship;
  // Scan when a planet is in range.
  const found = world.nearestPlanet(VITALS.scanRange);
  if (found && !found.planet.scanned) {
    return { turn: 0, thrust: false, brake: true, fire: false, interact: true, jump: false, cycleTarget: false };
  }
  // Find the nearest uncharted planet and fly to it. Low on fuel, a gas giant, ice world
  // or ocean world comes first: those are the ones that refuel a ship.
  const fuelKinds = new Set(['gas', 'ice', 'ocean']);
  const thirsty = state.fuel < 40;
  let target = null;
  let bestD = Infinity;
  for (const planet of state.planets) {
    if (planet.scanned) continue;
    if (thirsty && !fuelKinds.has(planet.kind)) continue;
    const pos = planetPosition(planet, state.systemElapsed);
    const d = Math.hypot(pos.x - ship.x, pos.y - ship.y);
    if (d < bestD) {
      bestD = d;
      target = pos;
    }
  }
  if (!target && thirsty) {
    // No fuel world left here: take whatever is nearest and move on.
    for (const planet of state.planets) {
      if (planet.scanned) continue;
      const pos = planetPosition(planet, state.systemElapsed);
      const d = Math.hypot(pos.x - ship.x, pos.y - ship.y);
      if (d < bestD) {
        bestD = d;
        target = pos;
      }
    }
  }
  if (target) return steerTo(ship, target.x, target.y, 60);
  // Nothing left to chart here. Jump on — but only to a system with uncharted worlds,
  // retuning the gate through the lanes until one qualifies. With all five relics, head
  // home instead: the lowest lane index is the way back to Hearth. Nowhere left to go:
  // hold position and wait.
  const system = state.galaxy.systems[state.systemIndex];
  const hasUnscanned = (idx) => state.galaxy.systems[idx].planets.some((p) => !p.scanned);
  if (state.relics.length >= RELIC_TOTAL) {
    if (state.systemIndex === 0) {
      // All relics aboard: fly to Hearthgate and dock to win.
      const station = world.stationPosition();
      const stationD = Math.hypot(station.x - ship.x, station.y - ship.y);
      if (stationD < VITALS.dockRange) {
        return { turn: 0, thrust: false, brake: true, fire: false, interact: true, jump: false, cycleTarget: false };
      }
      return steerTo(ship, station.x, station.y, 60);
    }
    const homeLane = Math.min(...system.lanes);
    if (state.jumpTarget !== homeLane) return { turn: 0, thrust: false, brake: true, fire: false, interact: false, jump: false, cycleTarget: true };
  } else if (!hasUnscanned(state.jumpTarget)) {
    const better = system.lanes.find((l) => hasUnscanned(l));
    if (better !== undefined && better !== state.jumpTarget) {
      return { turn: 0, thrust: false, brake: true, fire: false, interact: false, jump: false, cycleTarget: true };
    }
    if (better === undefined) {
      return { turn: 0, thrust: false, brake: true, fire: false, interact: false, jump: false, cycleTarget: false };
    }
  }
  const gateD = Math.hypot(state.gate.x - ship.x, state.gate.y - ship.y);
  if (gateD < VITALS.gateRange) {
    return { turn: 0, thrust: false, brake: true, fire: false, interact: false, jump: true, cycleTarget: false };
  }
  return steerTo(ship, state.gate.x, state.gate.y, 80);
}

/** The reckless pilot: full burn at the star, never braking, never turning away. */
export function recklessPilot(world) {
  const ship = world.state.ship;
  return steerTo(ship, 0, 0, 0);
}

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and return the
 * screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'end') {
    for (let i = 0; i < START_SECONDS / STEP; i += 1) {
      world.step(STEP, { turn: 0, thrust: false, brake: false, fire: false, interact: false, jump: false, cycleTarget: false });
    }
    return { screen: SCREEN_TITLE, best: 0 };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  let events = 0;
  for (let i = 0; i < limit / STEP; i += 1) {
    // The end scene's pilot charts a world or two first, then flies like a hurried
    // player: straight at the star, never braking, until the sector catches it.
    const controls = name === 'end'
      ? (world.state.elapsed > 25 ? recklessPilot(world) : carefulPilot(world))
      : carefulPilot(world);
    events = world.step(STEP, controls);
    if (events & (EVENT_OVER | EVENT_WON)) break;
  }
  if (world.state.won) return { screen: SCREEN_WON, best: world.state.score };
  if (world.state.over) return { screen: SCREEN_OVER, best: world.state.score };
  return { screen: SCREEN_PLAY, best: world.state.score };
}
