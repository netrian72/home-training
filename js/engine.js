// 타이머 진행 로직. 화면·음성·저장과 무관한 순수 함수만 둔다 (tests/engine.test.js 로 검증).
//
// run.phase:
//   ready    동작 시작 전 준비 카운트다운 (3-2-1-시작)
//   rep      1회 동작 수행 중        gap       횟수 사이 간격
//   wait     (수동) 목표 횟수 완료, 완료 버튼 대기
//   rest     (자동) 동작 간 휴식 카운트다운
//   restwait (수동) 다음 동작 시작 버튼 대기
//   finished 루틴 종료

// run.rep 은 지금 하고 있는(간격 중에는 방금 마친) 회차다. 동작을 시작하면 바로 1이고,
// 2회부터는 그 회가 시작되는 순간에 올라간다.

export const SPEEDS = [0.8, 1, 1.2];

// 한 동작의 예상 시간(초). 마지막 회 뒤에는 간격이 없다. 준비 시간은 전체 시간에만 더한다.
export const exDur = (e) => (e.reps * e.rep + (e.reps - 1) * e.gap) / e.speed;

export const readyOf = (e) => e.ready || 0;

// 루틴 전체를 sets번 반복한다. 세트 사이에도 동작 간 휴식과 같은 시간을 쉰다.
export const totalDur = (routine, rest, sets = 1) =>
  sets * routine.reduce((a, e) => a + readyOf(e) + exDur(e), 0) + rest * Math.max(0, routine.length * sets - 1);

const setsOf = (cfg) => cfg.sets || 1;

export function createRun() {
  // done: 이번 세트에서 끝낸 동작, sum: 모든 세트를 합친 동작별 횟수·시간
  return { i: 0, set: 1, rep: 0, phase: 'idle', left: 0, exEl: 0, totEl: 0, paused: false, done: [], sum: [], lastSec: 0 };
}

// 지금 동작 다음에 할 동작과 세트. 마지막 세트의 마지막 동작이면 null.
export function nextOf(run, cfg) {
  if (run.i < cfg.routine.length - 1) return { i: run.i + 1, set: run.set };
  return run.set < setsOf(cfg) ? { i: 0, set: run.set + 1 } : null;
}

export function startExercise(run, cfg, i, set = run.set) {
  if (set !== run.set) { run.set = set; run.done = []; }
  const ready = readyOf(cfg.routine[i]);
  Object.assign(run, { i, rep: 0, exEl: 0, paused: false });
  if (ready <= 0) return [{ type: 'exStart', i, ready }, ...beginReps(run, cfg)];
  Object.assign(run, { phase: 'ready', left: ready, lastSec: Math.ceil(ready) });
  const ev = [{ type: 'exStart', i, ready }];
  if (run.lastSec <= 3) ev.push({ type: 'readyTick', sec: run.lastSec });
  return ev;
}

// 준비가 끝나고 1회가 시작되는 순간
function beginReps(run, cfg) {
  const e = cfg.routine[run.i];
  Object.assign(run, { rep: 1, phase: 'rep', left: e.rep / e.speed, paused: false });
  return [{ type: 'go', i: run.i }];
}

// 준비 중 "바로 시작"
export function skipReady(run, cfg) {
  return run.phase === 'ready' ? beginReps(run, cfg) : [];
}

// 현재 동작을 끝낸다. 자동 종료와 "동작 완료" 버튼(강제 넘김)이 함께 쓴다.
// how: 'auto' 목표 횟수를 채워 자동으로 끝남, 'waited' 목표를 채우고 기다리다 버튼을 누름, 'early' 도중에 버튼을 누름
export function completeExercise(run, cfg, auto = false) {
  if (!['rep', 'gap', 'wait'].includes(run.phase)) return [];
  const how = auto ? 'auto' : run.phase === 'wait' ? 'waited' : 'early';
  run.done[run.i] = { reps: run.rep, time: run.exEl };
  const sum = run.sum[run.i] || { reps: 0, time: 0 };
  run.sum[run.i] = { reps: sum.reps + run.rep, time: sum.time + run.exEl };
  const next = nextOf(run, cfg);
  run.paused = false;
  if (!next) {
    run.phase = 'finished';
    return [{ type: 'finished', how }];
  }
  const ev = [{ type: 'exDone', i: run.i, set: run.set, next, how }];
  if (cfg.mode === 'auto') {
    if (cfg.rest <= 0) return ev.concat(startExercise(run, cfg, next.i, next.set));
    run.phase = 'rest';
    run.left = cfg.rest;
    run.lastSec = Math.ceil(cfg.rest);
  } else {
    run.phase = 'restwait';
  }
  return ev;
}

// "바로 시작" / "다음 동작 시작"
export function startNext(run, cfg) {
  if (run.phase !== 'rest' && run.phase !== 'restwait') return [];
  const next = nextOf(run, cfg);
  return startExercise(run, cfg, next.i, next.set);
}

export function addRest(run, sec) {
  if (run.phase === 'rest') run.left += sec;
}

// "일시 중지" / "계속". 바뀐 뒤의 paused 값을 돌려준다.
export function togglePause(run) {
  if (['ready', 'rep', 'gap', 'rest'].includes(run.phase)) run.paused = !run.paused;
  return run.paused;
}

// dt초만큼 진행하고, 그동안 일어난 일을 이벤트 배열로 돌려준다.
// dt가 커도(화면이 잠깐 멈췄다 돌아온 경우) 단계를 건너뛰지 않고 순서대로 처리한다.
export function tick(run, cfg, dt) {
  const ev = [];
  let guard = 0;
  while (dt > 0 && !run.paused && guard++ < 100000) {
    if (run.phase === 'rep' || run.phase === 'gap') {
      const e = cfg.routine[run.i];
      const step = Math.min(dt, run.left);
      run.left -= step; run.exEl += step; run.totEl += step; dt -= step;
      if (run.left > 1e-9) break;
      if (run.phase === 'rep' && run.rep >= e.reps) {
        if (cfg.mode === 'auto') ev.push(...completeExercise(run, cfg, true));
        else { run.phase = 'wait'; ev.push({ type: 'goal' }); }
      } else if (run.phase === 'rep' && e.gap > 0) {
        run.phase = 'gap'; run.left = e.gap / e.speed;
        ev.push({ type: 'repEnd', n: run.rep });
      } else {
        run.phase = 'rep'; run.left = e.rep / e.speed;
        ev.push({ type: 'rep', n: ++run.rep });
      }
    } else if (run.phase === 'ready') {
      const step = Math.min(dt, run.left);
      run.left -= step; run.totEl += step; dt -= step;
      if (run.left <= 1e-9) { ev.push(...beginReps(run, cfg)); continue; }
      const s = Math.ceil(run.left - 1e-9);
      if (s !== run.lastSec) { run.lastSec = s; if (s <= 3) ev.push({ type: 'readyTick', sec: s }); }
    } else if (run.phase === 'rest') {
      const step = Math.min(dt, run.left);
      run.left -= step; run.totEl += step; dt -= step;
      if (run.left <= 1e-9) { ev.push(...startNext(run, cfg)); continue; }
      const s = Math.ceil(run.left);
      if (s !== run.lastSec) { run.lastSec = s; if (s <= 3) ev.push({ type: 'restTick', sec: s, next: nextOf(run, cfg) }); }
    } else break;
  }
  return ev;
}
