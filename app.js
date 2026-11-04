// m3uwatch: список каналов + AVPlay + EPG. ES5 без зависимостей, движок Tizen 4.0 не знает ES2016+.
(function () {
  'use strict';
  var ROWS = 14, OSD_MS = 3500, INFO_MS = 8000, DIGIT_MS = 1500, NOW_MS = 300, ZAP_MS = 500, RETRY_MS = 3000;
  var EPG_TTL = 6 * 3600 * 1000;
  var $ = function (id) { return document.getElementById(id); };
  var panelEl = $('panel'), listEl = $('list'), groupsEl = $('groups'), nowEl = $('now');
  var osdEl = $('osd'), osdCh = $('osd-ch'), osdProg = $('osd-prog'), osdBar = $('osd-bar'), osdFill = osdBar.firstChild;
  var rows = [], grows = [], all = [], groups = [], items = [], zl = [], fav = {}; // zl: список, по которому листают ▲▼/CH±
  var cursor = 0, top = 0, gcursor = 1, gtop = 0, col = 'c', playing = null, prev = null, pend = null, panelOn = true;
  var osdTimer, digitTimer, nowTimer, zapTimer, digits = '', seq = 0, osdHeld = false, osdInfo = false;

  function mkRows(parent, arr) {
    for (var r = 0; r < ROWS; r++) { var d = document.createElement('div'); d.className = 'row'; parent.appendChild(d); arr.push(d); }
  }
  mkRows(listEl, rows); mkRows(groupsEl, grows);
  try { var f = JSON.parse(localStorage.getItem('fav') || '[]'); for (var i = 0; i < f.length; i++) fav[f[i]] = 1; } catch (e) {}

  // ---------- плейлист ----------
  function load() {
    var cached = null;
    try { cached = localStorage.getItem('m3u'); } catch (e) {}
    if (cached) apply(cached);
    fetchText(PLAYLIST_URL || 'playlist.m3u', function (text) {
      if (text === cached) return;
      try { localStorage.setItem('m3u', text); } catch (e) {}
      apply(text);
    }, function () { if (!cached) osd('Не удалось загрузить плейлист'); });
  }
  function fetchText(url, ok, fail) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onload = function () { (x.status === 200 || x.status === 0) && x.responseText ? ok(x.responseText) : fail(); };
    x.onerror = fail;
    x.send();
  }
  function apply(text) {
    all = parseM3U(text);
    var counts = {}, names = [];
    for (var i = 0; i < all.length; i++) {
      var g = all[i].group;
      if (!g) continue;
      if (!counts[g]) { counts[g] = 0; names.push(g); }
      counts[g]++;
    }
    groups = [{ name: '★ Избранное', key: 'fav' }, { name: 'Все каналы', key: 'all', count: all.length }];
    for (var j = 0; j < names.length; j++) groups.push({ name: names[j], key: names[j], count: counts[names[j]] });
    var gk = null, gi = 1;
    try { gk = localStorage.getItem('group'); } catch (e) {}
    for (var q = 0; q < groups.length; q++) if (groups[q].key === gk) gi = q;
    setGroup(gi);
    if (playing) { // плейлист обновился: переводим ссылки на объекты нового массива
      playing = byUrl(playing.url) || playing;
      prev = prev && byUrl(prev.url);
      zl = items.indexOf(playing) >= 0 ? items : all;
      render();
    } else {
      var last = null;
      try { last = localStorage.getItem('last'); } catch (e) {}
      var c = byUrl(last);
      if (c) play(c, items.indexOf(c) >= 0 ? items : all);
    }
  }
  function byUrl(u) {
    for (var k = 0; u && k < all.length; k++) if (all[k].url === u) return all[k];
    return null;
  }
  function setGroup(gi) {
    gcursor = gi;
    var g = groups[gi];
    try { localStorage.setItem('group', g.key); } catch (e) {}
    items = g.key === 'all' ? all : all.filter(g.key === 'fav' ? function (c) { return fav[c.url]; } : function (c) { return c.group === g.key; });
    if (cursor >= items.length) cursor = 0;
    top = 0;
    render();
  }

  // ---------- виртуальные списки ----------
  function render() {
    if (cursor < top) top = cursor;
    if (cursor >= top + ROWS) top = cursor - ROWS + 1;
    for (var r = 0; r < ROWS; r++) {
      var i = top + r, c = items[i], el = rows[r];
      el.textContent = c ? (i + 1) + '  ' + c.name : '';
      el.className = 'row' + (i === cursor ? ' focus' : '') + (c && c === playing ? ' now' : '') + (c && fav[c.url] ? ' fav' : '');
    }
    if (gcursor < gtop) gtop = gcursor;
    if (gcursor >= gtop + ROWS) gtop = gcursor - ROWS + 1;
    for (var q = 0; q < ROWS; q++) {
      var gi = gtop + q, g = groups[gi], gel = grows[q];
      gel.textContent = '';
      if (g) {
        gel.appendChild(document.createTextNode(g.name + ' '));
        var cnt = g.key === 'fav' ? countFav() : g.count;
        var s = document.createElement('small'); s.textContent = cnt; gel.appendChild(s);
      }
      gel.className = 'row' + (gi === gcursor ? ' focus' : '');
    }
    panelEl.className = (panelOn ? 'on ' : '') + col;
    scheduleNow();
  }
  function countFav() { var n = 0; for (var i = 0; i < all.length; i++) if (fav[all[i].url]) n++; return n; }
  function move(d) {
    if (!items.length) return;
    cursor = (cursor + d + items.length) % items.length;
    render();
  }
  function moveGroup(d) {
    setGroup((gcursor + d + groups.length) % groups.length);
  }
  function showPanel(on) {
    panelOn = on; col = 'c';
    if (on && playing) { var i = items.indexOf(playing); if (i >= 0) cursor = i; }
    render();
  }
  function toggleFav(c) {
    if (!c) return;
    if (fav[c.url]) delete fav[c.url]; else fav[c.url] = 1;
    try { localStorage.setItem('fav', JSON.stringify(Object.keys(fav))); } catch (e) {}
    osd(fav[c.url] ? '★ Добавлен в избранное' : 'Убран из избранного');
    if (groups[gcursor].key === 'fav') setGroup(gcursor); else render();
  }

  // ---------- EPG ----------
  var epgCache = {}, epgN = 0;
  function epgFor(c, cb) {
    if (!EPG_URL || !c || !c.id) return cb(null);
    var e = epgCache[c.id];
    if (e && Date.now() - e.t < EPG_TTL) return cb(e.l);
    var url = EPG_URL + c.id.replace(/[^A-Za-z0-9_.\-]/g, '_') + '.json';
    var done = function (list) {
      if (epgN++ > 300) { epgCache = {}; epgN = 0; } // ponytail: сброс кэша вместо LRU, хватает на вечер переключений
      epgCache[c.id] = { t: Date.now(), l: list }; cb(list);
    };
    // ошибку сети не кэшируем, иначе канал останется без программы до перезапуска
    fetchText(url, function (t) { var l = []; try { l = JSON.parse(t); } catch (e) {} done(l); }, function () { cb([]); });
  }
  function nowProg(list) {
    var t = Date.now() / 1000;
    for (var i = 0; list && i < list.length; i++) if (list[i][0] <= t && t < list[i][1]) return list[i];
    return null;
  }
  function nextProg(list, p) {
    for (var i = 0; list && i < list.length; i++) if (list[i][0] >= p[1]) return list[i];
    return null;
  }
  function hm(ts) { var d = new Date(ts * 1000), h = d.getHours(), m = d.getMinutes(); return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  function scheduleNow() {
    clearTimeout(nowTimer);
    nowEl.textContent = '';
    if (!panelOn || !EPG_URL) return;
    var c = items[cursor];
    nowTimer = setTimeout(function () {
      epgFor(c, function (list) {
        if (items[cursor] !== c) return;
        var p = nowProg(list), n = p && nextProg(list, p);
        nowEl.textContent = p ? hm(p[0]) + ' ' + p[2] + (n ? '  ·  далее ' + hm(n[0]) + ' ' + n[2] : '') : (list && list.length ? 'Нет данных о текущей передаче' : '');
      });
    }, NOW_MS);
  }

  // ---------- OSD ----------
  function osdHide() { osdEl.className = ''; osdHeld = osdInfo = false; }
  function osdShow(ms) { // ms = 0: держать до следующего сообщения
    osdEl.className = 'on'; clearTimeout(osdTimer);
    osdHeld = !ms; osdInfo = false;
    if (ms) osdTimer = setTimeout(osdHide, ms);
  }
  function osd(text, hold) { osdCh.textContent = text; osdProg.textContent = ''; osdBar.className = 'off'; osdShow(hold ? 0 : OSD_MS); }
  function osdChannel(c, suffix, info) {
    osdCh.textContent = (zl.indexOf(c) + 1) + '  ' + c.name + (c.group ? '  ·  ' + c.group : '') + (suffix || '');
    osdProg.textContent = ''; osdBar.className = 'off';
    osdShow(info ? INFO_MS : OSD_MS); osdInfo = !!info;
    epgFor(c, function (list) {
      if ((playing !== c && pend !== c) || osdHeld) return;
      var p = nowProg(list);
      if (!p) return;
      var n = info && nextProg(list, p);
      osdProg.textContent = hm(p[0]) + '–' + hm(p[1]) + '  ' + p[2] + (n ? '\nдалее ' + hm(n[0]) + '  ' + n[2] : '');
      osdFill.style.width = Math.round(100 * (Date.now() / 1000 - p[0]) / (p[1] - p[0])) + '%';
      osdBar.className = '';
    });
  }

  // ---------- плеер ----------
  // list: из какого списка выбран канал (по нему потом листают ▲▼); без него остаётся текущий
  function play(c, list) {
    if (!c) return;
    clearTimeout(zapTimer); pend = null;
    if (playing && playing !== c) prev = playing;
    playing = c;
    if (list) zl = list; else if (zl.indexOf(c) < 0) zl = all;
    try { localStorage.setItem('last', c.url); } catch (e) {}
    showPanel(false);
    osdChannel(c);
    openStream(c);
  }
  function openStream(c) {
    stopPlayer();
    var my = seq; // колбэки от предыдущего открытия сверяют поколение и молчат
    try {
      webapis.avplay.open(c.url);
      webapis.avplay.setDisplayRect(0, 0, 1920, 1080);
      webapis.avplay.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
      webapis.avplay.setListener({
        onbufferingstart: function () { if (my === seq) osdChannel(c, '  ·  буферизация…'); },
        onbufferingcomplete: function () { if (my === seq) osdChannel(c); },
        onstreamcompleted: function () { if (my === seq) retry(c, my, 'Поток прервался'); },
        onerror: function (e) { if (my === seq) retry(c, my, 'Ошибка потока: ' + e); }
      });
      webapis.avplay.prepareAsync(function () {
        if (my !== seq) return;
        try { webapis.avplay.play(); } catch (e) { return retry(c, my, 'AVPlay: ' + (e.message || e)); }
        if (osdHeld) osdChannel(c); // поток вернулся: убираем сообщение об ошибке
      }, function (e) { if (my === seq) retry(c, my, 'Не удалось открыть: ' + e); });
    } catch (e) { osd('AVPlay: ' + (e.message || e), true); }
  }
  // ponytail: повторяем бесконечно раз в RETRY_MS, пока человек сам не уйдёт с канала
  function retry(c, my, msg) {
    osd(msg + '  ·  переподключаюсь…', true);
    setTimeout(function () { if (my === seq && !document.hidden) openStream(c); }, RETRY_MS);
  }
  function stopPlayer() {
    seq++;
    try {
      var s = webapis.avplay.getState();
      if (s === 'NONE') return;
      if (s !== 'IDLE') webapis.avplay.stop();
      webapis.avplay.close();
    } catch (e) {}
  }
  // OSD показываем сразу, а поток открываем, когда человек перестал листать
  function zap(d) {
    if (!zl.length) zl = items;
    if (!zl.length) return;
    var i = zl.indexOf(pend || playing);
    pend = zl[(i + d + zl.length) % zl.length];
    osdChannel(pend);
    clearTimeout(zapTimer);
    zapTimer = setTimeout(function () { play(pend); }, ZAP_MS);
  }
  function digit(n) {
    digits += n;
    osd('Канал ' + digits);
    clearTimeout(digitTimer);
    digitTimer = setTimeout(function () {
      var list = panelOn || !zl.length ? items : zl, c = list[parseInt(digits, 10) - 1];
      digits = '';
      c ? play(c, list) : osd('Нет такого канала');
    }, DIGIT_MS);
  }
  function exit() {
    stopPlayer();
    try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
  }

  // ---------- пульт ----------
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode, inG = panelOn && col === 'g';
    if (k >= 48 && k <= 57) { digit(k - 48); e.preventDefault(); return; }
    switch (k) {
      case 38: panelOn ? (inG ? moveGroup(-1) : move(-1)) : zap(-1); break;         // Up
      case 40: panelOn ? (inG ? moveGroup(1) : move(1)) : zap(1); break;            // Down
      case 37: if (!panelOn) showPanel(true); col = 'g'; render(); break;            // Left → группы
      case 39: if (!panelOn) showPanel(true); col = 'c'; render(); break;            // Right → каналы
      case 13: !panelOn ? showPanel(true) : inG ? (col = 'c', render()) : play(items[cursor], items); break; // Enter
      case 405: toggleFav(panelOn && !inG ? items[cursor] : playing); break;         // Yellow
      case 457: osdInfo && osdEl.className ? osdHide() : playing && osdChannel(playing, '', true); break; // Info
      case 427: panelOn ? move(ROWS) : zap(1); break;                                // ChannelUp: в списке страница
      case 428: panelOn ? move(-ROWS) : zap(-1); break;                              // ChannelDown
      case 10190: case 403: if (prev) play(prev); break;                             // PRE-CH / красная
      case 10073: showPanel(!panelOn || !playing); break;                            // CH LIST
      case 10009: playing ? showPanel(!panelOn) : exit(); break;                     // Return: список/видео
      default: return;
    }
    e.preventDefault();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopPlayer(); else if (playing) openStream(playing);
  });

  try {
    var keys = ['ChannelUp', 'ChannelDown', 'ChannelList', 'PreviousChannel', 'ColorF0Red', 'ColorF2Yellow', 'Info', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    for (var i = 0; i < keys.length; i++) { try { tizen.tvinputdevice.registerKey(keys[i]); } catch (e) {} }
  } catch (e) {}
  try { webapis.appcommon.setScreenSaver(webapis.appcommon.AppCommonScreenSaverState.SCREEN_SAVER_OFF); } catch (e) {}

  showPanel(true);
  load();
})();
