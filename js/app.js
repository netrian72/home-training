// 화면과 입력 처리. 타이머 규칙은 engine.js, 저장은 store.js, 목소리와 벨은 voice.js에 있다.
import * as E from './engine.js';
import { load, save, migrate, copySetting, SCHEMA } from './store.js';
import { POPULAR, NEW_EXERCISE, LIMITS } from './defaults.js';
import { play, hush, unlockSound, setVolume } from './voice.js';

const C = 791.7; // 진행 링 둘레 (r=126)
const ICON = {
  back: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  x: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#9AA3AF" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  spk: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7"/><path d="M18.5 5.5a9 9 0 010 13"/></svg>',
  pause: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M8 5v14M16 5v14"/></svg>',
  play: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>',
  chk: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
  chev: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9AA3AF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
};

/* ---------- 상태 ---------- */
let data = load();          // { schema, volume, current, presets } — 저장되는 것
setVolume(data.volume);
let run = null;             // 진행 중인 루틴 (engine.js)
const ui = { view: 'home', edit: -1, pname: '', cap: '', msg: '', summary: null };
const cur = () => data.current;
const persist = () => save(data);

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s + 1e-6)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const spec = (e) => (e.ready ? `준비 ${e.ready}초 · ` : '') + `${e.reps}회 · 회당 ${e.rep}초 · 간격 ${e.gap}초` + (e.speed !== 1 ? ` · ${e.speed}×` : '');
const modeLabel = (m) => (m === 'auto' ? '자동' : '수동');

// 안내를 순서대로 재생한다. 벨은 B.start처럼, 목소리는 글자로 적는다. 화면 자막에는 글자만 모아 보여 준다.
const B = { start: { bell: 'start', wait: 250 }, end: { bell: 'end', wait: 450 }, done: { bell: 'done', wait: 900 } };
let mute = false;
function say(...steps) {
  const text = steps.filter((s) => typeof s === 'string').join('. ');
  if (text) { ui.cap = text; const c = $('cap'); if (c) c.textContent = text; }
  if (cur().voice && !mute) play(steps.map((s) => (typeof s === 'string' ? { say: s } : s)));
}
// 동작이 끝났을 때: (마지막 회 종료 벨) → "동작 완료" → 완료 벨. 수동 진행에서 이미 안내했으면 생략한다.
const doneSteps = (how) => (how === 'waited' ? [] : [...(how === 'auto' ? [B.end] : []), '동작 완료', B.done]);

/* ---------- 화면 꺼짐 방지 ---------- */
let wake = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) { if (!wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } }
    else if (!on && wake) { await wake.release(); wake = null; }
  } catch (e) { /* 지원하지 않는 환경 */ }
}
document.addEventListener('visibilitychange', () => { if (run && document.visibilityState === 'visible') keepAwake(true); });

