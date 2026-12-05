// Synthesised sound: no audio files, just the Web Audio API. Every sound is a short
// oscillator or noise burst, so the game ships no assets and plays offline. The context is
// created on the first user gesture (browsers block audio before one); M (or N) mutes.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let thrustNode = null;

  function ensure() {
    if (ctx) return true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type, vol, slideTo) {
    if (!ensure() || muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + dur);
    gain.gain.setValueAtTime(vol || 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function noise(dur, vol, lowpass) {
    if (!ensure() || muted) return;
    const now = ctx.currentTime;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass || 1200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol || 0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
  }

  return {
    /** Call on any user gesture so later sounds are allowed to play. */
    unlock() {
      ensure();
      if (ctx && ctx.state === 'suspended') ctx.resume();
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    isMuted() {
      return muted;
    },
    click() {
      tone(660, 0.07, 'triangle', 0.15);
    },
    scan() {
      tone(880, 0.12, 'sine', 0.2, 1760);
      setTimeout(() => tone(1320, 0.18, 'sine', 0.15), 110);
    },
    relic() {
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.2), i * 110));
    },
    shoot() {
      tone(920, 0.09, 'square', 0.1, 320);
    },
    explosion() {
      noise(0.35, 0.3, 900);
    },
    hit() {
      noise(0.2, 0.3, 500);
      tone(140, 0.2, 'sawtooth', 0.2, 60);
    },
    jump() {
      tone(220, 0.5, 'sine', 0.22, 1760);
      noise(0.4, 0.12, 3000);
    },
    dock() {
      [392, 523, 659].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.18), i * 100));
    },
    flare() {
      tone(180, 0.5, 'sawtooth', 0.14, 90);
    },
    win() {
      [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.2), i * 130));
    },
    lose() {
      [392, 330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'sine', 0.18), i * 160));
    },
    /** A soft looping thruster hum while the engine burns; call every frame with thrusting. */
    thrust(on) {
      if (!ensure()) return;
      if (on && !muted && !thrustNode) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = 55;
        gain.gain.value = 0.05;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 300;
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        osc.start();
        thrustNode = { osc, gain };
      } else if (!on && thrustNode) {
        try {
          thrustNode.osc.stop();
        } catch {
          // Already stopped: nothing to do.
        }
        thrustNode = null;
      }
    },
  };
}
