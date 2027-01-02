import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { migrate, defaults, cleanSetting } from '../js/store.js';

const routine = () => [
  { name: 'A', reps: 3, rep: 4, gap: 2, speed: 1 },
  { name: 'B', reps: 2, rep: 10, gap: 5, speed: 1 },
];
const cfg = (mode = 'auto', rest = 30) => ({ mode, rest, routine: routine() });
const begin = (c) => { const r = E.createRun(); E.startExercise(r, c, 0); return r; };
const types = (ev) => ev.map((e) => e.type);

test('예상 시간: 마지막 회 뒤에는 간격이 없다', () => {
  assert.equal(E.exDur({ reps: 3, rep: 4, gap: 2, speed: 1 }), 16);
  assert.equal(E.exDur({ reps: 15, rep: 4, gap: 2, speed: 1 }), 88);
  assert.equal(E.totalDur(routine(), 30), 16 + 25 + 30);
});

test('속도 배율은 횟수당 시간과 간격을 함께 줄인다', () => {
  assert.ok(Math.abs(E.exDur({ reps: 3, rep: 4, gap: 2, speed: 1.2 }) - 16 / 1.2) < 1e-9);
});

test('자동: 횟수 → 휴식 → 다음 동작 → 종료 순으로 넘어간다', () => {
  const c = cfg(); const r = begin(c);
  assert.equal(r.rep, 1);                                // 시작하자마자 1회
  assert.deepEqual(E.tick(r, c, 4), [{ type: 'repEnd', n: 1 }]); // 간격이 시작될 때 1회 종료
  assert.equal(r.rep, 1); assert.equal(r.phase, 'gap');
  assert.deepEqual(E.tick(r, c, 2), [{ type: 'rep', n: 2 }]); // 2회가 시작될 때 센다
  assert.equal(r.phase, 'rep'); assert.equal(r.left, 4);
  assert.deepEqual(types(E.tick(r, c, 10)), ['repEnd', 'rep', 'exDone']);
  assert.equal(r.phase, 'rest'); assert.equal(r.done[0].reps, 3); assert.equal(r.done[0].time, 16);
  assert.ok(types(E.tick(r, c, 30)).includes('exStart'));
  assert.equal(r.i, 1); assert.equal(r.phase, 'rep');
  assert.ok(types(E.tick(r, c, 25)).includes('finished'));
  assert.ok(Math.abs(r.totEl - E.totalDur(c.routine, c.rest)) < 1e-6);
});

test('자동: 큰 시간 간격이 한 번에 들어와도 끝까지 순서대로 처리한다', () => {
  const c = cfg(); const r = begin(c);
  const ev = types(E.tick(r, c, 1000));
  assert.equal(ev.at(-1), 'finished');
  assert.ok(Math.abs(r.totEl - 71) < 1e-6);
});

test('수동: 목표 횟수 뒤 완료 버튼을, 그 뒤 시작 버튼을 기다린다', () => {
  const c = cfg('manual'); const r = begin(c);
  assert.ok(types(E.tick(r, c, 100)).includes('goal'));
  assert.equal(r.phase, 'wait'); assert.equal(r.exEl, 16);
  E.tick(r, c, 50); assert.equal(r.totEl, 16);          // 대기 중에는 시간이 가지 않는다
  assert.deepEqual(types(E.completeExercise(r, c)), ['exDone']);
  assert.equal(r.phase, 'restwait');
  E.tick(r, c, 50); assert.equal(r.phase, 'restwait');
  assert.deepEqual(types(E.startNext(r, c)), ['exStart', 'go']);
  assert.equal(r.i, 1);
});

test('일시 중지: 실행 중과 휴식 중 모두 시간이 멈춘다', () => {
  const c = cfg(); const r = begin(c);
  E.tick(r, c, 1); assert.equal(E.togglePause(r), true);
  E.tick(r, c, 100); assert.equal(r.exEl, 1);
  assert.equal(E.togglePause(r), false);
  E.tick(r, c, 15); assert.equal(r.phase, 'rest');
  E.togglePause(r); E.tick(r, c, 100); assert.equal(r.left, 30);
});

test('강제 넘김: 동작 완료는 도중에도, 바로 시작은 휴식 중에 동작한다', () => {
  const c = cfg(); const r = begin(c);
  E.tick(r, c, 5);
  E.completeExercise(r, c);
  assert.equal(r.phase, 'rest'); assert.equal(r.done[0].reps, 1);
  E.addRest(r, 10); assert.equal(r.left, 40);
  E.startNext(r, c); assert.equal(r.i, 1); assert.equal(r.phase, 'rep');
  assert.deepEqual(types(E.completeExercise(r, c)), ['finished']);
  assert.deepEqual(E.startNext(r, c), []);
});

test('휴식 0초면 쉬지 않고 바로 다음 동작', () => {
  const c = cfg('auto', 0); const r = begin(c);
  assert.deepEqual(types(E.tick(r, c, 16)), ['repEnd', 'rep', 'repEnd', 'rep', 'exDone', 'exStart', 'go']);
});

test('간격 0초여도 매 회가 시작될 때 한 번씩 센다', () => {
  const c = cfg(); c.routine[0].gap = 0; const r = begin(c);
  assert.deepEqual(E.tick(r, c, 4), [{ type: 'rep', n: 2 }]);
  assert.deepEqual(E.tick(r, c, 4), [{ type: 'rep', n: 3 }]);
  assert.deepEqual(types(E.tick(r, c, 4)), ['exDone']);
});