/* ---------- 진행 ---------- */
// late: 화면이 꺼졌다 돌아와 밀린 일을 한꺼번에 처리하는 경우. 지나간 벨과 음성은 내지 않고 마지막 것만 낸다.
function handle(events, late = false) {
  for (const [k, ev] of events.entries()) {
    mute = late && k < events.length - 1;
    const r = cur().routine;
    if (ev.type === 'exStart') { ui.view = 'run'; render(); if (ev.ready > 3) say(`${r[ev.i].name} ${r[ev.i].reps}회, 준비하세요`); }
    else if (ev.type === 'readyTick') say(String(ev.sec));
    else if (ev.type === 'go') say(B.start, '1');
    else if (ev.type === 'rep') say(B.start, String(ev.n));
    else if (ev.type === 'repEnd') say(B.end);
    else if (ev.type === 'goal') { render(); say(...doneSteps('auto'), '대기. 동작 완료 버튼을 눌러 주세요'); }
    else if (ev.type === 'exDone') {
      const newSet = ev.next.set !== ev.set;
      const nx = r[ev.next.i], n = `다음은 ${newSet ? `${ev.next.set}세트 ` : ''}${nx.name} ${nx.reps}회`;
      // 화면이 꺼졌다 돌아와 여러 단계가 한꺼번에 지나갔으면 이미 끝난 휴식 화면은 그리지 않는다
      if (['rest', 'restwait'].includes(run.phase)) { ui.view = 'rest'; render(); }
      if (cur().mode === 'auto' && cur().rest <= 0) say(B.done); // 쉬지 않고 이어질 때는 말할 틈이 없어 벨만 낸다
      else say(...doneSteps(ev.how), ...(newSet ? [`${ev.set}세트 완료`] : []), cur().mode === 'auto' ? `${cur().rest}초 대기` : '대기', n);
    }
    else if (ev.type === 'restTick') { if (!r[ev.next.i].ready) say(String(ev.sec)); } // 준비 카운트가 있으면 3-2-1을 두 번 세지 않는다
    else if (ev.type === 'finished') {
      ui.summary = { time: run.totEl, done: run.sum.slice() };
      run = null; keepAwake(false); ui.view = 'done'; render();
      say(...doneSteps(ev.how), `${cur().sets > 1 ? `목표 ${cur().sets}세트를` : '오늘의 루틴을'} 모두 완료했습니다. 수고하셨습니다`);
    }
  }
  mute = false;
}
function startRoutine() {
  if (!cur().routine.length) return;
  if (cur().voice) unlockSound();
  run = E.createRun(); keepAwake(true);
  handle(E.startExercise(run, cur(), 0));
}
function quitRoutine() { hush(); run = null; keepAwake(false); ui.view = 'home'; render(); }

let last = performance.now();
setInterval(() => {
  const now = performance.now(), dt = (now - last) / 1000; last = now;
  if (!run) return;
  handle(E.tick(run, cur(), dt), dt > 2);
  live();
}, 100);

/* ---------- 화면 ---------- */
const header = (title) => `<div class="row" style="margin-left:-10px;gap:2px"><button class="ic" data-act="go" data-v="home" aria-label="뒤로">${ICON.back}</button><h2>${title}</h2></div>`;
const capHtml = () => `<div class="cap"><span style="color:${cur().voice ? 'var(--ac)' : 'var(--mut)'};display:flex">${ICON.spk}</span><span id="cap" class="${cur().voice ? '' : 'mut'}">${esc(ui.cap)}</span></div>`;
const bars = (doneTo, c) => `<div class="bars">${cur().routine.map((_, i) => `<i class="${i < doneTo ? 'd' : i === c ? 'c' : ''}"></i>`).join('')}</div>`;
const topBar = (label) => `<div class="row between"><div class="row"><span class="num" style="color:var(--ac);font-size:15px">${label}</span>${cur().sets > 1 ? `<span class="chip set">${run.set} / ${cur().sets} 세트</span>` : ''}<span class="chip">${modeLabel(cur().mode)}</span></div>
  <div class="row" style="gap:0;margin-right:-10px"><button class="ic" data-act="voice" aria-label="음성·벨 가이드 ${cur().voice ? '끄기' : '켜기'}" style="color:${cur().voice ? 'var(--ac)' : 'var(--mut)'}">${ICON.spk}</button><button class="ic" data-act="quit" aria-label="루틴 종료">${ICON.x}</button></div></div>`;
function sideHtml() {
  return `<aside class="side"><div class="row between" style="min-height:44px"><b style="font-size:18px">오늘의 루틴</b><span class="chip">${modeLabel(cur().mode)}</span></div>` +
    cur().routine.map((e, i) => {
      const d = run.done[i], on = i === run.i && ui.view === 'run';
      return `<div class="li ${on ? 'cur' : ''}"><span class="num idx" style="color:${d || on ? 'var(--ac)' : 'var(--mut)'}">${d ? ICON.chk : String(i + 1).padStart(2, '0')}</span><span style="flex:1;display:flex;flex-direction:column;gap:2px"><b style="font-size:15px;${d ? 'color:var(--mut)' : ''}">${esc(e.name)}</b><span class="xs mut">${d ? d.reps + '회 완료' : on ? '진행 중' : e.reps + '회'}</span></span><span class="num sm mut">${fmt(d ? d.time : E.exDur(e))}</span></div>`;
    }).join('') + `</aside>`;
}

