// Passwörter aus dem Zufallsgenerator des Browsers. Kein DOM, kein Netzwerk.

export const CHARSETS = Object.freeze({
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!#$%&*+-=?@_',
});
/** Zeichen, die sich je nach Schrift kaum unterscheiden lassen. */
export const AMBIGUOUS = 'lI1O0';
export const MIN_LENGTH = 8;
export const MAX_LENGTH = 128;

/** Gleichverteilte Zufallszahl in [0, limit). Werte außerhalb eines Vielfachen von limit werden verworfen. */
export function randomIndex(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 0x100000000) throw new RangeError('limit');
  const ceiling = Math.floor(0x100000000 / limit) * limit;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < ceiling) return buffer[0] % limit;
  }
}

/** Gewählte Zeichenvorräte als Liste von Zeichenketten. */
export function alphabets({ lower = true, upper = true, digits = true, symbols = true, avoidAmbiguous = false } = {}) {
  const chosen = { lower, upper, digits, symbols };
  return Object.keys(CHARSETS)
    .filter((name) => chosen[name])
    .map((name) => (avoidAmbiguous ? [...CHARSETS[name]].filter((char) => !AMBIGUOUS.includes(char)).join('') : CHARSETS[name]));
}

/**
 * Erzeugt ein Passwort. Aus jeder gewählten Zeichenart ist mindestens ein Zeichen enthalten,
 * die Reihenfolge ist zufällig.
 */
export function generatePassword(options = {}) {
  const length = options.length ?? 20;
  const sets = alphabets(options);
  if (sets.length === 0) throw new RangeError('Keine Zeichenart gewählt.');
  if (!Number.isInteger(length) || length < MIN_LENGTH || length > MAX_LENGTH) throw new RangeError('Länge');
  const all = sets.join('');
  const chars = sets.map((set) => set[randomIndex(set.length)]);
  while (chars.length < length) chars.push(all[randomIndex(all.length)]);
  // Fisher-Yates, damit die Pflichtzeichen nicht vorn stehen.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Ungefähre Stärke in Bit: Länge mal Zweierlogarithmus des Zeichenvorrats. */
export function strengthBits(options = {}) {
  const size = alphabets(options).join('').length;
  return size === 0 ? 0 : Math.floor((options.length ?? 20) * Math.log2(size));
}