test('휴식 마지막 3초는 카운트 이벤트를 낸다', () => {
  const c = cfg(); const r = begin(c); E.tick(r, c, 16);
  const secs = [];
  for (let k = 0; k < 299; k++) for (const e of E.tick(r, c, 0.1)) if (e.type === 'restTick') secs.push(e.sec);
  assert.deepEqual(secs, [3, 2, 1]);
});

test('설정: 범위를 벗어난 값은 보정하고, 잘못된 파일은 거부한다', () => {
  const s = cleanSetting({ name: ' x ', mode: '?', rest: 9999, routine: [{ name: '', reps: 0, rep: 'a', gap: -5, speed: 3 }] });
  assert.deepEqual(s, { name: 'x', mode: 'auto', voice: true, sets: 1, rest: 300, routine: [{ name: '이름 없는 동작', ready: 3, reps: 1, rep: 4, gap: 0, speed: 1 }] });
  assert.throws(() => migrate({ schema: 1, current: { routine: 'no' } }));
  assert.throws(() => migrate({ schema: 99, current: defaults().current }));
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(defaults()))), defaults());
});

test('준비 시간: 3-2-1을 센 뒤 1회가 시작되고, 전체 시간에만 더해진다', () => {
  const c = cfg(); c.routine[0].ready = 3; c.routine[1].ready = 5;
  assert.equal(E.totalDur(c.routine, 30), 71 + 8);
  const r = E.createRun();
  assert.deepEqual(E.startExercise(r, c, 0), [{ type: 'exStart', i: 0, ready: 3 }, { type: 'readyTick', sec: 3 }]);
  assert.equal(r.phase, 'ready'); assert.equal(r.rep, 0);
  assert.deepEqual(E.tick(r, c, 1), [{ type: 'readyTick', sec: 2 }]);
  E.togglePause(r); E.tick(r, c, 100); assert.equal(r.left, 2); E.togglePause(r);
  assert.deepEqual(E.tick(r, c, 1), [{ type: 'readyTick', sec: 1 }]);
  assert.deepEqual(E.tick(r, c, 1), [{ type: 'go', i: 0 }]);
  assert.equal(r.rep, 1); assert.equal(r.phase, 'rep'); assert.equal(r.exEl, 0); assert.equal(r.totEl, 3);
  E.tick(r, c, 16 + 30); assert.equal(r.i, 1); assert.equal(r.phase, 'ready'); assert.equal(r.left, 5);
  assert.deepEqual(types(E.skipReady(r, c)), ['go']);
  assert.equal(r.rep, 1); assert.deepEqual(E.skipReady(r, c), []);
});

test('설정: 준비 시간이 없던 예전 설정은 3초로 읽는다', () => {
  const s = migrate({ schema: 1, current: { routine: [{ name: 'A', reps: 7 }] } });
  assert.equal(s.current.routine[0].ready, 3); assert.equal(s.current.routine[0].reps, 7);
});

test('목표 세트: 루틴 전체를 반복하고 세트 사이에도 쉰다', () => {
  const c = { ...cfg(), sets: 2 }; const r = begin(c);
  assert.equal(E.totalDur(c.routine, 30, 2), 41 * 2 + 30 * 3);
  E.tick(r, c, 16 + 30 + 25);
  assert.equal(r.phase, 'rest'); assert.equal(r.set, 1); assert.deepEqual(E.nextOf(r, c), { i: 0, set: 2 });
  E.tick(r, c, 30);
  assert.equal(r.set, 2); assert.equal(r.i, 0); assert.equal(r.phase, 'rep'); assert.deepEqual(r.done, []);
  assert.equal(E.tick(r, c, 1000).at(-1).type, 'finished');
  assert.equal(r.sum[0].reps, 6); assert.equal(r.sum[1].reps, 4); assert.equal(r.sum[0].time, 32);
  assert.ok(Math.abs(r.totEl - E.totalDur(c.routine, 30, 2)) < 1e-6);
});

test('목표 세트: 수동 진행에서도 다음 세트로 넘어가고, 동작이 하나여도 반복한다', () => {
  const c = { ...cfg('manual'), sets: 2 }; c.routine.pop(); const r = begin(c);
  E.tick(r, c, 100);
  assert.deepEqual(E.completeExercise(r, c)[0].next, { i: 0, set: 2 });
  E.startNext(r, c); E.tick(r, c, 100);
  assert.deepEqual(types(E.completeExercise(r, c)), ['finished']);
});

test('동작이 어떻게 끝났는지 알려 준다(안내 소리를 고르는 데 쓴다)', () => {
  let c = cfg(); let r = begin(c);
  assert.equal(E.tick(r, c, 16).at(-1).how, 'auto');
  r = begin(c); E.tick(r, c, 1); assert.equal(E.completeExercise(r, c)[0].how, 'early');
  c = cfg('manual'); r = begin(c); E.tick(r, c, 100); assert.equal(E.completeExercise(r, c)[0].how, 'waited');
});

test('설정: 소리 크기가 없던 예전 설정은 기본값으로, 벗어난 값은 범위 안으로 읽는다', () => {
  const cur = { routine: [] };
  assert.deepEqual(migrate({ schema: 3, current: cur }).volume, { voice: 100, bell: 70 });
  assert.deepEqual(migrate({ schema: 4, current: cur, volume: { voice: 0, bell: 500 } }).volume, { voice: 0, bell: 100 });
});
