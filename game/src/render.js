// The renderer: everything the player sees, painted on one canvas. It owns no rules: it
// reads the world's state and draws the star, the planets on their orbits, the ship, the
// hazards, the HUD (fuel, hull, ore, data, relics, score, time, system), the discovery log,
// the star map, and the title, pause, game-over and victory screens. The logical playfield
// is 1280x720; the canvas scales it to the window.

import { FIELD, PALETTE, PLANET_KINDS, RELIC_TOTAL, SHIP, VITALS, FONT } from './config.js';
import { planetPosition } from './galaxy.js';
import { createRandom } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_MAP = 'map';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_WON = 'won';

const TAU = Math.PI * 2;

function fmtTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function wrapText(text, maxChars) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && (line + ' ' + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

function bar(ctx, x, y, w, h, frac, colour, label, value) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = colour;
  ctx.fillRect(x + 1, y + 1, Math.max(0, (w - 2) * Math.min(1, Math.max(0, frac))), h - 2);
  ctx.fillStyle = PALETTE.text;
  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${label} ${value}`, x + 6, y + h / 2 + 0.5);
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let viewW = FIELD.width;
  let viewH = FIELD.height;
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let camX = 0;
  let camY = 0;

  // Whether the title screen is up: planet and station labels stay off it so its own
  // text is never overlapped.
  let hideLabels = false;

  /** Wrap a log line at word boundaries so it fits the log panel. */
  const skyRandom = createRandom(20261204);
  const skyStars = [];
  for (let i = 0; i < 420; i += 1) {
    const angle = skyRandom() * TAU;
    const radius = Math.sqrt(skyRandom()) * 2600;
    skyStars.push({
      x: Math.cos(angle) * radius, y: Math.sin(angle) * radius,
      r: 0.6 + skyRandom() * 1.7, tw: skyRandom() * TAU,
      colour: skyRandom() < 0.7 ? '#ffffff' : skyRandom() < 0.5 ? '#ffd166' : '#7dd3fc',
    });
  }
  const nebulae = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = skyRandom() * TAU;
    const radius = 500 + skyRandom() * 1600;
    nebulae.push({
      x: Math.cos(angle) * radius, y: Math.sin(angle) * radius,
      r: 260 + skyRandom() * 320,
      colour: ['rgba(76,201,240,0.05)', 'rgba(192,132,252,0.05)', 'rgba(61,220,151,0.045)'][i % 3],
    });
  }

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    viewW = canvas.clientWidth || FIELD.width;
    viewH = canvas.clientHeight || FIELD.height;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = Math.min(viewW / FIELD.width, viewH / FIELD.height);
    offsetX = (viewW - FIELD.width * scale) / 2;
    offsetY = (viewH - FIELD.height * scale) / 2;
  }
  window.addEventListener('resize', resize);
  resize();

  function toScreen(wx, wy) {
    return {
      x: offsetX + (wx - camX) * scale + (FIELD.width * scale) / 2,
      y: offsetY + (wy - camY) * scale + (FIELD.height * scale) / 2,
    };
  }

  function toWorld(sx, sy) {
    return {
      x: camX + (sx - offsetX - (FIELD.width * scale) / 2) / scale,
      y: camY + (sy - offsetY - (FIELD.height * scale) / 2) / scale,
    };
  }

  /** Planet surface detail, rolled once from the planet's own seed and kept on the planet. */
  function planetSpots(planet) {
    if (planet._spots) return planet._spots;
    const random = createRandom(planet.detailSeed ^ 0x9e3779b9);
    const spots = [];
    const count = planet.kind === 'gas' ? 0 : 5 + Math.floor(random() * 4);
    for (let i = 0; i < count; i += 1) {
      spots.push({
        dx: (random() - 0.5) * 1.1, dy: (random() - 0.5) * 1.1,
        r: 0.08 + random() * 0.16, shade: random() < 0.5,
      });
    }
    planet._spots = spots;
    return spots;
  }

  function drawStar(system, elapsed) {
    const p = toScreen(0, 0);
    const r = system.starSize * scale;
    const glow = ctx.createRadialGradient(p.x, p.y, r * 0.2, p.x, p.y, r * 4.2);
    glow.addColorStop(0, system.starColour);
    glow.addColorStop(0.25, system.starColour + '55');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 4.2, 0, TAU);
    ctx.fill();
    const body = ctx.createRadialGradient(p.x - r * 0.25, p.y - r * 0.25, r * 0.1, p.x, p.y, r);
    body.addColorStop(0, '#fffbe8');
    body.addColorStop(0.55, system.starColour);
    body.addColorStop(1, '#ff9e5e');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
    // Slow corona flicker.
    ctx.strokeStyle = `rgba(255, 220, 140, ${0.25 + 0.12 * Math.sin(elapsed * 1.7)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 1.25, 0, TAU);
    ctx.stroke();
  }

  function drawPlanet(planet, elapsed, state) {
    const pos = planetPosition(planet, state.systemElapsed);
    const p = toScreen(pos.x, pos.y);
    const r = Math.max(3, planet.size * scale);
    // Orbit ring.
    ctx.strokeStyle = 'rgba(147,163,189,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(toScreen(0, 0).x, toScreen(0, 0).y, planet.orbit * scale, 0, TAU);
    ctx.stroke();
    // Atmosphere for the wet and gassy kinds.
    if (planet.kind === 'ocean' || planet.kind === 'verdant' || planet.kind === 'gas' || planet.kind === 'ice') {
      ctx.strokeStyle = planet.kind === 'gas' ? 'rgba(201,168,106,0.5)' : 'rgba(125,211,252,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 3, 0, TAU);
      ctx.stroke();
    }
    // Body, lit from the star (the light comes from the centre of the screen).
    const lightAngle = Math.atan2(-pos.y, -pos.x);
    const lx = p.x + Math.cos(lightAngle) * r * 0.35;
    const ly = p.y + Math.sin(lightAngle) * r * 0.35;
    const body = ctx.createRadialGradient(lx, ly, r * 0.1, p.x, p.y, r);
    body.addColorStop(0, planet.colour);
    body.addColorStop(1, '#0a0f1e');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
    // Surface spots and gas bands.
    if (planet.kind === 'gas') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      for (let i = -2; i <= 2; i += 1) ctx.fillRect(p.x - r, p.y + i * r * 0.42 - r * 0.1, r * 2, r * 0.2);
      ctx.restore();
      // Ring.
      ctx.strokeStyle = 'rgba(220,190,130,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * 1.7, r * 0.45, -0.35, 0, TAU);
      ctx.stroke();
    } else {
      for (const spot of planetSpots(planet)) {
        ctx.fillStyle = spot.shade ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.13)';
        ctx.beginPath();
        ctx.arc(p.x + spot.dx * r, p.y + spot.dy * r, spot.r * r, 0, TAU);
        ctx.fill();
      }
    }
    // Label: name, and whether it is charted. The title screen keeps its own text clear.
    const near = Math.hypot(state.ship.x - pos.x, state.ship.y - pos.y) < 520;
    if (!hideLabels && (near || planet.scanned)) {
      ctx.font = `${planet.scanned ? '11' : 'bold 12'}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = planet.scanned ? PALETTE.muted : PALETTE.text;
      ctx.fillText(planet.scanned ? `${planet.name} ✓` : planet.name, p.x, p.y - r - 6);
      if (!planet.scanned && near) {
        ctx.font = `11px ${FONT}`;
        ctx.fillStyle = PALETTE.accent;
        ctx.fillText(PLANET_KINDS[planet.kind].label, p.x, p.y - r - 20);
      }
    }
    return { x: pos.x, y: pos.y };
  }

  function drawStation(world, state) {
    if (state.systemIndex !== 0) return;
    const pos = world.stationPosition();
    const p = toScreen(pos.x, pos.y);
    const blink = (state.elapsed % 1.2) < 0.6;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(state.stationAngle * 0.4);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(-26 * scale, -4 * scale, 52 * scale, 8 * scale);
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(0, 0, 10 * scale, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(0, 0, 5 * scale, 0, TAU);
    ctx.fill();
    if (blink) {
      ctx.fillStyle = '#ff5964';
      ctx.beginPath();
      ctx.arc(16 * scale, -8 * scale, 2.5 * scale, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    if (!hideLabels) {
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = PALETTE.text;
      ctx.fillText('HEARTHGATE STATION', p.x, p.y - 20 * scale);
    }
  }

  function drawGate(state) {
    const gate = state.gate;
    const p = toScreen(gate.x, gate.y);
    const r = 34 * scale;
    const pulse = 0.6 + 0.25 * Math.sin(state.elapsed * 2.4);
    ctx.strokeStyle = `rgba(76,201,240,${pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, state.elapsed * 0.8, state.elapsed * 0.8 + Math.PI * 1.4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(76,201,240,0.35)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.7, -state.elapsed * 0.6, -state.elapsed * 0.6 + Math.PI * 1.2);
    ctx.stroke();
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#4cc9f0';
    const target = state.galaxy.systems[gate.target];
    ctx.fillText(`WARP GATE → ${target.name.toUpperCase()}`, p.x, p.y - r - 8);
  }

  function drawAsteroids(state) {
    for (const rock of state.asteroids) {
      const p = toScreen(rock.x, rock.y);
      const r = rock.r * scale;
      if (p.x < -60 || p.x > viewW + 60 || p.y < -60 || p.y > viewH + 60) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rock.rot);
      ctx.fillStyle = '#6b5d4f';
      ctx.beginPath();
      for (let i = 0; i < rock.verts.length; i += 1) {
        const a = (i / rock.verts.length) * TAU;
        const rr = r * rock.verts[i];
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawDrones(state) {
    for (const drone of state.drones) {
      const p = toScreen(drone.x, drone.y);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(drone.angle);
      ctx.fillStyle = '#ff5964';
      ctx.beginPath();
      ctx.moveTo(14 * scale, 0);
      ctx.lineTo(-10 * scale, -9 * scale);
      ctx.lineTo(-5 * scale, 0);
      ctx.lineTo(-10 * scale, 9 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.font = `10px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff5964';
      ctx.fillText('PIRATE', p.x, p.y - 16 * scale);
    }
  }

  function drawShip(state) {
    const ship = state.ship;
    const p = toScreen(ship.x, ship.y);
    const r = ship.radius * scale;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ship.angle);
    // Engine flame.
    if (ship.thrusting) {
      const flick = 0.8 + Math.random() * 0.5;
      ctx.fillStyle = PALETTE.flame;
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, -r * 0.45);
      ctx.lineTo(-r * (1.5 * flick), 0);
      ctx.lineTo(-r * 0.7, r * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    // Hull: a dart with swept wings.
    ctx.fillStyle = PALETTE.ship;
    ctx.beginPath();
    ctx.moveTo(r * 1.3, 0);
    ctx.lineTo(-r * 0.8, -r * 0.85);
    ctx.lineTo(-r * 0.4, 0);
    ctx.lineTo(-r * 0.8, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(r * 0.35, 0, r * 0.28, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Invulnerability shimmer.
    if (ship.invulnerable > 0 && Math.floor(state.elapsed * 10) % 2 === 0) {
      ctx.strokeStyle = 'rgba(125,211,252,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 6, 0, TAU);
      ctx.stroke();
    }
  }

  function drawParticles(state) {
    for (const pt of state.particles) {
      const p = toScreen(pt.x, pt.y);
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.colour;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pt.size * scale, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawBolts(state) {
    ctx.fillStyle = '#ffe66d';
    for (const bolt of state.bolts) {
      const p = toScreen(bolt.x, bolt.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5 * scale, 0, TAU);
      ctx.fill();
    }
  }

  function drawTexts(state) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const t of state.texts) {
      const p = toScreen(t.x, t.y);
      ctx.font = `bold 15px ${FONT}`;
      ctx.fillStyle = t.colour;
      ctx.globalAlpha = Math.min(1, t.life);
      ctx.fillText(t.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawObjectiveArrow(world, state) {
    // Point at the nearest unscanned planet, else the warp gate.
    let target = null;
    let label = '';
    const found = world.nearestPlanet(Infinity);
    if (found && !found.planet.scanned) {
      target = found.pos;
      label = found.planet.name;
    } else if (state.relics.length >= RELIC_TOTAL && state.systemIndex !== 0) {
      target = { x: state.gate.x, y: state.gate.y };
      label = 'Warp gate — home';
    } else if (state.navTarget) {
      const pos = planetPosition(state.navTarget, state.systemElapsed);
      target = pos;
      label = state.navTarget.name;
    } else {
      target = { x: state.gate.x, y: state.gate.y };
      label = `Warp gate → ${state.galaxy.systems[state.jumpTarget].name}`;
    }
    const dx = target.x - state.ship.x;
    const dy = target.y - state.ship.y;
    const d = Math.hypot(dx, dy);
    const onScreen = Math.abs(dx) * scale < FIELD.width * scale * 0.45 && Math.abs(dy) * scale < FIELD.height * scale * 0.45;
    if (onScreen || d < 40) return;
    const angle = Math.atan2(dy, dx);
    const cx = viewW / 2 + Math.cos(angle) * (Math.min(viewW, viewH) * 0.42);
    const cy = viewH / 2 + Math.sin(angle) * (Math.min(viewW, viewH) * 0.42);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = PALETTE.accent;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -8);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.accent;
    ctx.fillText(`${label} · ${Math.round(d)}`, cx, cy + 20);
  }

  function drawHud(world, state) {
    const system = world.currentSystem();
    // Top bar.
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(0, 0, viewW, 54);
    ctx.strokeStyle = PALETTE.panelBorder;
    ctx.beginPath();
    ctx.moveTo(0, 54.5);
    ctx.lineTo(viewW, 54.5);
    ctx.stroke();
    const fuelLow = state.fuel <= VITALS.lowFuel;
    const fuelColour = fuelLow && Math.floor(state.elapsed * 4) % 2 === 0 ? PALETTE.danger : PALETTE.fuel;
    bar(ctx, 14, 12, 190, 16, state.fuel / VITALS.fuelMax, fuelColour, 'FUEL', Math.round(state.fuel));
    bar(ctx, 14, 32, 190, 16, state.hull / VITALS.hullMax, PALETTE.hull, 'HULL', Math.round(state.hull));
    ctx.font = `bold 15px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(`◈ ${system.name}`, 220, 21);
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    const objective = state.relics.length >= RELIC_TOTAL
      ? 'All relics found — dock at Hearthgate Station'
      : `Relics ${state.relics.length}/${RELIC_TOTAL} — chart ${system.planets.filter((p) => !p.scanned).length} world${system.planets.filter((p) => !p.scanned).length === 1 ? '' : 's'} here`;
    ctx.fillText(objective, 220, 41);
    ctx.textAlign = 'right';
    ctx.font = `bold 15px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    ctx.fillText(`SCORE ${state.score}`, viewW - 14, 16);
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = PALETTE.ore;
    ctx.fillText(`ORE ${state.ore}   `, viewW - 14, 38);
    const oreW = ctx.measureText(`ORE ${state.ore}   `).width;
    ctx.fillStyle = PALETTE.data;
    ctx.fillText(`DATA ${state.data}   `, viewW - 14 - oreW, 38);
    const dataW = ctx.measureText(`DATA ${state.data}   `).width;
    ctx.fillStyle = PALETTE.relic;
    ctx.fillText(`✦ ${state.relics.length}/${RELIC_TOTAL}   `, viewW - 14 - oreW - dataW, 38);
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(fmtTime(state.elapsed), viewW - 14 - oreW - dataW - ctx.measureText(`✦ ${state.relics.length}/${RELIC_TOTAL}   `).width, 38);

    // Discovery log, right side: the newest entries, wrapped to fit the panel.
    const wrapped = [];
    for (let i = state.log.length - 1; i >= 0 && wrapped.length < 6; i -= 1) {
      const entry = state.log[i];
      const lines = wrapText(`${fmtTime(entry.t)}  ${entry.text}`, 46);
      wrapped.unshift(...lines);
    }
    const logLines = wrapped.slice(-6);
    const logW = 320;
    const logH = 24 + logLines.length * 17;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(viewW - logW - 12, 66, logW, logH);
    ctx.strokeStyle = PALETTE.panelBorder;
    ctx.strokeRect(viewW - logW - 12, 66, logW, logH);
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.log;
    ctx.fillText('— SHIP LOG —', viewW - logW, 80);
    ctx.font = `12px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    logLines.forEach((line, i) => {
      ctx.fillText(line, viewW - logW, 100 + i * 17);
    });

    // Context hint, bottom left.
    let hint = 'WASD / arrows fly · SPACE fire · E interact · J jump · M star map';
    const found = world.nearestPlanet(VITALS.scanRange);
    if (found && !found.planet.scanned) hint = `E — Scan ${found.planet.name} (${PLANET_KINDS[found.planet.kind].label})`;
    else if (state.systemIndex === 0) {
      const station = world.stationPosition();
      if (Math.hypot(state.ship.x - station.x, state.ship.y - station.y) < VITALS.dockRange + 30) {
        hint = state.relics.length >= RELIC_TOTAL ? 'E — Dock at Hearthgate: bring the relics home!' : 'E — Dock at Hearthgate: refuel + repair';
      }
    }
    if (!found && Math.hypot(state.ship.x - state.gate.x, state.ship.y - state.gate.y) < VITALS.gateRange + 60) {
      hint = `J — Jump to ${state.galaxy.systems[state.jumpTarget].name} (${SHIP.jumpFuel} fuel) · C retunes the gate`;
    }
    ctx.font = `13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const hintW = ctx.measureText(hint).width + 20;
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(12, viewH - 36, hintW, 24);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillText(hint, 22, viewH - 24);

    // Flare warning banner.
    if (state.flareWarning > 0) {
      const flash = Math.floor(state.elapsed * 6) % 2 === 0;
      ctx.font = `bold 20px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = flash ? PALETTE.danger : '#ffb3b8';
      ctx.fillText('⚠ SOLAR FLARE INCOMING — MOVE AWAY FROM THE STAR ⚠', viewW / 2, 84);
    }
    // Stranded countdown.
    if (state.strandedTimer > 0) {
      ctx.font = `bold 20px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = PALETTE.danger;
      ctx.fillText(`EMERGENCY POWER — ${Math.ceil(state.strandedTimer)}s BEFORE YOU ARE ADRIFT`, viewW / 2, viewH - 64);
    }
    // Solar scoop note.
    if (state.scoopActive) {
      ctx.font = `bold 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = PALETTE.fuel;
      ctx.fillText('SOLAR SCOOP — refuelling…', viewW / 2, viewH - 64);
    }
  }

  /** Galaxy-map layout in screen space: node positions for hit-testing clicks. */
  function mapLayout() {
    const mapW = 880;
    const mapH = 480;
    const ox = (viewW - mapW) / 2;
    const oy = (viewH - mapH) / 2 - 10;
    const sx = mapW / 1280;
    const sy = mapH / 720;
    return { ox, oy, sx, sy, mapW, mapH };
  }

  function drawMap(world, state) {
    const { ox, oy, sx, sy, mapW, mapH } = mapLayout();
    ctx.fillStyle = 'rgba(3, 5, 12, 0.88)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.fillStyle = PALETTE.panel;
    ctx.fillRect(ox, oy, mapW, mapH);
    ctx.strokeStyle = PALETTE.panelBorder;
    ctx.strokeRect(ox, oy, mapW, mapH);
    ctx.font = `bold 20px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('STAR MAP — THE VERDANT REACH SECTOR', viewW / 2, oy + 34);
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('Click a system on a lane to retune the warp gate · J jumps · M closes the map', viewW / 2, oy + 56);
    const systems = state.galaxy.systems;
    const node = (s) => ({ x: ox + s.map.x * sx, y: oy + 70 + s.map.y * sy * 0.85 });
    // Lanes.
    ctx.strokeStyle = 'rgba(76,201,240,0.4)';
    ctx.lineWidth = 1.5;
    for (const s of systems) {
      for (const lane of s.lanes) {
        if (lane <= s.index) continue;
        const a = node(s);
        const b = node(systems[lane]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    // Nodes.
    for (const s of systems) {
      const p = node(s);
      const isCurrent = s.index === state.systemIndex;
      const isTarget = s.index === state.jumpTarget;
      const relicsHere = s.planets.filter((pl) => pl.relic).length;
      const relicsFound = s.planets.filter((pl) => pl.relic && state.relics.includes(pl.relic)).length;
      ctx.fillStyle = s.starColour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isCurrent ? 11 : 8, 0, TAU);
      ctx.fill();
      if (isCurrent) {
        ctx.strokeStyle = PALETTE.text;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 16, 0, TAU);
        ctx.stroke();
      }
      if (isTarget) {
        ctx.strokeStyle = '#4cc9f0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 21, 0, TAU);
        ctx.stroke();
      }
      ctx.font = `${isCurrent ? 'bold 14' : '13'}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = isCurrent ? PALETTE.text : PALETTE.muted;
      ctx.fillText(s.name, p.x, p.y + 30);
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = s.visited ? PALETTE.muted : '#5b6b85';
      const status = s.visited
        ? (relicsHere > 0 ? `✦ ${relicsFound}/${relicsHere} relic${relicsHere > 1 ? 's' : ''} · ${s.planets.filter((pl) => pl.scanned).length}/${s.planets.length} charted` : `${s.planets.filter((pl) => pl.scanned).length}/${s.planets.length} charted`)
        : 'uncharted';
      ctx.fillText(status, p.x, p.y + 46);
    }
    ctx.font = `13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('White ring: you are here · Cyan ring: warp gate target · ✦ marks a relic world', viewW / 2, oy + mapH - 16);
  }

  /** Which system node a screen click lands on, or null (map screen only). */
  function hitMapSystem(sx, sy, state) {
    const { ox, oy, sx: kx, sy: ky } = mapLayout();
    for (const s of state.galaxy.systems) {
      const x = ox + s.map.x * kx;
      const y = oy + 70 + s.map.y * ky * 0.85;
      if (Math.hypot(sx - x, sy - y) < 24) return s.index;
    }
    return null;
  }

  function overlay(title, lines, accent) {
    ctx.fillStyle = 'rgba(3, 5, 12, 0.78)';
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent || PALETTE.text;
    ctx.font = `bold 44px ${FONT}`;
    ctx.fillText(title, viewW / 2, viewH / 2 - 120);
    ctx.font = `16px ${FONT}`;
    ctx.fillStyle = PALETTE.text;
    lines.forEach((line, i) => {
      ctx.fillText(line, viewW / 2, viewH / 2 - 58 + i * 28);
    });
  }

  function draw(world, screen, best, opts) {
    const state = world.state;
    resize();
    hideLabels = screen === SCREEN_TITLE;
    camX = state.ship.x;
    camY = state.ship.y;
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, viewW, viewH);
    const system = world.currentSystem();

    if (screen === SCREEN_TITLE) {
      // Title over a slow drift through the home system.
      camX = 300 + Math.sin(state.elapsed * 0.05) * 120;
      camY = 100 + Math.cos(state.elapsed * 0.04) * 80;
    }

    // Sky.
    for (const neb of nebulae) {
      const p = toScreen(neb.x, neb.y);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, neb.r * scale);
      g.addColorStop(0, neb.colour);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, neb.r * scale, 0, TAU);
      ctx.fill();
    }
    for (const star of skyStars) {
      const p = toScreen(star.x, star.y);
      if (p.x < -10 || p.x > viewW + 10 || p.y < -10 || p.y > viewH + 10) continue;
      const tw = 0.55 + 0.45 * Math.sin(state.elapsed * 1.3 + star.tw);
      ctx.globalAlpha = tw;
      ctx.fillStyle = star.colour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, star.r * scale, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    drawStar(system, state.elapsed);
    for (const planet of state.planets) drawPlanet(planet, state.elapsed, state);
    drawStation(world, state);
    drawGate(state);
    drawAsteroids(state);
    drawDrones(state);
    drawBolts(state);
    drawShip(state);
    drawParticles(state);
    drawTexts(state);

    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED || screen === SCREEN_MAP) {
      drawHud(world, state);
      if (screen === SCREEN_PLAY) drawObjectiveArrow(world, state);
    }
    if (screen === SCREEN_MAP) drawMap(world, state);
    if (screen === SCREEN_PAUSED) {
      overlay('PAUSED', ['The sector waits. Press P or click to keep flying.', `Score ${state.score} · Relics ${state.relics.length}/${RELIC_TOTAL} · ${fmtTime(state.elapsed)}`]);
    }
    if (screen === SCREEN_OVER) {
      overlay('MISSION LOST', [
        state.overReason,
        `Score ${state.score} · Relics ${state.relics.length}/${RELIC_TOTAL} · ${state.scannedCount} worlds charted · ${fmtTime(state.elapsed)}`,
        'Press R or click to fly again.',
      ], PALETTE.danger);
    }
    if (screen === SCREEN_WON) {
      const b = state.winBreakdown || { score: state.score, hullBonus: 0, timeBonus: 0, total: state.score, elapsed: state.elapsed, scanned: state.scannedCount };
      overlay('THE REACH IS CHARTED', [
        'All five relics rest at Hearthgate. The Verdant Reach is yours.',
        `Exploration ${b.score}  +  Hull bonus ${b.hullBonus}  +  Time bonus ${b.timeBonus}`,
        `FINAL SCORE ${b.total}   ·   ${b.scanned} worlds charted   ·   ${fmtTime(b.elapsed)}`,
        best > 0 ? `Best score ${Math.max(best, b.total)}` : 'Press R or click to fly again.',
      ], PALETTE.accent);
    }
    if (screen === SCREEN_TITLE) {
      ctx.fillStyle = 'rgba(3, 5, 12, 0.62)';
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = PALETTE.accent;
      ctx.font = `bold 64px ${FONT}`;
      ctx.fillText('STARDRIFT', viewW / 2, viewH / 2 - 150);
      ctx.fillStyle = PALETTE.text;
      ctx.font = `bold 22px ${FONT}`;
      ctx.fillText('Chart the Verdant Reach', viewW / 2, viewH / 2 - 100);
      ctx.font = `15px ${FONT}`;
      ctx.fillStyle = PALETTE.muted;
      const story = [
        'Seven systems. Five lost relics. One small survey ship, the Stardrift.',
        'Scan every world, mind your fuel, dodge the rocks and the pirates —',
        'and bring the relics home to Hearthgate Station.',
      ];
      story.forEach((line, i) => ctx.fillText(line, viewW / 2, viewH / 2 - 58 + i * 24));
      ctx.font = `bold 15px ${FONT}`;
      ctx.fillStyle = PALETTE.text;
      const controls = [
        'W / ↑ thrust      A D / ← → steer      S brake      SPACE fire',
        'E scan a planet / dock      J jump at the warp gate      C retune the gate',
        'M star map      P pause      N mute',
      ];
      controls.forEach((line, i) => ctx.fillText(line, viewW / 2, viewH / 2 + 34 + i * 24));
      if (best > 0) {
        ctx.fillStyle = PALETTE.accent;
        ctx.font = `bold 15px ${FONT}`;
        ctx.fillText(`Best score ${best}`, viewW / 2, viewH / 2 + 122);
      }
      const pulse = 0.6 + 0.4 * Math.sin(state.elapsed * 3);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold 18px ${FONT}`;
      ctx.fillText('PRESS SPACE OR CLICK TO LAUNCH', viewW / 2, viewH / 2 + 158);
      ctx.globalAlpha = 1;
    }
    if (opts && opts.muted) {
      ctx.font = `12px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText('MUTED (N)', viewW - 12, viewH - 12);
    }
  }

  return { draw, toWorld, toScreen, hitMapSystem };
}
