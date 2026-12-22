/* Limit Off OpenCode — UI logic (3 pages: Подключение / Настройка / Логи) */
'use strict';
const $ = (id) => document.getElementById(id);
const inv = (cmd, args) => window.lro.inv(cmd, args);

let CFG = null;
let lastStatus = null;
let curTp = 'warp';

const TP_SUB = {
  warp: 'нажми — WARP поднимется, и OpenCode пойдёт через него',
  wg: 'нажми — поднимется WireGuard-сервер из пула (маршруты /32 только на OpenCode)',
  ovpn: 'нажми — поднимется OpenVPN-сервер из пула (маршруты /32 только на OpenCode)',
  proxy: 'нажми — OpenCode пойдёт через твой прокси (без системных маршрутов)',
};
const TP_NAME = { warp: 'WARP', wg: 'WireGuard', ovpn: 'OpenVPN', proxy: 'Прокси' };

/* ---------- transport pills ---------- */
document.querySelectorAll('.tp').forEach((b) => {
  b.addEventListener('click', () => {
    document.querySelectorAll('.tp').forEach((x) => x.classList.toggle('on', x === b));
    curTp = b.dataset.tp;
    $('connSub').textContent = TP_SUB[curTp] || TP_SUB.warp;
    if (lastStatus) renderStatus(lastStatus);
  });
});

/* ---------- tabs ---------- */
document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
    document.querySelectorAll('.pg').forEach((p) =>
      p.classList.toggle('on', p.id === 'pg-' + t.dataset.pg)
    );
    if (t.dataset.pg === 'log') pollLog(true);
  });
});

/* ---------- helpers ---------- */
function showMsg(el, text, isErr) {
  el.textContent = text;
  el.className = 'msg' + (isErr ? ' err' : '');
  el.hidden = !text;
}
async function guard(fn) {
  try {
    const r = await fn();
    return r;
  } catch (e) {
    return { __err: String(e.message || e) };
  }
}
const isErr = (r) => !!(r && r.__err);

/* ---------- status polling (Подключение) ---------- */
function renderStatus(s) {
  if (!s) return;
  lastStatus = s;
  const w = s.warp || {};
  const active = !!s.active;
  const tp = (s.cfg && s.cfg.transport) || curTp;
  $('stWarp').textContent = w.installed
    ? w.connected
      ? 'подключён (' + (w.mode || '?') + ')'
      : 'отключён'
    : 'не установлен';
  $('stIp').textContent =
    tp === 'wg' || tp === 'ovpn'
      ? (s.cfg && s.cfg.active_tun ? 'сервер ' + s.cfg.active_tun + ' (#' + (s.cfg.pool_idx || 0) + ')' : '—')
      : tp === 'proxy'
        ? (s.cfg && s.cfg.proxy_url ? s.cfg.proxy_url : '—')
        : (w.ip || '—');
  $('stTun').textContent =
    tp === 'warp'
      ? 'WARP proxy :40000'
      : tp === 'proxy'
        ? 'через прокси (без ротации)'
        : (s.cfg && s.cfg.active_tun || 'не поднят');
  $('stTransport').textContent = TP_NAME[tp] || tp;
  $('stProbe').textContent = s.last_probe || '—';
  $('stWatch').textContent = s.watch && s.watch.on
    ? 'вкл (неудач ' + (s.watch.fails || 0) + '/10)'
    : 'выкл';
  const btn = $('bigBtn');
  btn.classList.toggle('on', active);
  const probeOk = s.last_probe && String(s.last_probe).startsWith('ok');
  if (active) {
    $('verdict').textContent = probeOk
      ? 'работает · ' + (tp === 'warp' ? (w.ip || '') : tp === 'proxy' ? (s.cfg.proxy_url || 'прокси') : (s.cfg.active_tun || 'сервер'))
      : TP_NAME[tp] + ' работает · модель ещё не отвечает';
    $('verdict').classList.toggle('bad', !probeOk);
  } else {
    $('verdict').textContent = 'выключено';
    $('verdict').classList.remove('bad');
  }
  const models = (s.cfg && s.cfg.models) || [];
  $('stModels').textContent = models.length
    ? models.map((m) => m.split('/').pop()).join(', ')
    : '—';
  $('warpSt').textContent = w.installed ? 'установлен' : 'не установлен';
}

/* persist the current transport + transport settings before turning on */
async function persistTransport() {
  const patch = {
    transport: curTp,
    wg_dir: $('wgDirIn').value.trim(),
    ovpn_dir: $('ovpnDirIn').value.trim(),
    ovpn_user: $('ovpnUserIn').value.trim(),
    ovpn_pass: $('ovpnPassIn').value,
    proxy_url: $('proxyUrlIn').value.trim(),
  };
  const r = await guard(async () => {
    const c = await inv('cmd_load_cfg', null);
    const next = Object.assign({}, c, patch);
    await inv('cmd_save_cfg', { cfg: next });
    return next;
  });
  return r;
}

