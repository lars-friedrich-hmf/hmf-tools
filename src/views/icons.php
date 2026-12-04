<?php
/**
 * Kleine Linien-Icons als eingebettetes SVG (keine fremden Quellen, keine Inline-Stile).
 * Rückgabe: Funktion, die zu einem Namen das SVG liefert.
 */
return static function (string $name): string {
    $paths = [
        'link' => '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
        'lock' => '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
        'atom' => '<circle cx="12" cy="12" r="1.4"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)"/>',
        'clock' => '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2.5"/><path d="M9.5 3h5"/>',
        'shield' => '<path d="M12 3l7 3v5.5c0 4.3-2.9 7.8-7 9.5-4.1-1.7-7-5.2-7-9.5V6z"/><path d="M9 12l2.2 2.2 4-4.2"/>',
        'key' => '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5"/><path d="M16 6.5l2.5 2.5"/><path d="M13.5 9l2 2"/>',
        'upload' => '<path d="M12 16V5"/><path d="M7.5 9.5L12 5l4.5 4.5"/><path d="M5 19h14"/>',
        'server' => '<rect x="4" y="4" width="16" height="7" rx="1.2"/><rect x="4" y="13" width="16" height="7" rx="1.2"/><path d="M7.5 7.5h.01"/><path d="M7.5 16.5h.01"/>',
        'user' => '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>',
        'check' => '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7 5.3-5.6"/>',
        'unlock' => '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 7.5-1.9"/>',
        'trash' => '<path d="M4.5 7h15"/><path d="M9.5 7V4.500h5V7"/><path d="M6.5 7l.8 12.500h9.400L17.5 7"/><path d="M10 11v5"/><path d="M14 11v5"/>',
        'alert' => '<path d="M12 4l9 15.500H3z"/><path d="M12 10v4.5"/><path d="M12 17.200h.01"/>',
        'info' => '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.800h.01"/>',
        'eye' => '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.500S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
        'eye-off' => '<path d="M4 4l16 16"/><path d="M9.5 5.900A9.8 9.8 0 0 1 12 5.500c6 0 9.5 6.5 9.5 6.500a17 17 0 0 1-3 3.7"/><path d="M6.3 7.700A17 17 0 0 0 2.5 12s3.5 6.5 9.5 6.500c1.4 0 2.6-.3 3.7-.8"/>',
        'code' => '<path d="M8.5 7.500L4 12l4.5 4.5"/><path d="M15.5 7.500L20 12l-4.5 4.5"/><path d="M13.5 5l-3 14"/>',
        'fork' => '<circle cx="6.5" cy="5" r="2"/><circle cx="17.5" cy="5" r="2"/><circle cx="12" cy="19" r="2"/><path d="M6.5 7v2.5a3 3 0 0 0 3 3h5a3 3 0 0 0 3-3V7"/><path d="M12 12.5V17"/>',
        'file' => '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>',
    ];

    // Gefüllte Zeichen (GitHub-Marke aus Octicons, MIT-Lizenz).
    $filled = [
        'github' => ['0 0 16 16', '<path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/>'],
    ];
    if (isset($filled[$name])) {
        return '<svg class="ico ico--fill" viewBox="' . $filled[$name][0] . '" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">' . $filled[$name][1] . '</svg>';
    }

    return '<svg class="ico" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
        . ($paths[$name] ?? '') . '</svg>';
};
