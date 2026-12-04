// Gemeinsame Bedienlogik des Passwort-Generators (Unterseite und Dialog auf der Startseite).

import { generatePassword, strengthBits } from './passwords.js';
import { show } from './dom.js';

function strengthLabel(bits) {
  if (bits < 50) return ['schwach', 1];
  if (bits < 75) return ['ordentlich', 2];
  if (bits < 100) return ['stark', 3];
  return ['sehr stark', 4];
}

/**
 * Verbindet die Bedienelemente unterhalb von root (per data-gen="…") mit dem Generator.
 * Rückgabe: regenerate() erzeugt neu, value() liefert das aktuelle Passwort, clear() leert die Anzeige.
 * buttons: Schaltflächen, die ohne gültige Auswahl gesperrt werden.
 */
export function setupGenerator(root, buttons = []) {
  const part = (name) => root.querySelector(`[data-gen="${name}"]`);
  const output = part('output');
  const length = part('length');
  const sets = ['lower', 'upper', 'digits', 'symbols', 'avoidAmbiguous'];
  let current = '';

  function regenerate() {
    const options = { length: Number(length.value) };
    for (const name of sets) options[name] = part(name).checked;
    part('length-value').textContent = String(options.length);
    const valid = options.lower || options.upper || options.digits || options.symbols;
    show(part('error'), !valid);
    for (const button of buttons) button.disabled = !valid;
    if (!valid) {
      clear();
      return;
    }
    current = generatePassword(options);
    output.textContent = current;
    const bits = strengthBits(options);
    const [label, level] = strengthLabel(bits);
    part('strength').dataset.level = String(level);
    part('strength-text').textContent = `${label} · rund ${bits} Bit`;
  }

  function clear() {
    current = '';
    output.textContent = '';
    part('strength').dataset.level = '0';
    part('strength-text').textContent = '';
  }

  length.addEventListener('input', regenerate);
  for (const name of sets) part(name).addEventListener('change', regenerate);
  return { regenerate, clear, value: () => current };
}
