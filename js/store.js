// 설정 저장·불러오기. 저장 형식에는 schema 번호가 붙는다.
// 항목을 추가·변경할 때는 SCHEMA를 올리고 migrate()에 이전 형식 → 새 형식 변환을 추가한다.
import { SPEEDS } from './engine.js';
import { DEFAULT_ROUTINE, DEFAULT_VOLUME, LIMITS } from './defaults.js';

export const SCHEMA = 4;
const KEY = 'hometraining.settings';

const clampInt = (v, [lo, hi], dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const cleanName = (v, dflt) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 30) : dflt);

function cleanExercise(e) {
  if (!e || typeof e !== 'object') throw new Error('동작 형식이 올바르지 않습니다');
  return {
    name: cleanName(e.name, '이름 없는 동작'),
    ready: clampInt(e.ready, LIMITS.ready, 3),
    reps: clampInt(e.reps, LIMITS.reps, 10),
    rep: clampInt(e.rep, LIMITS.rep, 4),
    gap: clampInt(e.gap, LIMITS.gap, 2),
    speed: SPEEDS.includes(e.speed) ? e.speed : 1,
  };
}

// 하나의 설정 묶음(현재 설정 또는 저장된 설정)
export function cleanSetting(s, dfltName = '내 루틴') {
  if (!s || typeof s !== 'object' || !Array.isArray(s.routine)) throw new Error('설정 형식이 올바르지 않습니다');
  return {
    name: cleanName(s.name, dfltName),
    mode: s.mode === 'manual' ? 'manual' : 'auto',
    voice: s.voice !== false,
    sets: clampInt(s.sets, LIMITS.sets, 1),
    rest: clampInt(s.rest, LIMITS.rest, 30),
    routine: s.routine.slice(0, 50).map(cleanExercise),
  };
}

// 소리 크기는 폰에 맞추는 값이라 저장된 설정을 불러와도 바뀌지 않게 따로 둔다.
const cleanVolume = (v) => ({
  voice: clampInt(v?.voice, LIMITS.volume, DEFAULT_VOLUME.voice),
  bell: clampInt(v?.bell, LIMITS.volume, DEFAULT_VOLUME.bell),
});

export function defaults() {
  const base = { name: '기본 루틴', mode: 'auto', voice: true, rest: 30, routine: DEFAULT_ROUTINE };
  return { schema: SCHEMA, volume: cleanVolume(), current: cleanSetting(base), presets: [cleanSetting(base)] };
}

// 저장된 데이터(또는 백업 파일)를 현재 형식으로 맞춘다.
export function migrate(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('설정 파일 형식이 올바르지 않습니다');
  if (raw.schema > SCHEMA) throw new Error('더 새로운 버전의 앱에서 만든 설정 파일입니다');
  // schema 1 → 2: 동작마다 준비 시간(ready) 추가. 없으면 cleanExercise가 3초로 채운다.
  // schema 2 → 3: 목표 세트(sets) 추가. 없으면 cleanSetting이 1세트로 채운다.
  // schema 3 → 4: 소리 크기(volume) 추가. 없으면 cleanVolume이 기본값으로 채운다.
  // 이후의 형식 변환은 여기에 순서대로 추가한다.
  return {
    schema: SCHEMA,
    volume: cleanVolume(raw.volume),
    current: cleanSetting(raw.current),
    presets: (Array.isArray(raw.presets) ? raw.presets : []).slice(0, 50).map((p) => cleanSetting(p)),
  };
}

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw) return migrate(raw);
  } catch (e) { /* 손상된 저장값은 기본값으로 대체 */ }
  return defaults();
}

export function save(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
}

export const copySetting = (s) => JSON.parse(JSON.stringify(s));