const V = {
  home() {
    const s = cur(), n = s.routine.length;
    const step = (lab, act, v, u, d, what) => `<div><div class="sm mut">${lab}</div><div class="row stp"><button class="ic" data-act="${act}" data-d="${-d}" aria-label="${what} 줄이기">−</button><span class="num">${v}<span class="sm mut">${u}</span></span><button class="ic" data-act="${act}" data-d="${d}" aria-label="${what} 늘리기">+</button></div></div>`;
    const vol = (lab, k) => `<div class="row"><span class="sm mut">${lab}</span><button class="ic" data-act="vol" data-k="${k}" data-d="-10" aria-label="${lab} 작게" ${s.voice && data.volume[k] > 0 ? '' : 'disabled'}>−</button><span class="num">${data.volume[k]}</span><button class="ic" data-act="vol" data-k="${k}" data-d="10" aria-label="${lab} 크게" ${s.voice && data.volume[k] < 100 ? '' : 'disabled'}>+</button></div>`;
    return `<div class="v home">
 <div class="row between" style="align-items:flex-end"><div><div class="sm mut">${esc(s.name)}</div><h1>오늘의 루틴</h1></div><button class="btn" data-act="go" data-v="presets">설정 저장</button></div>
 <div class="card sum"><div><div class="sm mut">설정 동작</div><div class="num">${n}<span class="sm mut"> 개</span></div></div><div><div class="sm mut">예상 시간</div><div class="num">${fmt(E.totalDur(s.routine, s.rest, s.sets))}</div></div>
  ${step('목표 세트', 'sets', s.sets, ' 회', 1, '목표 세트')}${step('동작 간 휴식', 'rest', s.rest, ' 초', 5, '휴식')}</div>
 <div class="seg"><button class="${s.mode === 'auto' ? 'on' : ''}" data-act="mode" data-m="auto">자동 진행</button><button class="${s.mode === 'manual' ? 'on' : ''}" data-act="mode" data-m="manual">수동 진행</button></div>
 <div style="display:flex;flex-direction:column;gap:8px">${s.routine.map((e, i) => `<button class="item" data-act="edit" data-i="${i}"><span class="num idx">${String(i + 1).padStart(2, '0')}</span><span style="flex:1;display:flex;flex-direction:column;gap:2px"><b>${esc(e.name)}</b><span class="xs mut">${spec(e)}</span></span><span class="num sm mut">${fmt(E.exDur(e))}</span>${ICON.chev}</button>`).join('')}
 <button class="dash" data-act="go" data-v="add">+ 동작 추가</button></div>
 <div class="grow"></div>
 <div class="snd"><div class="guide"><span>음성·벨<br>가이드</span><button data-act="voice" aria-label="음성·벨 가이드 ${s.voice ? '끄기' : '켜기'}" style="background:transparent;padding:7px 0"><span class="tog ${s.voice ? 'on' : ''}"><i></i></span></button></div>
  <div class="vols">${vol('목소리', 'voice')}${vol('벨', 'bell')}</div></div>
 <button class="btn pri big" data-act="start" ${n ? '' : 'disabled'}>루틴 시작</button></div>`;
  },

  edit() {
    const e = cur().routine[ui.edit];
    const st = (lab, sub, f, u) => `<div class="card row between" style="padding-right:10px"><div><b>${lab}</b><div class="xs mut">${sub}</div></div><div class="row" style="gap:2px"><button class="step" data-act="step" data-f="${f}" data-d="-1" aria-label="${lab} 줄이기">−</button><input class="numin" id="f_${f}" type="number" inputmode="numeric" value="${e[f]}" data-f="${f}" aria-label="${lab}"><span class="xs mut" style="width:14px">${u}</span><button class="step" data-act="step" data-f="${f}" data-d="1" aria-label="${lab} 늘리기">+</button></div></div>`;
    return `<div class="v tight">${header('동작 설정')}
 <label class="sm mut" for="f_name">동작명</label><input class="txt" id="f_name" type="text" value="${esc(e.name)}" style="font-weight:700;font-size:18px">
 ${st('준비 시간', '시작 전 3-2-1 카운트', 'ready', '초')}${st('횟수', '반복할 횟수', 'reps', '회')}${st('횟수당 시간', '1회 동작에 쓰는 시간', 'rep', '초')}${st('횟수 간 간격', '다음 회까지 쉬는 시간', 'gap', '초')}
 <div class="card" style="display:flex;flex-direction:column;gap:10px"><div><b>속도</b><div class="xs mut">횟수당 시간과 간격에 적용되는 배율</div></div><div class="seg" style="background:var(--bg)">${[[0.8, '느리게'], [1, '보통'], [1.2, '빠르게']].map(([v, l]) => `<button style="font-size:12px" class="${e.speed === v ? 'on' : ''}" data-act="speed" data-s="${v}">${l} ${v.toFixed(1)}×</button>`).join('')}</div></div>
 <div class="row between" style="border:1px solid var(--line);border-radius:16px;padding:14px 16px"><span class="sm mut">이 동작 예상 시간</span><span class="num" id="est" style="font-size:26px;color:var(--ac)">${fmt(E.exDur(e))}</span></div>
 <div class="grow"></div><div class="row"><button class="btn big" data-act="del" style="color:var(--red);font-size:16px;font-weight:500;background:var(--card)">삭제</button><button class="btn pri big" style="flex:1" data-act="go" data-v="home">저장</button></div></div>`;
  },

  add() {
    return `<div class="v">${header('동작 추가')}
 <div class="sm mut">자주 하는 동작</div><div style="display:flex;flex-direction:column;gap:8px">${POPULAR.map((p) => {
      const has = cur().routine.some((e) => e.name === p);
      return `<div class="item" style="padding-right:8px"><b style="flex:1">${esc(p)}</b>${has ? `<span class="row sm" style="color:var(--ac);padding:0 10px;gap:6px">${ICON.chk}추가됨</span>` : `<button class="btn pri" data-act="addp" data-n="${esc(p)}">+ 추가</button>`}</div>`;
    }).join('')}</div>
 <label class="sm mut" for="custom" style="margin-top:8px">직접 입력</label><div class="row"><input class="txt" id="custom" type="text" placeholder="동작명 입력 (예: 버피)" style="height:56px"><button class="btn" data-act="addc" style="min-height:56px;flex-shrink:0;font-weight:700">+ 추가</button></div>
 <div class="xs mut" style="line-height:1.5">추가한 동작은 기본값(준비 ${NEW_EXERCISE.ready}초 · ${NEW_EXERCISE.reps}회 · 회당 ${NEW_EXERCISE.rep}초 · 간격 ${NEW_EXERCISE.gap}초)으로 들어가며, 목록에서 눌러 바로 수정할 수 있습니다.</div>
 <div class="grow"></div><button class="btn pri big" data-act="go" data-v="home">완료</button></div>`;
  },

  presets() {
    const s = cur();
    return `<div class="v">${header('설정 저장·불러오기')}
 <div class="card" style="display:flex;flex-direction:column;gap:10px;border-radius:20px"><div><div class="sm" style="color:var(--ac);font-weight:700">현재 설정</div><div class="sm mut" style="line-height:1.5">동작 ${s.routine.length}개 · ${s.sets}세트 · ${modeLabel(s.mode)} 진행 · 음성 ${s.voice ? '켜짐' : '꺼짐'} · 휴식 ${s.rest}초</div></div>
 <label class="sm mut" for="pname">저장할 이름</label><input class="txt" id="pname" type="text" value="${esc(ui.pname)}" placeholder="${esc(s.name)}" style="background:var(--bg)"><button class="btn pri" data-act="psave" style="min-height:52px;font-size:16px">현재 설정 저장</button></div>
 ${ui.msg ? `<div class="msg" role="status">${esc(ui.msg)}</div>` : ''}
 <div class="sm mut">저장된 설정</div><div style="display:flex;flex-direction:column;gap:8px">${data.presets.map((p, i) => `<div class="item" style="padding-right:8px;${p.name === s.name ? 'border:1px solid var(--ac)' : ''}"><span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><b>${esc(p.name)}</b><span class="xs mut">동작 ${p.routine.length}개 · ${p.sets}세트 · ${fmt(E.totalDur(p.routine, p.rest, p.sets))} · ${modeLabel(p.mode)}</span></span><button class="btn" data-act="pload" data-i="${i}">불러오기</button><button class="btn ghost" data-act="pdel" data-i="${i}" style="color:var(--red)">삭제</button></div>`).join('') || '<div class="sm mut">저장된 설정이 없습니다.</div>'}</div>
 <div class="grow"></div><div class="xs mut" style="text-align:center;line-height:1.5">파일 백업은 현재 설정과 저장된 설정 전체를 하나의 파일로 내보냅니다.<br>가져오면 지금 폰에 있는 설정을 파일 내용으로 바꿉니다.</div>
 <div class="two"><button class="btn" data-act="export" style="min-height:52px">파일로 내보내기</button><button class="btn" data-act="import" style="min-height:52px">파일에서 가져오기</button></div></div>`;
  },

  run() {
    const s = cur(), e = s.routine[run.i], nx = E.nextOf(run, s), n = nx && s.routine[nx.i];
    return `<div class="run">${sideHtml()}<div class="v stage now">${topBar(`${run.i + 1} / ${s.routine.length}`)}${bars(run.i, run.i)}
 <h1 class="exname">${esc(e.name)}</h1>
 <div class="ringbox"><div class="ring"><svg aria-hidden="true" viewBox="0 0 280 280"><circle cx="140" cy="140" r="126" fill="none" stroke="#1D222B" stroke-width="16"/><circle id="ring" cx="140" cy="140" r="126" fill="none" stroke="#C6F24E" stroke-width="16" stroke-linecap="round" stroke-dasharray="0 ${C}" stroke-opacity="0" transform="rotate(-90 140 140)"/></svg><div><span class="num" id="cnt" >1</span><span class="mut of" id="of">/ ${e.reps} 회</span></div></div></div>
 <div class="card row" style="align-self:center;padding:8px 16px"><span class="sm mut" id="phLbl">이번 회</span><span class="num" id="repLeft" style="font-size:20px"></span></div>
 <div class="two"><div class="card"><div class="sm mut">이 동작</div><div class="num" style="font-size:24px"><span id="exT">0:00</span><span class="sm mut" style="font-weight:500"> / ${fmt(E.exDur(e))}</span></div></div><div class="card"><div class="sm mut">전체 누적</div><div class="num" style="font-size:24px"><span id="totT">0:00</span><span class="sm mut" style="font-weight:500"> / ${fmt(E.totalDur(s.routine, s.rest, s.sets))}</span></div></div></div>
 ${capHtml()}
 <div class="sm mut" style="text-align:center">${n ? '다음 · ' + (nx.set !== run.set ? nx.set + '세트 ' : '') + esc(n.name) + ' ' + n.reps + '회' : '마지막 동작'}</div>
 <div class="row"><button class="btn big" data-act="pause" id="pauseBtn" style="background:var(--card);font-size:15px;width:118px"></button><button class="btn pri big" style="flex:1" id="skipBtn" data-act="skip">동작 완료</button></div></div></div>`;
  },

  rest() {
    const s = cur(), e = s.routine[run.i], nx = E.nextOf(run, s), n = s.routine[nx.i], newSet = nx.set !== run.set, d = run.done[run.i], auto = run.phase === 'rest';
    return `<div class="run">${sideHtml()}<div class="v stage pause">${topBar(`${run.i + 1} / ${s.routine.length} 완료`)}${bars(run.i + 1, -1)}
 <div class="card row"><span style="width:32px;height:32px;border-radius:16px;background:var(--ac);color:var(--bg);display:flex;align-items:center;justify-content:center">${ICON.chk}</span><b style="flex:1">${newSet ? `${run.set}세트 완료` : `${esc(e.name)} 완료`}</b><span class="num sm mut">${newSet ? `동작 ${s.routine.length}개 · ${fmt(run.done.reduce((t, x) => t + x.time, 0))}` : `${d.reps}회 · ${fmt(d.time)}`}</span></div>
 <div class="count">${auto ? `<span class="mut">휴식</span><span class="num" id="restN" style="font-size:104px;line-height:1;letter-spacing:-3px"></span><span class="mut">초 후 자동으로 시작</span>` : `<span class="mut" style="margin:24px 0;text-align:center;line-height:1.6">수동 진행<br>준비되면 아래 버튼으로 시작하세요</span>`}</div>
 <div style="border:1px solid var(--ac);border-radius:20px;padding:16px 18px;display:flex;flex-direction:column;gap:4px"><span class="sm" style="color:var(--ac);font-weight:700">${newSet ? `${nx.set}세트 시작 · ` : ''}다음 동작</span><h1>${esc(n.name)}</h1><span class="sm mut">${spec(n)} · ${fmt(E.exDur(n))}</span></div>
 <div class="card row between"><span class="sm mut">전체 누적</span><span class="num" style="font-size:20px"><span id="totT">0:00</span><span class="sm mut" style="font-weight:500"> / ${fmt(E.totalDur(s.routine, s.rest, s.sets))}</span></span></div>
 ${capHtml()}<div class="grow"></div>
 <div class="row" style="gap:8px">${auto ? `<button class="btn big" data-act="pause" id="pauseBtn" style="background:var(--card);font-size:15px;width:118px"></button><button class="btn big" data-act="plus" style="background:var(--card);font-size:15px;font-weight:500;padding:0 12px">+10초</button>` : ''}<button class="btn pri big" style="flex:1" data-act="now">${auto ? '바로 시작' : '다음 동작 시작'}</button></div></div></div>`;
  },

  done() {
    const sm = ui.summary;
    return `<div class="v"><div class="grow"></div><div style="display:flex;flex-direction:column;align-items:center;gap:8px"><span style="width:64px;height:64px;border-radius:32px;background:var(--ac);color:var(--bg);display:flex;align-items:center;justify-content:center"><svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg></span><h1>루틴 완료</h1></div>
 <div class="two"><div class="card"><div class="sm mut">총 시간</div><div class="num" style="font-size:28px">${fmt(sm.time)}</div></div><div class="card"><div class="sm mut">${cur().sets > 1 ? '완료 세트' : '완료 동작'}</div><div class="num" style="font-size:28px">${cur().sets > 1 ? cur().sets : sm.done.filter(Boolean).length}<span class="sm mut" style="font-weight:500">${cur().sets > 1 ? ' 세트' : ' 개'}</span></div></div></div>
 <div style="display:flex;flex-direction:column;gap:8px">${cur().routine.map((e, i) => sm.done[i] ? `<div class="item" style="min-height:52px"><b style="flex:1;font-size:15px">${esc(e.name)}</b><span class="num sm mut">${sm.done[i].reps} / ${e.reps * cur().sets}회 · ${fmt(sm.done[i].time)}</span></div>` : '').join('')}</div>
 ${capHtml()}<div class="grow"></div><button class="btn pri big" data-act="go" data-v="home">홈으로</button></div>`;
  },
};

