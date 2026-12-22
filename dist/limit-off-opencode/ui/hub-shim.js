/* Limit Off OpenCode — UI transport shim.
 *
 * Two hosts:
 *  1) Tauri window: window.__TAURI_INTERNALS__.invoke is present → use it.
 *  2) Hub plugin: the hub opens the UI in an iframe at
 *     http://127.0.0.1:<port>/?port=<port> (port is written by the exe).
 *     There is no Tauri, so every inv() is delegated to
 *     POST http://127.0.0.1:<port>/call  body {cmd, args} → {ok} | {error}.
 *
 * Exposes a single async function window.lro.inv(cmd, args).
 */
(function () {
  function hasTauri() {
    return !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke);
  }

  function apiBase() {
    // ?port=N in the URL is the authoritative source (hub layout)
    var m = location.search.match(/[?&]port=(\d+)/);
    if (m) return 'http://127.0.0.1:' + m[1];
    // same-origin fallback: the page itself is served by the app's HTTP server
    if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
      return location.origin;
    }
    return null;
  }

  async function httpInv(cmd, args) {
    var base = apiBase();
    if (!base) {
      throw new Error(
        'no transport: not a Tauri window and no ?port=N. ' +
          'Reinstall the plugin from the hub Marketplace (Enable → Open).'
      );
    }
    var r = await fetch(base + '/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd: cmd, args: args || null }),
    });
    var j;
    try {
      j = await r.json();
    } catch (e) {
      throw new Error('backend ' + r.status + ' on ' + base + ' (is the plugin running?)');
    }
    if (r.status >= 500 || j.error) {
      throw new Error(typeof j.error === 'string' ? j.error : JSON.stringify(j.error));
    }
    return j.ok;
  }

  window.lro = {
    inv: function (cmd, args) {
      if (hasTauri()) {
        return window.__TAURI_INTERNALS__.invoke(cmd, args || {});
      }
      return httpInv(cmd, args);
    },
    isHub: function () {
      return !hasTauri();
    },
  };
})();
