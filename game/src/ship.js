// The survey ship: a dart with inertia. Thrust pushes along its nose, turning swings the
// nose, braking damps the drift. Nothing here knows about screens, scoring or the galaxy:
// it just moves, fires bolts and reports where it is.

import { SHIP, SYSTEM_RADIUS } from './config.js';

export function createShip() {
  return {
    x: 0, y: 0, vx: 0, vy: 0, angle: -Math.PI / 2,
    radius: SHIP.radius, thrusting: false, boltTimer: 0, invulnerable: 0,
  };
}

/** Place the ship somewhere in a system, nose pointing at the star. */
export function placeShip(ship, x, y) {
  ship.x = x;
  ship.y = y;
  ship.vx = 0;
  ship.vy = 0;
  ship.angle = Math.atan2(-y, -x);
  ship.thrusting = false;
  ship.invulnerable = 1.5;
}

/**
 * One fixed step. `controls` is { turn: -1|0|1, thrust, brake, fire }. Returns true when a
 * bolt was fired (the caller spends the cooldown and spawns it).
 */
export function stepShip(ship, dt, controls) {
  ship.angle += controls.turn * SHIP.turnSpeed * dt;
  ship.thrusting = controls.thrust;
  if (controls.thrust) {
    ship.vx += Math.cos(ship.angle) * SHIP.accel * dt;
    ship.vy += Math.sin(ship.angle) * SHIP.accel * dt;
  }
  const damp = Math.exp(-(controls.brake ? SHIP.brakeDamping : SHIP.damping) * dt);
  ship.vx *= damp;
  ship.vy *= damp;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > SHIP.maxSpeed) {
    ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
    ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  // The system's rim is a soft wall: the ship slides along it instead of leaving the map.
  const dist = Math.hypot(ship.x, ship.y);
  if (dist > SYSTEM_RADIUS) {
    const nx = ship.x / dist;
    const ny = ship.y / dist;
    ship.x = nx * SYSTEM_RADIUS;
    ship.y = ny * SYSTEM_RADIUS;
    const outward = ship.vx * nx + ship.vy * ny;
    if (outward > 0) {
      ship.vx -= outward * nx;
      ship.vy -= outward * ny;
    }
  }
  if (ship.boltTimer > 0) ship.boltTimer -= dt;
  if (ship.invulnerable > 0) ship.invulnerable -= dt;
  if (controls.fire && ship.boltTimer <= 0) {
    ship.boltTimer = SHIP.boltCooldown;
    return true;
  }
  return false;
}

/** A bolt's starting state, from the ship's nose. */
export function fireBolt(ship) {
  return {
    x: ship.x + Math.cos(ship.angle) * (ship.radius + 6),
    y: ship.y + Math.sin(ship.angle) * (ship.radius + 6),
    vx: Math.cos(ship.angle) * SHIP.boltSpeed + ship.vx * 0.5,
    vy: Math.sin(ship.angle) * SHIP.boltSpeed + ship.vy * 0.5,
    life: SHIP.boltLife,
  };
}