function render() { $('app').innerHTML = V[ui.view](); live(); }

// 매 틱마다 바뀌는 숫자만 갱신한다(버튼을 다시 그리면 누르는 도중 클릭이 사라질 수 있다).
const GO_SEC = 0.8;
function live() {
  if (!run) return;
  const pb = $('pauseBtn'); if (pb) pb.innerHTML = run.paused ? ICON.play + ' 계속' : ICON.pause + ' 일시 중지';
  const tt = $('totT'); if (tt) tt.textContent = fmt(run.totEl);
  if (ui.view === 'run') {
    const e = cur().routine[run.i];
    const ready = run.phase === 'ready';
    // 준비 카운트 직후 잠깐 "시작"을 크게 보여 준다. 횟수는 그 아래에 1로 표시된다.
    const go = e.ready > 0 && run.rep === 1 && run.phase === 'rep' && run.exEl < GO_SEC;
    $('cnt').textContent = ready ? Math.ceil(run.left - 1e-9) : go ? '시작' : run.rep;
    $('cnt').className = 'num' + (ready || go ? ' sig' : '') + (go ? ' go' : '');
    $('of').textContent = ready ? '준비' : `${go ? '1 ' : ''}/ ${e.reps} 회`;
    const sk = ready ? '바로 시작' : '동작 완료'; if ($('skipBtn').textContent !== sk) $('skipBtn').textContent = sk;
    $('exT').textContent = fmt(run.exEl);
    // rep 단계에서는 run.rep 회가 아직 진행 중이므로 원은 그 앞 회까지만 채우고 진행분을 더한다.
    const frac = run.phase === 'rep' ? -run.left / (e.rep / e.speed) : 0;
    const dash = C * Math.min(1, ready ? run.left / e.ready : (run.rep + frac) / e.reps);
    $('ring').setAttribute('stroke-dasharray', dash.toFixed(1) + ' ' + C);
    $('ring').setAttribute('stroke-opacity', dash < 2 ? 0 : 1);
    $('phLbl').textContent = run.paused ? '일시 중지됨' : ready ? '준비 시간' : run.phase === 'gap' ? '간격' : run.phase === 'wait' ? '목표 완료' : '이번 회';
    $('repLeft').textContent = run.phase === 'wait' ? '완료 버튼을 누르세요' : Math.max(0, Math.ceil(run.left)) + '초 남음';
  } else if (ui.view === 'rest') {
    const n = $('restN'); if (n) n.textContent = Math.max(0, Math.ceil(run.left));
  }
}