async function poll() {
  const r = await guard(() => inv('cmd_status', null));
  if (!isErr(r)) renderStatus(r);
  setTimeout(poll, 2500);
}

/* ---------- big button: on / off ---------- */
$('bigBtn').addEventListener('click', async () => {
  if ($('prog').hidden === false) return; // already working
  const active = !!(lastStatus && lastStatus.active);
  $('prog').hidden = false;
  $('prog').textContent = active
    ? 'выключаю (' + TP_NAME[curTp] + '), очищаю прокси-env…'
    : curTp === 'warp'
      ? 'поднимаю WARP и проверяю модель… это секунды'
      : curTp === 'proxy'
        ? 'настраиваю прокси и проверяю модель…'
        : 'поднимаю ' + TP_NAME[curTp] + '-сервер (первый запуск может попросить права)…';
  const r = await guard(async () => {
    if (!active) await persistTransport();
    return inv(active ? 'cmd_off' : 'cmd_on', null);
  });
  $('prog').hidden = true;
  if (isErr(r)) {
    showMsg($('connMsg'), 'ошибка: ' + r.__err, true);
  } else if (!active) {
    if (r.working) {
      showMsg($('connMsg'),
        curTp === 'warp'
          ? 'обход работает: IP ' + r.ip + ' (' + (r.secs || 0).toFixed(1) + 'с)'
          : curTp === 'proxy'
            ? 'обход работает через ' + (r.proxy || '') + ' (' + (r.secs || 0).toFixed(1) + 'с)'
            : 'обход работает: сервер ' + (r.server || '') + ' (' + (r.secs || 0).toFixed(1) + 'с)');
    } else if (r.error) {
      showMsg($('connMsg'), 'не поднялось: ' + r.error, true);
    } else {
      showMsg(
        $('connMsg'),
        curTp === 'warp'
          ? 'WARP поднят (' + r.ip + '), но модель не отвечает (' + r.probe_kind + ') — лимит на этом IP? жди ротацию или жми «быстрый IP»'
          : curTp === 'proxy'
            ? 'прокси выставлен, но модель не отвечает (' + r.probe_kind + ') — IP прокси в лимите, нужен другой адрес'
            : (TP_NAME[curTp] + ': сервер ' + (r.server || '?') + ' поднят, но модель не отвечает (' + r.probe_kind + ') — автосмена будет пробовать следующие серверы',
          !r.working);
    }
  } else {
    showMsg($('connMsg'), 'выключено: ' + TP_NAME[curTp].toLowerCase() + ' остановлен, прокси-env очищен');
  }
  poll();
});

/* ---------- connection page buttons ---------- */
$('btnSwap').addEventListener('click', async () => {
  showMsg($('connMsg'), curTp === 'warp' ? 'переключаю IP WARP…' : 'следующий сервер пула…');
  const r = await guard(() => inv('cmd_reconnect', null));
  if (isErr(r)) return showMsg($('connMsg'), 'ошибка: ' + r.__err, true);
  const head =
    curTp === 'warp'
      ? 'новый IP ' + r.ip + ';'
      : curTp === 'proxy'
        ? 'проверил прокси;'
        : 'новый сервер #' + r.pool_idx + (r.server ? ' (' + r.server + ')' : '') + ';';
  showMsg(
    $('connMsg'),
    head + ' модель: ' +
      (r.probe_ok ? 'отвечает ✓ (' + r.probe_secs.toFixed(1) + 'с)' : r.probe_kind)
  );
  poll();
});

$('btnBest').addEventListener('click', async () => {
  showMsg(
    $('connMsg'),
    curTp === 'warp'
      ? 'подбираю быстрый IP (до 5 переключений + проба)… ~1 мин'
      : curTp === 'proxy'
        ? 'проверяю прокси…'
        : 'подбираю быстрый сервер пула (до 5 переключений)…'
  );
  const r = await guard(() => inv('cmd_best_pick', null));
  if (isErr(r)) return showMsg($('connMsg'), 'ошибка: ' + r.__err, true);
  showMsg(
    $('connMsg'),
    r.ok
      ? curTp === 'warp'
        ? 'лучший IP: ' + r.ip + ' (' + r.secs.toFixed(1) + 'с, попыток: ' + r.tries + ')'
        : curTp === 'proxy'
          ? 'прокси отвечает ✓'
          : 'лучший сервер #' + r.pool_idx + ' (' + r.secs.toFixed(1) + 'с, попыток: ' + r.tries + ')'
      : 'ни один не отдал модель — лимит на аккаунте (таймер) или транспорт не подключён',
    !r.ok
  );
  poll();
});

$('btnProbe').addEventListener('click', async () => {
  showMsg($('connMsg'), 'проверяю модель…');
  const r = await guard(() => inv('cmd_probe_now', null));
  if (isErr(r)) return showMsg($('connMsg'), 'ошибка: ' + r.__err, true);
  const lines = (r.per || [])
    .map((p) => (p.ok ? '✓ ' : '✗ ') + p.model + ' (' + p.kind + ', ' + p.secs.toFixed(1) + 'с)')
    .join('\n');
  showMsg($('connMsg'), 'проверка: ' + (r.ok ? 'OK' : r.kind) + '\n' + lines, !r.ok);
  poll();
});

/* ---------- settings page ---------- */
$('btnCfgSave').addEventListener('click', async () => {
  const models = $('modelsIn')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const patch = {
    models: models,
    transport: curTp,
    wg_dir: $('wgDirIn').value.trim(),
    ovpn_dir: $('ovpnDirIn').value.trim(),
    ovpn_user: $('ovpnUserIn').value.trim(),
    ovpn_pass: $('ovpnPassIn').value,
    proxy_url: $('proxyUrlIn').value.trim(),
  };
  const r = await guard(async () => {
    CFG = await inv('cmd_load_cfg', null);
    const next = Object.assign({}, CFG, patch);
    await inv('cmd_save_cfg', { cfg: next });
    CFG = next;
  });
  if (isErr(r)) return showMsg($('cfgOut'), 'ошибка: ' + r.__err, true);
  showMsg($('cfgOut'), 'сохранено: модели (' + (models.length || 'нет') + '), транспорт ' + TP_NAME[curTp] +
    (models.length ? '\n' + models.join('\n') : ''));
});

$('btnWarpInstall').addEventListener('click', async () => {
  showMsg($('cfgOut'), 'устанавливаю WARP (winget, 1–2 мин)…');
  const r = await guard(() => inv('cmd_warp_install', null));
  if (isErr(r)) return showMsg($('cfgOut'), 'ошибка: ' + r.__err, true);
  showMsg($('cfgOut'), r.msg, !/✓/.test(r.msg));
  poll();
});

/* ---------- logs page ---------- */
let logTimer = null;
async function pollLog(initial) {
  const r = await guard(() => inv('cmd_ui_log', { n: 300 }));
  if (!isErr(r)) {
    const lines = (r && r.length ? r : []).join('\n');
    const pre = $('logPre');
    const nearBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 60;
    pre.textContent = lines || 'пока пусто — включи обход на «Подключение»';
    if (nearBottom || initial) pre.scrollTop = pre.scrollHeight;
  }
}
function armLog() {
  if (logTimer) return;
  pollLog(false);
  logTimer = setInterval(() => pollLog(false), 2000);
}
function disarmLog() {
  if (logTimer) {
    clearInterval(logTimer);
    logTimer = null;
  }
}
// keep polling only while the log page is visible
setInterval(() => {
  if (document.querySelector('.tab.on') && document.querySelector('.tab.on').dataset.pg === 'log') {
    armLog();
  } else {
    disarmLog();
  }
}, 1000);

$('btnLogCopy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('logPre').textContent);
    showMsg($('connMsg'), 'логи скопированы');
  } catch (e) {
    showMsg($('connMsg'), 'копирование: ' + String(e), true);
  }
});
$('btnLogClear').addEventListener('click', async () => {
  await guard(() => inv('cmd_log_clear', null));
  pollLog(true);
});

/* ---------- init ---------- */
(async function init() {
  const r = await guard(() => inv('cmd_load_cfg', null));
  if (!isErr(r)) {
    CFG = r;
    $('modelsIn').value = ((CFG.models || [])).join('\n');
    $('wgDirIn').value = CFG.wg_dir || '';
    $('ovpnDirIn').value = CFG.ovpn_dir || '';
    $('ovpnUserIn').value = CFG.ovpn_user || '';
    $('ovpnPassIn').value = CFG.ovpn_pass || '';
    $('proxyUrlIn').value = CFG.proxy_url || '';
    curTp = CFG.transport || 'warp';
    document.querySelectorAll('.tp').forEach((b) =>
      b.classList.toggle('on', b.dataset.tp === curTp)
    );
    $('connSub').textContent = TP_SUB[curTp] || TP_SUB.warp;
  }
  poll();
})();
