// Kurzer Film nach dem Klick auf „Verschlüsseln“: Der Inhalt zieht sich in ein Paket, das Paket wird
// verschlossen, aus dem Paket wird die Adresse, aus dem Schlüssel der geheime Teil, beides ergibt den Link.
// Der Film läuft neben der eigentlichen Arbeit her und wartet verschlossen, bis der Upload fertig ist.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const ACTS = ['is-loading', 'is-on', 'is-gather', 'is-closed', 'is-locked', 'is-keyed', 'is-wait', 'is-link', 'is-joined', 'is-out', 'is-skip'];

/** Kein Film, wenn weniger Bewegung gewünscht ist oder der Browser die nötige Schnittstelle nicht hat. */
export function filmAvailable() {
  return typeof Element.prototype.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Startet den Film. sources: Elemente des Formulars, die ins Paket gezogen werden.
 * Rückgabe: setProgress(Anteil), finish({address, secret, target, reveal}), abort().
 */
export function startFilm(root, sources) {
  const part = (name) => root.querySelector(`.film__${name}`);
  const pack = part('pack');
  const row = part('row');
  const caption = part('caption');
  const meter = part('meter');
  const skipButton = part('skip');
  const animations = [];
  const bits = [];
  const waiters = new Set();
  let skipped = false;
  let ended = false;
  let finishing = false;
  let uploaded = 0;
  let shown = 0;

  const act = (name) => root.classList.add(name);
  const say = (text) => {
    caption.textContent = text;
  };
  /** Pause, die ein Überspringen sofort beendet. */
  const wait = (ms) =>
    skipped || ended
      ? Promise.resolve()
      : new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            waiters.delete(done);
            resolve();
          };
          const timer = setTimeout(done, ms);
          waiters.add(done);
        });
  const release = () => {
    for (const animation of animations) {
      try {
        animation.finish();
      } catch {
        // bereits beendet
      }
    }
    for (const done of [...waiters]) done();
  };
  const skip = () => {
    if (skipped || ended) return;
    skipped = true;
    act('is-skip');
    release();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') skip();
  };

  function cleanup() {
    if (ended) return;
    ended = true;
    for (const done of [...waiters]) done();
    for (const animation of animations) animation.cancel();
    for (const bit of bits) bit.remove();
    root.hidden = true;
    root.classList.remove(...ACTS);
    meter.style.removeProperty('--p');
    for (const text of root.querySelectorAll('.film__text')) text.textContent = '';
    say('');
    skipButton.removeEventListener('click', skip);
    document.removeEventListener('keydown', onKey);
  }

  /** Kleine Splitter, die von einem Formularteil ins Paket fliegen. */
  function spawnBits(rect, target, delay) {
    for (let i = 0; i < 4; i++) {
      const bit = document.createElement('span');
      bit.className = 'film__bit';
      const x = rect.left + rect.width * (0.15 + 0.7 * Math.random());
      const y = rect.top + rect.height * (0.15 + 0.7 * Math.random());
      bit.style.left = `${x}px`;
      bit.style.top = `${y}px`;
      root.append(bit);
      bits.push(bit);
      animations.push(
        bit.animate(
          [
            { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 },
            { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.2 },
            { transform: `translate(${target.x - x}px,${target.y - y}px) scale(.3)`, opacity: 0.9, offset: 0.92 },
            { transform: `translate(${target.x - x}px,${target.y - y}px) scale(0)`, opacity: 0 },
          ],
          { duration: 520 + i * 50, delay: delay + 60 + i * 40, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'both' },
        ),
      );
    }
  }

  /** Zufällige Zeichen, die sich von links nach rechts zum echten Wert auflösen. */
  function scramble(element, final, duration) {
    const started = performance.now();
    const step = (now) => {
      if (ended) return;
      const progress = skipped ? 1 : Math.min(1, (now - started) / duration);
      const fixed = Math.floor(progress * final.length);
      let text = final.slice(0, fixed);
      for (let i = fixed; i < final.length; i++) {
        text += /[A-Za-z0-9_-]/.test(final[i]) ? ALPHABET[Math.floor(Math.random() * ALPHABET.length)] : final[i];
      }
      element.textContent = text;
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Statusanzeige unter dem Paket: läuft gleichmäßig von 0 bis 100 %, aber nie schneller als die Arbeit.
  // Das Verschlüsseln zählt als erstes Drittel, der Upload als Rest.
  const started = performance.now();
  const RAMP_MS = 2400;
  const tick = (now) => {
    if (ended) return;
    const allowed = finishing ? 1 : 0.3 + 0.65 * uploaded;
    shown = skipped && finishing ? 1 : Math.max(shown, Math.min(allowed, (now - started) / RAMP_MS));
    meter.style.setProperty('--p', String(shown));
    if (root.classList.contains('is-loading')) say(`Wird verschlüsselt … ${Math.round(shown * 100)} %`);
    requestAnimationFrame(tick);
  };

  root.classList.remove(...ACTS);
  root.hidden = false;
  void root.offsetWidth; // Ausgangszustand festhalten, damit die Übergänge anlaufen
  act('is-on');
  act('is-loading');
  requestAnimationFrame(tick);
  skipButton.addEventListener('click', skip);
  document.addEventListener('keydown', onKey);
  root.focus({ preventScroll: true });

  // Erster Teil: einpacken, verschließen, Schlüssel abziehen.
  const intro = (async () => {
    await wait(200);
    if (ended) return;
    const box = pack.getBoundingClientRect();
    const target = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    act('is-gather');
    let index = 0;
    for (const element of sources) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const dx = target.x - (rect.left + rect.width / 2);
      const dy = target.y - (rect.top + rect.height / 2);
      animations.push(
        element.animate(
          [
            { transform: 'none', opacity: 1 },
            { transform: `translate(${dx * 0.08}px,${dy * 0.08}px) scale(.96)`, opacity: 1, offset: 0.25 },
            { transform: `translate(${dx}px,${dy}px) scale(.04)`, opacity: 0 },
          ],
          { duration: 520, delay: index * 55, easing: 'cubic-bezier(.55,0,.8,.35)', fill: 'forwards' },
        ),
      );
      spawnBits(rect, target, index * 55);
      index++;
    }
    await wait(520 + index * 55);
    act('is-closed');
    await wait(300);
    act('is-locked');
    await wait(430);
    act('is-keyed');
    await wait(520);
    if (!finishing && !ended) act('is-wait');
  })();

  return {
    /** Tatsächlicher Fortschritt des Uploads (0 bis 1). Die Anzeige läuft ihm nie voraus. */
    setProgress(fraction) {
      if (ended) return;
      uploaded = Math.max(uploaded, Math.max(0, Math.min(1, fraction ?? 0)));
    },

    /** Die Arbeit ist getan: Film zu Ende spielen und in die Ergebnisansicht überblenden. Wirft nie. */
    async finish({ address, secret, target, reveal }) {
      finishing = true;
      uploaded = 1;
      try {
        await intro;
        // Die Anzeige läuft sichtbar bis 100 %, bevor das Paket zum Link wird.
        while (!ended && !skipped && shown < 1) await wait(40);
        if (!skipped) await wait(180);
        root.classList.remove('is-loading');
        say('');
        if (!ended) {
          root.classList.remove('is-wait');
          act('is-link');
          scramble(part('address'), address, 600);
          scramble(part('secret'), secret, 600);
          await wait(800);
          act('is-joined');
          await wait(600);
        }
      } catch {
        // Der Film darf das Ergebnis nie verhindern.
      }
      reveal();
      if (ended) return;
      try {
        act('is-out');
        const from = row.getBoundingClientRect();
        const to = target.getBoundingClientRect();
        const visible = to.width > 0 && to.bottom > 0 && to.top < window.innerHeight;
        if (!skipped && visible && from.width > 0) {
          // Der zusammengesetzte Link fliegt in das Feld der Ergebnisansicht.
          const move = `translate(${to.left - from.left}px,${to.top - from.top}px) scale(${to.width / from.width},${to.height / from.height})`;
          const landing = row.animate(
            [
              { transform: 'none', opacity: 1 },
              { transform: move, opacity: 1, offset: 0.8 },
              { transform: move, opacity: 0 },
            ],
            { duration: 500, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'forwards' },
          );
          animations.push(landing);
          await landing.finished.catch(() => {});
        }
      } finally {
        cleanup();
      }
    },

    /** Abbruch bei einem Fehler: Formular kommt unverändert zurück. */
    abort: cleanup,
  };
}
