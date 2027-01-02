import pickupSound from '../assets/audio/pickup.wav';
import maleCapture from '../assets/audio/male/capture.mp3';
import maleCheck from '../assets/audio/male/check.mp3';
import maleCheckmate from '../assets/audio/male/checkmate.mp3';
import maleStalemate from '../assets/audio/male/stalemate.mp3';
import maleTimeout from '../assets/audio/male/timeout.mp3';
import femaleACapture from '../assets/audio/female-a/capture.mp3';
import femaleACheck from '../assets/audio/female-a/check.mp3';
import femaleACheckmate from '../assets/audio/female-a/checkmate.mp3';
import femaleAStalemate from '../assets/audio/female-a/stalemate.mp3';
import femaleATimeout from '../assets/audio/female-a/timeout.mp3';
import femaleBCapture from '../assets/audio/female-b/capture.mp3';
import femaleBCheck from '../assets/audio/female-b/check.mp3';
import femaleBCheckmate from '../assets/audio/female-b/checkmate.mp3';
import femaleBStalemate from '../assets/audio/female-b/stalemate.mp3';
import femaleBTimeout from '../assets/audio/female-b/timeout.mp3';
import boyCapture from '../assets/audio/boy/capture.mp3';
import boyCheck from '../assets/audio/boy/check.mp3';
import boyCheckmate from '../assets/audio/boy/checkmate.mp3';
import boyStalemate from '../assets/audio/boy/stalemate.mp3';
import boyTimeout from '../assets/audio/boy/timeout.mp3';

export type VoicePack = 'male' | 'female-a' | 'female-b' | 'boy';
export type VoiceKind = 'capture' | 'check' | 'checkmate' | 'stalemate' | 'timeout';

export const VOICE_PACKS: { id: VoicePack; label: string }[] = [
  { id: 'male', label: '播音男声' },
  { id: 'female-a', label: '温柔女声' },
  { id: 'female-b', label: '台湾甜美' },
  { id: 'boy', label: '萌萌男童' },
];

const VOICE_URLS: Record<VoicePack, Record<VoiceKind, string>> = {
  male: { capture: maleCapture, check: maleCheck, checkmate: maleCheckmate, stalemate: maleStalemate, timeout: maleTimeout },
  'female-a': { capture: femaleACapture, check: femaleACheck, checkmate: femaleACheckmate, stalemate: femaleAStalemate, timeout: femaleATimeout },
  'female-b': { capture: femaleBCapture, check: femaleBCheck, checkmate: femaleBCheckmate, stalemate: femaleBStalemate, timeout: femaleBTimeout },
  boy: { capture: boyCapture, check: boyCheck, checkmate: boyCheckmate, stalemate: boyStalemate, timeout: boyTimeout },
};

const VALID_PACKS = new Set<VoicePack>(VOICE_PACKS.map((p) => p.id));

// 落子木质敲击与提示音由 WebAudio 合成；拿起棋子与五类对局语音使用音频文件。
let ctx: AudioContext | null = null;
let enabled = localStorage.getItem('xq.sound') !== 'off';
const storedPack = localStorage.getItem('xq.voice') as VoicePack | null;
let currentPack: VoicePack = storedPack && VALID_PACKS.has(storedPack) ? storedPack : 'male';

const pickupAudio = new Audio(pickupSound);
pickupAudio.preload = 'auto';

const voiceCache = new Map<string, HTMLAudioElement>();
let activeVoice: HTMLAudioElement | null = null;

function getVoiceAudio(pack: VoicePack, kind: VoiceKind): HTMLAudioElement {
  const key = `${pack}:${kind}`;
  let audio = voiceCache.get(key);
  if (!audio) {
    audio = new Audio(VOICE_URLS[pack][kind]);
    audio.preload = 'auto';
    voiceCache.set(key, audio);
  }
  return audio;
}

function preloadPack(pack: VoicePack) {
  (['capture', 'check', 'checkmate', 'stalemate', 'timeout'] as VoiceKind[]).forEach((k) => {
    getVoiceAudio(pack, k);
  });
}
preloadPack(currentPack);

export function setSoundEnabled(on: boolean) {
  enabled = on;
  localStorage.setItem('xq.sound', on ? 'on' : 'off');
  if (!on && activeVoice) {
    activeVoice.pause();
    activeVoice.currentTime = 0;
  }
}
export const soundEnabled = () => enabled;

export const voicePack = () => currentPack;
export function setVoicePack(pack: VoicePack, preview = false) {
  currentPack = pack;
  localStorage.setItem('xq.voice', pack);
  preloadPack(pack);
  if (preview && enabled) speak('check');
}

function ac(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 木质敲击声：短噪声经带通滤波 */
function knock(freq: number, gain: number, dur = 0.08) {
  const a = ac();
  if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 3;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(a.destination);
  src.start();
}

function tone(freq: number, start: number, dur: number, gain = 0.15) {
  const a = ac();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  const t = a.currentTime + start;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function speak(kind: VoiceKind) {
  if (!enabled) return;
  if (activeVoice) {
    activeVoice.pause();
    activeVoice.currentTime = 0;
  }
  const voice = getVoiceAudio(currentPack, kind);
  voice.currentTime = 0;
  activeVoice = voice;
  void voice.play().catch(() => {});
}

export const sound = {
  pickup: () => {
    if (!enabled) return;
    pickupAudio.currentTime = 0;
    void pickupAudio.play().catch(() => {});
  },
  move: () => knock(1800, 1.2),
  capture: () => {
    knock(1100, 1.8, 0.12);
    knock(2400, 0.6, 0.05);
    speak('capture');
  },
  check: () => {
    tone(880, 0, 0.12);
    tone(660, 0.13, 0.18);
    speak('check');
  },
  checkmate: () => {
    tone(392, 0, 0.26, 0.19);
    tone(784, 0.12, 0.42, 0.18);
    speak('checkmate');
  },
  stalemate: () => {
    tone(440, 0, 0.22, 0.16);
    tone(349, 0.14, 0.34, 0.14);
    speak('stalemate');
  },
  timeout: () => {
    tone(660, 0, 0.16, 0.16);
    tone(440, 0.15, 0.28, 0.16);
    speak('timeout');
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3)),
  lose: () => [440, 392, 330].forEach((f, i) => tone(f, i * 0.16, 0.35)),
  wrong: () => tone(220, 0, 0.14, 0.14),
  notify: () => tone(988, 0, 0.15, 0.1),
  timeWarning: () => tone(740, 0, 0.16, 0.13),
  timeCritical: () => {
    tone(1047, 0, 0.13, 0.2);
    tone(1047, 0.16, 0.13, 0.2);
  },
};

export function playMoveSound(rec: { captured: boolean; check: boolean }, endReason: boolean | string | null = false) {
  if (endReason === true || endReason === 'checkmate') sound.checkmate();
  else if (endReason === 'stalemate') sound.stalemate();
  else if (rec.check) sound.check();
  else if (rec.captured) sound.capture();
  else sound.move();
}