/* ---------- 화면 크기 맞춤 ---------- */
// 글자·버튼을 화면 크기에 비례해 키우거나 줄인다(css의 --k). 기준은 아래 세 배치의 설계 크기다.
// 접기/펼치기, 회전, 분할 화면은 모두 resize로 들어오고, 진행 상태는 건드리지 않는다.
function fitScreen() {
  const w = innerWidth, h = innerHeight;
  const [bw, bh] = h < 500 && w > h ? [760, 360] : w >= 600 ? [720, 785] : [380, 785];
  document.documentElement.style.setProperty('--k', clamp(Math.min(w / bw, h / bh), [0.8, 1.6]).toFixed(3));
}
addEventListener('resize', fitScreen);
fitScreen();

/* ---------- 입력 ---------- */
function newExercise(name) { cur().routine.push({ name: name.slice(0, 30), ...NEW_EXERCISE }); persist(); }

function exportFile() {
  const blob = new Blob([JSON.stringify({ app: 'home-training', exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hometraining-settings-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  ui.msg = '설정 파일을 내보냈습니다.'; render();
}
$('importFile').addEventListener('change', async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  try { data = migrate(JSON.parse(await f.text())); setVolume(data.volume); persist(); ui.msg = `설정을 가져왔습니다 (저장된 설정 ${data.presets.length}개).`; }
  catch (e) { ui.msg = '가져오지 못했습니다: ' + (e instanceof SyntaxError ? '설정 파일이 아닙니다' : e.message); }
  render();
});

const ACT = {
  go(b) {
    if (ui.view === 'edit') { const e = cur().routine[ui.edit]; if (e && !e.name.trim()) e.name = '이름 없는 동작'; persist(); }
    ui.view = b.dataset.v; ui.msg = ''; if (ui.view === 'home') ui.summary = null; render();
  },
  mode(b) { cur().mode = b.dataset.m; persist(); render(); },
  voice() { cur().voice = !cur().voice; if (!cur().voice) hush(); persist(); render(); },
  vol(b) { // 바꿀 때마다 그 크기로 한 번 들려준다
    const k = b.dataset.k; data.volume[k] = clamp(data.volume[k] + +b.dataset.d, LIMITS.volume);
    setVolume(data.volume); persist(); render(); play([k === 'bell' ? B.start : { say: '목소리' }]);
  },
  sets(b) { cur().sets = clamp(cur().sets + +b.dataset.d, LIMITS.sets); persist(); render(); },
  rest(b) { cur().rest = clamp(cur().rest + +b.dataset.d, LIMITS.rest); persist(); render(); },
  edit(b) { ui.edit = +b.dataset.i; ui.view = 'edit'; render(); },
  step(b) { const e = cur().routine[ui.edit], f = b.dataset.f; e[f] = clamp(e[f] + +b.dataset.d, LIMITS[f]); persist(); render(); },
  speed(b) { cur().routine[ui.edit].speed = +b.dataset.s; persist(); render(); },
  del() { cur().routine.splice(ui.edit, 1); persist(); ui.view = 'home'; render(); },
  addp(b) { newExercise(b.dataset.n); render(); },
  addc() { const v = $('custom').value.trim(); if (v) { newExercise(v); ui.edit = cur().routine.length - 1; ui.view = 'edit'; render(); } },
  psave() {
    const name = ui.pname.trim() || cur().name;
    cur().name = name.slice(0, 30);
    const p = copySetting(cur()), k = data.presets.findIndex((x) => x.name === p.name);
    if (k >= 0) data.presets[k] = p; else data.presets.push(p);
    persist(); ui.pname = ''; ui.msg = `"${p.name}" 이름으로 저장했습니다.`; render();
  },
  pload(b) { data.current = copySetting(data.presets[+b.dataset.i]); persist(); ui.msg = `"${data.current.name}" 설정을 불러왔습니다.`; render(); },
  pdel(b) { data.presets.splice(+b.dataset.i, 1); persist(); ui.msg = ''; render(); },
  export: exportFile,
  import() { $('importFile').click(); },
  start: startRoutine,
  quit: quitRoutine,
  pause() { if (run) { say(E.togglePause(run) ? '일시 중지' : '다시 시작합니다'); live(); } },
  skip() {
    if (!run) return;
    if (run.phase === 'ready') { handle(E.skipReady(run, cur())); live(); return; }
    if (cur().routine[run.i].ready && run.exEl < GO_SEC) return; // "바로 시작"을 두 번 눌러 동작이 끝나는 것을 막는다
    handle(E.completeExercise(run, cur()));
  },
  now() { if (run) handle(E.startNext(run, cur())); },
  plus() { if (run) { E.addRest(run, 10); live(); } },
};

$('app').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-act]');
  if (b && !b.disabled && ACT[b.dataset.act]) ACT[b.dataset.act](b);
});
$('app').addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'f_name') { cur().routine[ui.edit].name = t.value.slice(0, 30); persist(); }
  else if (t.id === 'pname') ui.pname = t.value.slice(0, 30);
  else if (t.dataset.f) {
    const v = parseInt(t.value, 10);
    if (!isNaN(v)) { cur().routine[ui.edit][t.dataset.f] = clamp(v, LIMITS[t.dataset.f]); persist(); $('est').textContent = fmt(E.exDur(cur().routine[ui.edit])); }
  }
});
$('app').addEventListener('change', (ev) => { if (ev.target.dataset.f) render(); });

/* ---------- 시작 ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
console.info('홈트레이닝 비서 · 설정 형식 v' + SCHEMA);
render();
