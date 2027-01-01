// 음성 안내. 브라우저 내장 음성 합성을 쓴다(폰에 한국어 TTS가 설치되어 있어야 한다).
export function speak(text) {
  try {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    u.rate = 1.05;
    speechSynthesis.speak(u);
  } catch (e) { /* 음성이 안 되는 환경에서도 앱은 계속 동작 */ }
}

export function hush() {
  try { speechSynthesis.cancel(); } catch (e) { /* 무시 */ }
}
