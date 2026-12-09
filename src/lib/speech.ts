let voices: SpeechSynthesisVoice[] = [];
const PREFERRED = [
  'Google US English',
  'Microsoft Aria',
  'Microsoft Jenny',
  'Microsoft Guy',
  'Samantha',
  'Microsoft Zira',
  'Microsoft David',
  'Alex',
];

function refresh(): void {
  if (!('speechSynthesis' in window)) return;
  voices = window.speechSynthesis.getVoices();
}

export function initSpeech(): void {
  if (!('speechSynthesis' in window)) return;
  refresh();
  window.speechSynthesis.onvoiceschanged = refresh;
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  if (!voices.length) refresh();
  for (const name of PREFERRED) {
    const hit = voices.find((v) => v.name.includes(name));
    if (hit) return hit;
  }
  return (
    voices.find((v) => /^en[-_]US/i.test(v.lang) && !/female|male/i.test(v.name)) ||
    voices.find((v) => /^en/i.test(v.lang))
  );
}

export function speak(text: string, rate = 0.92): boolean {
  if (!('speechSynthesis' in window) || !text) return false;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'en-US';
  utter.rate = rate;
  utter.pitch = 1;
  const voice = pickVoice();
  if (voice) utter.voice = voice;
  window.speechSynthesis.speak(utter);
  return true;
}

export function stopSpeaking(): void {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

export function speechAvailable(): boolean {
  return 'speechSynthesis' in window;
}
