// 소리 안내: 목소리와 벨.
// 목소리는 브라우저 내장 음성 합성(폰에 한국어 TTS가 설치되어 있어야 한다), 벨은 소리 파일 없이 만들어 낸다.

/* ---------- 벨 ---------- */
// 음높이(Hz)·울림 길이(초)·치는 시각(초). 소리를 바꾸려면 여기만 고친다.
export const BELLS = {
  start: { hz: 1319, ring: 0.7, at: [0] },          // 시작: 높고 맑게 한 번
  end: { hz: 587, ring: 0.8, at: [0] },             // 1회 종료: 낮게 한 번
  done: { hz: 587, ring: 1.1, at: [0, 0.28] },      // 동작 완료: 낮게 두 번
};
// 종소리처럼 들리게 하는 배음 [배율, 세기, 울림 비율]
const PARTIALS = [[1, 1, 1], [2.01, 0.45, 0.6], [2.98, 0.25, 0.4], [5.1, 0.12, 0.2]];
const MAX_GAIN = 0.64; // 크기 100%일 때. 더 키우면 소리가 깨진다.

// 목소리·벨 크기(0~1). 화면의 크기 조절에서 바꾼다.
const volume = { voice: 1, bell: 0.7 };
export function setVolume(v) { volume.voice = v.voice / 100; volume.bell = v.bell / 100; }

let ctx = null;
// 브라우저는 버튼을 누른 뒤에만 소리를 허용하므로 루틴 시작 버튼에서 부른다.
export function unlockSound() {
  try {
    ctx = ctx || new AudioContext();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch (e) { /* 벨이 안 되는 환경에서도 앱은 계속 동작 */ }
}

export function strike(ac, name, t0 = ac.currentTime) {
  if (volume.bell <= 0) return;
  const b = BELLS[name];
  for (const at of b.at) for (const [mul, vol, len] of PARTIALS) {
    const o = ac.createOscillator(), g = ac.createGain(), t = t0 + at, stop = t + b.ring * len;
    o.frequency.value = b.hz * mul;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(MAX_GAIN * volume.bell * vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, stop);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(stop);
  }
}

function bell(name) {
  unlockSound();
  try { if (ctx) strike(ctx, name); } catch (e) { /* 무시 */ }
}

/* ---------- 목소리 ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let current = null; // 말하는 도중 객체가 사라져 끝 신호가 오지 않는 일을 막는다

// 다 말하면 끝난다. 끝 신호가 오지 않는 기기에서도 다음 순서로 넘어가도록 시간 제한을 둔다.
function speak(text) {
  return new Promise((resolve) => {
    try {
      if (!('speechSynthesis' in window)) { resolve(); return; }
      speechSynthesis.cancel();
      const u = current = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR';
      u.rate = 1.05;
      u.volume = volume.voice;
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
      setTimeout(resolve, 1500 + text.length * 250);
    } catch (e) { resolve(); }
  });
}

/* ---------- 순서대로 재생 ---------- */
// steps 예: [{ bell: 'end', wait: 400 }, { say: '동작 완료' }, { bell: 'done', wait: 800 }]
// 새로 부르면 앞의 안내는 그 자리에서 멈춘다.
let turn = 0;
export async function play(steps) {
  const mine = ++turn;
  for (const s of steps) {
    if (mine !== turn) return;
    if (s.bell) { bell(s.bell); await sleep(s.wait); }
    else await speak(s.say);
  }
}

export function hush() {
  turn++;
  try { speechSynthesis.cancel(); } catch (e) { /* 무시 */ }
}
