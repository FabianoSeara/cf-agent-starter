/**
 * A siren made with the Web Audio API: no sound file to download, nothing to host.
 *
 * Browsers only allow sound after the person has interacted with the page (click, tap, key).
 * If that hasn't happened, `playSiren()` returns false and the UI offers an "enable sound" button.
 */

const PEAK_VOLUME = 0.12; // gentle on purpose: 1.0 would be full volume
const LOW_HZ = 650;
const HIGH_HZ = 1050;
const SWEEP_SECONDS = 0.9; // one low -> high -> low "wail"

let ctx: AudioContext | null = null;
let active: { stop: () => void } | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  return ctx;
}

/** Tries to allow audio. Returns false if the browser still blocks it. */
export async function unlockAudio(): Promise<boolean> {
  const c = context();
  if (!c) return false;
  if (c.state === "suspended") {
    try {
      await c.resume();
    } catch {
      /* blocked */
    }
  }
  return c.state === "running";
}

export function stopSiren(): void {
  active?.stop();
  active = null;
}

/** Plays the siren for `durationMs`. Resolves false if the browser blocked the sound. */
export async function playSiren(durationMs = 6000): Promise<boolean> {
  stopSiren();
  if (!(await unlockAudio())) return false;
  const c = context();
  if (!c) return false;

  const t0 = c.currentTime;
  const seconds = durationMs / 1000;

  const osc = c.createOscillator();
  const filter = c.createBiquadFilter();
  const gain = c.createGain();
  osc.type = "sawtooth";
  filter.type = "lowpass";
  filter.frequency.value = 2200; // softens the harsh edge of a sawtooth wave

  // Fade in and out so it never clicks.
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(PEAK_VOLUME, t0 + 0.05);
  gain.gain.setValueAtTime(PEAK_VOLUME, Math.max(t0 + 0.05, t0 + seconds - 0.15));
  gain.gain.linearRampToValueAtTime(0.0001, t0 + seconds);

  // The wail: sweep between LOW_HZ and HIGH_HZ, over and over.
  osc.frequency.setValueAtTime(LOW_HZ, t0);
  for (let t = 0; t < seconds; t += SWEEP_SECONDS) {
    osc.frequency.linearRampToValueAtTime(HIGH_HZ, t0 + t + SWEEP_SECONDS / 2);
    osc.frequency.linearRampToValueAtTime(LOW_HZ, t0 + t + SWEEP_SECONDS);
  }

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + seconds + 0.05);

  const handle = {
    stop() {
      try {
        const now = c.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.05);
        osc.stop(now + 0.06);
      } catch {
        /* already stopped */
      }
    }
  };
  osc.onended = () => {
    if (active === handle) active = null;
  };
  active = handle;
  return true;
}
