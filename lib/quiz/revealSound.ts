/**
 * The reveal's optional sound, synthesised with the Web Audio API (no
 * audio files): a snare-style drum roll that speeds up and swells, then a
 * closing hit (a low drum and a burst of noise).
 *
 * Nothing here creates an AudioContext: useQuizSound does that, and only
 * after the user taps (browsers block audio before a gesture).
 */

/** Short bursts of white noise, shared by every hit. */
function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // A fixed pseudo-random sequence (xorshift), so every roll sounds the same.
  let seed = 0x2545f491;
  for (let i = 0; i < data.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    data[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
  }
  return buffer;
}

function snare(ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, at: number, level: number) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 1800;
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.07);
  source.connect(filter).connect(gain).connect(out);
  source.start(at);
  source.stop(at + 0.08);
}

/** The times of the roll's hits: from about 11 a second to about 25, over `seconds`. */
export function drumRollTimes(seconds: number): number[] {
  const times: number[] = [];
  let t = 0;
  while (t < seconds) {
    times.push(t);
    t += 0.09 - 0.05 * (t / seconds);
  }
  return times;
}

export interface Playback {
  /** Stops at once (skip, unmount). Safe to call more than once. */
  stop(): void;
}

/**
 * Plays the roll for `rollSeconds`, then the closing hit, starting now.
 * Returns a handle to stop it.
 */
export function playDrumRoll(ctx: BaseAudioContext, rollSeconds: number): Playback {
  const master = ctx.createGain();
  master.gain.value = 0.35;
  master.connect(ctx.destination);

  const now = ctx.currentTime + 0.02;
  const buffer = noiseBuffer(ctx, 0.1);
  for (const t of drumRollTimes(rollSeconds)) {
    // Swells from quiet to loud.
    snare(ctx, master, buffer, now + t, 0.15 + 0.45 * (t / rollSeconds));
  }

  // The closing hit: a low drum (pitch falling) under a long noise burst.
  const hitAt = now + rollSeconds;
  const drum = ctx.createOscillator();
  drum.type = "sine";
  drum.frequency.setValueAtTime(150, hitAt);
  drum.frequency.exponentialRampToValueAtTime(45, hitAt + 0.35);
  const drumGain = ctx.createGain();
  drumGain.gain.setValueAtTime(0.9, hitAt);
  drumGain.gain.exponentialRampToValueAtTime(0.001, hitAt + 0.5);
  drum.connect(drumGain).connect(master);
  drum.start(hitAt);
  drum.stop(hitAt + 0.55);

  const crash = ctx.createBufferSource();
  crash.buffer = noiseBuffer(ctx, 0.6);
  const crashFilter = ctx.createBiquadFilter();
  crashFilter.type = "highpass";
  crashFilter.frequency.value = 3000;
  const crashGain = ctx.createGain();
  crashGain.gain.setValueAtTime(0.5, hitAt);
  crashGain.gain.exponentialRampToValueAtTime(0.001, hitAt + 0.6);
  crash.connect(crashFilter).connect(crashGain).connect(master);
  crash.start(hitAt);
  crash.stop(hitAt + 0.6);

  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      // Silence everything still scheduled.
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(0, ctx.currentTime);
      master.disconnect();
    },
  };
}
