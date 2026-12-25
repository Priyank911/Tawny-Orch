// Tiny square-wave tunes, made on the spot. No audio files needed.
type Note = [frequency: number, length: number];

const TUNES = {
  click: [[420, 0.03]],
  back: [[300, 0.04]],
  open: [[392, 0.06], [523, 0.08]],
  start: [[392, 0.07], [523, 0.07], [659, 0.07], [784, 0.12]],
  assign: [[523, 0.05], [784, 0.08]],
  done: [[523, 0.09], [659, 0.09], [784, 0.09], [1047, 0.2]],
  badge: [[784, 0.07], [988, 0.07], [1175, 0.07], [1568, 0.18]],
  stuck: [[330, 0.12], [247, 0.2]],
  error: [[196, 0.12], [165, 0.16]]
} satisfies Record<string, Note[]>;
export type Tune = keyof typeof TUNES;

let enabled = true;
let audio: AudioContext | undefined;

export function setSound(on: boolean): void { enabled = on; }

export function play(tune: Tune): void {
  if (!enabled) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    let at = audio.currentTime + 0.01;
    for (const [frequency, length] of TUNES[tune]) {
      const tone = audio.createOscillator(); const volume = audio.createGain();
      tone.type = 'square'; tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.035, at); volume.gain.exponentialRampToValueAtTime(0.0005, at + length);
      tone.connect(volume).connect(audio.destination);
      tone.start(at); tone.stop(at + length + 0.02);
      at += length;
    }
  } catch { /* A PC without speakers still gets its work done. */ }
}
