// 시작 애니메이션(css/intro.css)을 정리한다: 끝나면 지우고, 도중에 누르면 바로 건너뛴다.
const el = document.getElementById('intro');
if (el) {
  el.addEventListener('click', () => el.remove());
  el.addEventListener('animationend', (ev) => { if (ev.animationName === 'intro-end') el.remove(); });
}
