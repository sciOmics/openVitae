/**
 * Timer cues: short tones (and a vibration where phones support it) for 3-2-1, go, and the end
 * of a timed step. Browsers only allow sound after a tap, so ``unlockSound`` is called from one.
 */

const SOUND_KEY = "openvitae.timer-sound";
let audio: AudioContext | null = null;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    // not remembered; the choice still applies until the page is closed
  }
}

/** Call from a tap, so later cues are allowed to play. */
export function unlockSound(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null; // no Web Audio: cues stay silent
  }
}

const TONES = {
  tick: { hz: 660, seconds: 0.1 },
  go: { hz: 880, seconds: 0.25 },
  end: { hz: 1046, seconds: 0.45 },
};

export function cue(kind: keyof typeof TONES): void {
  if (kind !== "tick") navigator.vibrate?.(kind === "end" ? [200, 100, 200] : 150);
  if (!audio || !soundOn()) return;
  try {
    const { hz, seconds } = TONES[kind];
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0.3, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + seconds);
  } catch {
    // a cue is a nicety; never let it break the timer
  }
}

const VOICE_KEY = "openvitae.bag-voice";

/** Whether bag workouts speak their callouts (the bell and tones follow ``soundOn``). */
export function voiceOn(): boolean {
  try {
    return localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setVoiceOn(on: boolean): void {
  try {
    localStorage.setItem(VOICE_KEY, on ? "on" : "off");
  } catch {
    // not remembered; the choice still applies until the page is closed
  }
}

/** Whether this browser can speak at all. */
export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/**
 * Say ``text`` in the phone's own voice, cutting off anything still being said so callouts
 * never queue up behind each other. Works offline. iPhones only speak after a tap, so call it
 * once from one (``speak("")``) before the timer starts.
 */
export function speak(text: string): void {
  if (!canSpeak() || !voiceOn() || !soundOn()) return;
  try {
    const voice = window.speechSynthesis;
    voice.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.1;
    voice.speak(utterance);
  } catch {
    // speech is a nicety; the callout still shows on screen
  }
}
