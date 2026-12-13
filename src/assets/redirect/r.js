/**
 * Ponte pubblico per i link di recensione WhatsApp.
 *
 * Il link mostrato al paziente è:
 *   https://link.allmedfisio.it/r/<nome-paziente>/<hash>
 *
 * Questa pagina inoltra lo stesso percorso al backend on-prem, che registra
 * il click e reindirizza alla landing ufficiale. Il percorso è validato e la
 * destinazione è fissa: non è un open redirect.
 */
(function () {
  // Backend on-prem esposto dal Tailscale Funnel. Aggiornare se cambia.
  var BACKEND = 'https://desk.taild8427a.ts.net:10000';
  var FALLBACK = 'https://www.allmedfisio.it/';
  var path = window.location.pathname;
  var match = /^\/r\/([A-Za-z0-9-]{1,60})\/([a-f0-9]{8,64})\/?$/i.exec(path);
  var fallback = document.getElementById('fallback');

  if (!match) {
    if (fallback) fallback.href = FALLBACK;
    window.location.replace(FALLBACK);
    return;
  }

  var target =
    BACKEND +
    '/r/' +
    encodeURIComponent(match[1]) +
    '/' +
    encodeURIComponent(match[2]) +
    window.location.search;

  if (fallback) fallback.href = target;
  window.location.replace(target);
})();
