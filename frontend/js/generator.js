// Passwort-Generator: erzeugt Passwörter im Browser. Diese Seite sendet nichts an den Server.

import { setupGenerator } from './generator-ui.js';
import { $, bindCopy } from './dom.js';

const generator = setupGenerator($('#generator'), [$('#copy'), $('#regenerate')]);
$('#regenerate').addEventListener('click', generator.regenerate);
$('#options').addEventListener('submit', (event) => event.preventDefault());
bindCopy($('#copy'), generator.value, $('#copy-status'), 'Passwort kopiert.');

generator.regenerate();
