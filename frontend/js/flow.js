// Ablauf-Animation („So läuft es ab“) anhalten und fortsetzen.

const flow = document.querySelector('#flow');
const toggle = document.querySelector('#flow-toggle');
if (flow && toggle) {
  toggle.addEventListener('click', () => {
    const paused = flow.classList.toggle('is-paused');
    toggle.textContent = paused ? 'Animation fortsetzen' : 'Animation anhalten';
    toggle.setAttribute('aria-pressed', String(paused));
  });
}
