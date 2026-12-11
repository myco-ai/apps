/** Browser system voices only: no URLs, API keys, remote audio or service calls. */
export function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}
let current: SpeechSynthesisUtterance | null = null, generation = 0;
let stopWaiting: (() => void) | undefined;
export function stopSpeech() {
  generation++; current = null; stopWaiting?.(); stopWaiting = undefined;
  if (canSpeak()) window.speechSynthesis.cancel();
}
export function speak(text: string, language: string, onError: () => void) {
  if (!canSpeak()) { onError(); return; }
  stopSpeech();
  const token = generation, engine = window.speechSynthesis;
  const play = () => {
    if (token !== generation) return;
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 4000));
    utterance.lang = language || "en-US";
    const voices = engine.getVoices().filter(v => v.localService === true);
    const voice = voices.find(v => v.lang.toLowerCase() === utterance.lang.toLowerCase()) || voices.find(v => v.lang.split("-")[0].toLowerCase() === utterance.lang.split("-")[0].toLowerCase());
    if (!voice) { onError(); return; }
    utterance.voice = voice; current = utterance;
    utterance.onend = () => { if (current === utterance) current = null; };
    utterance.onerror = event => { if (current !== utterance) return; current = null; if (event.error !== "interrupted" && event.error !== "canceled") onError(); };
    engine.speak(utterance);
  };
  // Some browsers populate installed voices asynchronously on first use.
  if (engine.getVoices().length || !engine.addEventListener) { play(); return; }
  const cleanup = () => { engine.removeEventListener("voiceschanged", ready); window.clearTimeout(timer); if (stopWaiting === cleanup) stopWaiting = undefined; };
  const ready = () => { cleanup(); play(); };
  const timer = window.setTimeout(ready, 1200);
  stopWaiting = cleanup; engine.addEventListener("voiceschanged", ready);
}
