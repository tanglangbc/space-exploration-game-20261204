// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The
// game moves between six screens: title, play, map, paused, game over and victory.
//
// ?seed=N fixes the sector. ?shot=start|play|end (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady for a screenshot.
// window.__stardrift exposes the screen and world for playtests; it is not part of the game.

import { BEST_KEY, STEP, VITALS } from './config.js';
import { createWorld, EVENT_DOCK, EVENT_FLARE, EVENT_HIT, EVENT_JUMP, EVENT_KILL, EVENT_OVER, EVENT_RELIC, EVENT_SCAN, EVENT_SCOOP, EVENT_WON } from './world.js';
import { ACTION_CONFIRM, ACTION_CYCLE, ACTION_INTERACT, ACTION_JUMP, ACTION_MAP, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_MAP, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WON } from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';
import { gatePosition, planetPosition } from './galaxy.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  window.__stardrift = { world, screen: () => scene.screen, seed };
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, scene.best, { muted: false });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let muted = false;
  let accumulator = 0;
  let last = performance.now();
  /** A click asked to scan a planet this frame (the world consumes it in step). */
  let pendingInteract = false;

  window.__stardrift = {
    world,
    screen: () => screen,
    seed,
  };

  // Screen readers (and anyone watching the page's text) hear the screen changes and each hit.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    audio.unlock();
    audio.click();
    world.reset();
    accumulator = 0;
    pendingInteract = false;
    screen = SCREEN_PLAY;
    announce('Playing. Chart the sector, find five relics, bring them home.');
  }

  function endGame(won) {
    screen = won ? SCREEN_WON : SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    if (won) audio.win();
    else audio.lose();
    announce(won ? `Mission complete. Final score ${world.state.score}.` : `Mission lost. Score ${world.state.score}. Best ${best}.`);
  }

  function react(events) {
    if (events & EVENT_SCAN) audio.scan();
    if (events & EVENT_RELIC) audio.relic();
    if (events & EVENT_HIT) audio.hit();
    if (events & EVENT_DOCK) audio.dock();
    if (events & EVENT_JUMP) audio.jump();
    if (events & EVENT_KILL) audio.explosion();
    if (events & EVENT_FLARE) audio.flare();
    if (events & EVENT_SCOOP) audio.scan();
    if (events & EVENT_WON) endGame(true);
    else if (events & EVENT_OVER) endGame(false);
  }

  function retuneGate(index) {
    const state = world.state;
    const system = world.currentSystem();
    if (!system.lanes.includes(index)) return false;
    state.jumpTarget = index;
    const gate = gatePosition(system, state.galaxy.systems[index]);
    state.gate = { x: gate.x, y: gate.y, target: index };
    return true;
  }

  function addLog(text) {
    const log = world.state.log;
    log.push({ t: world.state.elapsed, text });
    if (log.length > 40) log.splice(0, log.length - 40);
  }

  /** A click in play: scan a planet in range, or set it as the navigation target. */
  function handlePlayClick(sx, sy) {
    const w = renderer.toWorld(sx, sy);
    const state = world.state;
    let clicked = null;
    let clickedD = 90;
    for (const planet of state.planets) {
      const pos = planetPosition(planet, state.systemElapsed);
      const d = Math.hypot(w.x - pos.x, w.y - pos.y);
      if (d < clickedD) {
        clickedD = d;
        clicked = planet;
      }
    }
    if (!clicked) return;
    state.navTarget = clicked;
    const found = world.nearestPlanet(VITALS.scanRange);
    if (found && found.planet === clicked && !clicked.scanned) pendingInteract = true;
  }

  function handleClick(sx, sy) {
    audio.unlock();
    if (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_WON) {
      startGame();
      return;
    }
    if (screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
      return;
    }
    if (screen === SCREEN_MAP) {
      const picked = renderer.hitMapSystem(sx, sy, world.state);
      if (picked !== null && retuneGate(picked)) {
        audio.click();
        addLog(`Warp gate retuned to ${world.state.galaxy.systems[picked].name}.`);
      }
      return;
    }
    handlePlayClick(sx, sy);
  }

  function step() {
    const held = input.controls();
    const actions = input.takeActions();
    const click = input.takeClick();
    if (actions & ACTION_MUTE) muted = audio.toggleMute();
    if (click) handleClick(click.x, click.y);

    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_CONFIRM) {
        startGame();
        return;
      }
      // Attract mode: the sector drifts, the ship cannot be hurt.
      world.state.ship.invulnerable = 999;
      world.step(STEP, { turn: 0, thrust: false, brake: false, fire: false, interact: false, jump: false, cycleTarget: false });
      return;
    }
    if (screen === SCREEN_OVER || screen === SCREEN_WON) {
      if (actions & ACTION_CONFIRM) startGame();
      return;
    }
    if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
      return;
    }
    // SCREEN_PLAY and SCREEN_MAP.
    if (actions & ACTION_MAP) {
      screen = screen === SCREEN_MAP ? SCREEN_PLAY : SCREEN_MAP;
      audio.click();
      announce(screen === SCREEN_MAP ? 'Star map.' : 'Playing.');
    } else if (actions & ACTION_PAUSE) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    const controls = {
      turn: held.turn,
      thrust: held.thrust,
      brake: held.brake,
      fire: held.fire || Boolean(actions & ACTION_CONFIRM),
      interact: Boolean(actions & ACTION_INTERACT) || pendingInteract,
      jump: Boolean(actions & ACTION_JUMP),
      cycleTarget: Boolean(actions & ACTION_CYCLE),
    };
    pendingInteract = false;
    const events = world.step(STEP, controls);
    audio.thrust(world.state.ship.thrusting && !world.state.over);
    react(events);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY || screen === SCREEN_MAP) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY || screen === SCREEN_MAP)) {
        step();
        accumulator -= STEP;
      }
    } else {
      // Paused, over and won still need one step per frame, so their keys are read.
      step();
      accumulator = 0;
    }
    renderer.draw(world, screen, best, { muted });
  }

  // Leaving the tab pauses a running game rather than letting the ship drift unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Stardrift. Press Space or click to launch.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
