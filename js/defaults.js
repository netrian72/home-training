// 코드 수정 없이 바꿀 수 있는 기본 데이터.

// "동작 추가" 화면의 자주 하는 동작 목록
export const POPULAR = ['스쿼트', '푸시업', '플랭크', '런지', '크런치'];

// 새로 추가한 동작의 기본값
export const NEW_EXERCISE = { ready: 3, reps: 10, rep: 4, gap: 2, speed: 1 };

// 처음 실행했을 때의 루틴
export const DEFAULT_ROUTINE = [
  { name: '스쿼트', ready: 3, reps: 15, rep: 4, gap: 2, speed: 1 },
  { name: '푸시업', ready: 3, reps: 12, rep: 3, gap: 2, speed: 1 },
  { name: '플랭크', ready: 3, reps: 3, rep: 40, gap: 20, speed: 1 },
  { name: '런지', ready: 3, reps: 20, rep: 4, gap: 2, speed: 1 },
];

// 소리 크기(%). 벨은 70이 목소리와 맞춘 기준이다.
export const DEFAULT_VOLUME = { voice: 100, bell: 70 };

// 입력 허용 범위 [최소, 최대]
export const LIMITS = { ready: [0, 60], reps: [1, 200], rep: [1, 600], gap: [0, 600], rest: [0, 300], sets: [1, 20], volume: [0, 100] };
