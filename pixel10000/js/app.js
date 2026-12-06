/* PIXEL 10000 — интерфейс, маркет, оплата (демо) */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var NF = new Intl.NumberFormat('ru-RU');

  function fmtInt(n) { return NF.format(Math.round(Number(n) || 0)); }
  function fmtMoney(n) { return fmtInt(Math.max(0, Math.round(Number(n) || 0))) + ' ₽'; }
  function fmtNum1(n) { return (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('ru-RU', { maximumFractionDigits: 1 }); }
  function fmtPerPx(n) { return fmtNum1(n) + ' ₽/px'; }
  function sizeLabel(p) {
    var area = Store.area(p);
    if (p.parts && p.parts.length > 1) {
      return 'единая территория · ' + fmtInt(area) + ' px';
    }
    return p.w + ' × ' + p.h + ' px';
  }
  function fmtCompact(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млн ₽';
    if (n >= 1e3) return (n / 1e3).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' тыс. ₽';
    return fmtMoney(n);
  }
  function fmtScale(s) {
    var p = s * 100;
    if (p >= 100) return Math.round(p) + '%';
    if (p >= 10) return Math.round(p) + '%';
    return p.toFixed(1) + '%';
  }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeColor(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : '#22d3ee'; }
  function safeUrl(u) {
    if (!u) return '';
    try {
      var url = new URL(u, window.location.href);
      return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : '';
    } catch (e) { return ''; }
  }
  function normalizeLink(v) {
    v = String(v || '').trim();
    if (!v) return '';
    if (!/^[a-z]+:\/\//i.test(v)) v = 'https://' + v;
    try {
      var u = new URL(v);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : false;
    } catch (e) { return false; }
  }
  function timeAgo(ts) {
    var d = Date.now() - ts;
    if (d < 60000) return 'только что';
    var m = Math.floor(d / 60000);
    if (m < 60) return m + ' мин назад';
    var h = Math.floor(m / 60);
    if (h < 24) return h + ' ч назад';
    var days = Math.floor(h / 24);
    if (days < 7) return days + ' дн назад';
    return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
  function plural(n, one, few, many) {
    n = Math.abs(n) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 > 1 && n1 < 5) return few;
    if (n1 === 1) return one;
    return many;
  }

  var state = null;
  var map = null;
  var selection = null;
  var selectionError = null;
  var selectedColor = '#22d3ee';
  var artLastColor = '#0b0d09';
  var marketSort = 'price-asc';
  var currentScale = 0.35;
  var lastHover = null;
  var modalCleanup = null;

  var el = {};

  function cacheEls() {
    [
      'sidebar', 'mapWrap', 'map', 'minimap', 'mapTip', 'coords', 'scalebar', 'onboardClose',
      'mapOnboard', 'toolSelect', 'toolPan', 'zoomIn', 'zoomOut', 'fitBtn', 'exportBtn',
      'statSold', 'statAvg', 'statMedian', 'fillbar', 'fillPct', 'tabMarketCount', 'tabMyCount',
      'selX', 'selY', 'selW', 'selH', 'selArea', 'selPrice', 'selError', 'selHint',
      'buyTitle', 'buyLink', 'buyPalette', 'buyBtn',
      'mAvg', 'mMedian', 'mCount', 'mVolume', 'hist', 'histMin', 'histMax', 'marketSort',
      'marketList', 'salesList', 'mePlots', 'mePixels', 'meSpent', 'meEarned', 'myList',
      'myEmpty', 'mySalesList', 'emptyBuyBtn', 'helpBtn', 'mobilePanelBtn', 'panelScrim',
      'walletBalance', 'walletTopUp', 'topBalance', 'topBalanceBtn',
      'userBtn', 'userName', 'userAvatar',
      'toasts', 'modal', 'modalCard'
    ].forEach(function (id) { el[id] = document.getElementById(id); });
  }

  /* ---------- init ---------- */
  var pollTimer = null;
  var booted = false;

  function init() {
    cacheEls();
    initPalette();
    initTabs();
    initSelectionInputs();
    initMapTools();
    initEvents();

    Store.loadState().then(boot).catch(showServerError);
  }

  function boot() {
    if (booted) return;
    booted = true;
    state = Store.state;

    map = new PixelMap(el.map, el.minimap, {
      store: Store,
      onSelection: onMapSelection,
      onPlotClick: function (plot) { openPlotById(plot.id); },
      onHover: onMapHover,
      onCamera: onCamera
    });
    window.PixelApp = { map: map, refreshAll: refreshAll, openPlotById: openPlotById, toast: toast };

    refreshAll();
    setMode('select');
    onCamera(map.cam);
    startPolling();

    try {
      if (localStorage.getItem('pixel10000.onboard') === '1') el.mapOnboard.classList.add('hidden');
    } catch (e) { /* ignore */ }

    if (!Store.isAuthed()) {
      setTimeout(function () {
        toast('Войдите или создайте аккаунт, чтобы покупать пиксели', 'info');
      }, 700);
    }
  }

  function showServerError(err) {
    console.error(err);
    var viaFile = window.location.protocol !== 'http:' && window.location.protocol !== 'https:';
    var html = '<div class="modal-head"><div><h3>Нет связи с сервером</h3>'
      + '<p>' + (viaFile ? 'Сайт открыт как файл, а общая карта работает через сервер.' : 'Сервер не отвечает.') + '</p></div></div>'
      + '<p class="auth-text">' + (viaFile
        ? 'Запустите <b>open.bat</b> в папке проекта и откройте <b>http://localhost:8080</b>.'
        : 'Проверьте, что сервер запущен, затем повторите попытку.') + '</p>'
      + '<div class="modal-actions"><button type="button" class="btn btn-primary" id="retryBtn">Повторить</button></div>';
    openModal(html);
    var retry = document.getElementById('retryBtn');
    if (retry) retry.addEventListener('click', function () { window.location.reload(); });
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(function () {
      if (document.hidden) return;
      Store.refreshState().then(function (changed) {
        if (changed) refreshAll();
      }).catch(function () { /* сервер временно недоступен — ждём следующий тик */ });
    }, 4000);
  }

  /* ---------- map callbacks ---------- */
  function onMapSelection(sel, err) {
    selection = sel;
    selectionError = err;
    var active = document.activeElement;
    var typingCoords = active && (active === el.selX || active === el.selY || active === el.selW || active === el.selH);
    if (!typingCoords) syncSelectionInputs(sel);
    renderSelection();
    if (sel && !err) hideOnboard();
  }

  function syncSelectionInputs(sel) {
    el.selX.value = sel ? sel.x : '';
    el.selY.value = sel ? sel.y : '';
    el.selW.value = sel ? sel.w : '';
    el.selH.value = sel ? sel.h : '';
  }

  function onCamera(cam) {
    currentScale = cam.scale;
    updateCoords(lastHover);
    updateScalebar(cam.scale);
  }

  function onMapHover(pt, plot) {
    lastHover = pt;
    updateCoords(pt);
    var tip = el.mapTip;
    if (!pt || !plot) { tip.hidden = true; return; }

    var area = Store.area(plot);
    var mine = Store.isMine(plot);
    var html = '<b>' + esc(plot.title) + '</b>'
      + '<span>' + plot.w + ' × ' + plot.h + ' px · ' + fmtInt(area) + ' px</span>'
      + '<span>владелец: ' + esc(plot.owner.name) + '</span>';
    var lots = Store.lotsOf(plot);
    if (plot.listing) {
      html += '<span class="tip-sale">продаётся · ' + fmtPerPx(plot.listing.total / area) + ' · ' + fmtMoney(plot.listing.total) + '</span>';
    } else if (lots.length) {
      var minPer = lots[0].pricePerPx;
      var lotsArea = 0;
      lots.forEach(function (l) {
        lotsArea += l.w * l.h;
        if (l.pricePerPx < minPer) minPer = l.pricePerPx;
      });
      html += '<span class="tip-sale">на продаже ' + fmtInt(lotsArea) + ' px · от ' + fmtPerPx(minPer) + '</span>';
      if (mine) html += '<span class="tip-own">ваш единый участок</span>';
    } else if (mine) {
      html += '<span class="tip-own">ваш участок</span>';
    } else {
      html += '<span>не продаётся</span>';
    }
    tip.innerHTML = html;
    tip.hidden = false;

    var wrapRect = el.mapWrap.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var tx = pt.sx + 16, ty = pt.sy + 16;
    if (tx + tw > wrapRect.width - 10) tx = pt.sx - tw - 14;
    if (ty + th > wrapRect.height - 10) ty = pt.sy - th - 14;
    tip.style.left = Math.max(8, tx) + 'px';
    tip.style.top = Math.max(8, ty) + 'px';
  }

  function updateCoords(pt) {
    var x = pt ? pt.x : map.cam.x;
    var y = pt ? pt.y : map.cam.y;
    el.coords.textContent = 'X ' + fmtInt(x) + ' · Y ' + fmtInt(y) + ' · ' + fmtScale(currentScale);
  }

  function updateScalebar(scale) {
    var candidates = [1, 2, 5];
    var worldLen = 10000;
    var found = false;
    for (var exp = -1; exp <= 4 && !found; exp++) {
      for (var i = 0; i < candidates.length; i++) {
        var v = candidates[i] * Math.pow(10, exp);
        if (v * scale >= 60) { worldLen = v; found = true; break; }
      }
    }
    var px = Math.min(170, worldLen * scale);
    el.scalebar.style.width = px + 'px';
    el.scalebar.querySelector('span').textContent = fmtInt(worldLen) + ' px';
  }

  /* ---------- palette ---------- */
  function buildPalette(container, selected, onPick) {
    container.innerHTML = Store.PALETTE.map(function (c) {
      return '<button type="button" class="swatch' + (c === selected ? ' active' : '') + '" '
        + 'data-color="' + c + '" style="--c:' + c + '" title="' + c + '" aria-label="Цвет ' + c + '"></button>';
    }).join('');
    container.addEventListener('click', function (e) {
      var btn = e.target.closest('.swatch');
      if (!btn) return;
      $$('.swatch', container).forEach(function (s) { s.classList.toggle('active', s === btn); });
      onPick(btn.getAttribute('data-color'));
    });
  }

  function initPalette() {
    buildPalette(el.buyPalette, selectedColor, function (c) { selectedColor = c; });
  }

  /* ---------- tabs ---------- */
  function initTabs() {
    $$('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { setTab(btn.getAttribute('data-tab')); });
    });
    el.emptyBuyBtn.addEventListener('click', function () {
      setTab('buy');
      if (window.innerWidth <= 900) closePanel();
    });
  }

  function setTab(name) {
    $$('.tab-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    $$('.tab-pane').forEach(function (p) { p.classList.toggle('active', p.id === 'tab-' + name); });
    var panelBody = document.querySelector('.panel-body');
    if (panelBody) panelBody.scrollTop = 0;
    if (name === 'market') renderMarket();
    if (name === 'my') renderMy();
  }

  /* ---------- selection ---------- */
  function initSelectionInputs() {
    ['selX', 'selY', 'selW', 'selH'].forEach(function (id) {
      var input = el[id];
      input.addEventListener('input', onSelectionInput);
      input.addEventListener('change', onSelectionInput);
      input.addEventListener('blur', function () {
        if (input.value === '' && selection) syncSelectionInputs(selection);
      });
    });
    el.buyBtn.addEventListener('click', buySelection);
  }

  function onSelectionInput() {
    var x = parseInt(el.selX.value, 10);
    var y = parseInt(el.selY.value, 10);
    var w = parseInt(el.selW.value, 10);
    var h = parseInt(el.selH.value, 10);
    if (isNaN(x) || isNaN(y) || isNaN(w) || isNaN(h)) return;
    if (w < 1 || h < 1) return;
    var rect = { x: x, y: y, w: w, h: h };
    selection = rect;
    selectionError = null;
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > Store.WORLD || rect.y + rect.h > Store.WORLD) {
      selectionError = 'Участок выходит за границы холста';
    } else if (!Store.rectFree(rect)) {
      selectionError = 'Это место уже занято';
    }
    map.setSelection(rect, false);
    renderSelection();
  }

  function renderSelection() {
    var has = !!selection;
    if (!has) {
      el.selArea.textContent = '—';
      el.selPrice.textContent = '—';
      el.selError.hidden = true;
      el.selHint.textContent = 'Потяните мышью по свободному месту на холсте →';
      el.selHint.className = 'sel-hint';
      el.buyBtn.disabled = true;
      el.buyBtn.textContent = 'Выделите участок';
      return;
    }
    var area = selection.w * selection.h;
    var price = Store.priceFor(selection);
    el.selArea.textContent = fmtInt(area) + ' px';
    el.selPrice.textContent = fmtMoney(price);
    el.selError.hidden = !selectionError;
    if (selectionError) el.selError.textContent = selectionError;
    el.buyBtn.disabled = !!selectionError;
    el.buyBtn.textContent = selectionError ? 'Место недоступно' : 'Купить за ' + fmtMoney(price);
    if (selectionError) {
      el.selHint.textContent = 'Выберите другое место или измените координаты';
      el.selHint.className = 'sel-hint bad';
    } else {
      el.selHint.textContent = 'Свободно · ' + selection.w + ' × ' + selection.h + ' px';
      el.selHint.className = 'sel-hint ok';
    }
  }

  /* ---------- map tools ---------- */
  function initMapTools() {
    el.toolSelect.addEventListener('click', function () { setMode('select'); });
    el.toolPan.addEventListener('click', function () { setMode('pan'); });
    el.zoomIn.addEventListener('click', function () { map.zoomIn(); });
    el.zoomOut.addEventListener('click', function () { map.zoomOut(); });
    el.fitBtn.addEventListener('click', function () { map.fitAll(); });
    el.exportBtn.addEventListener('click', function () {
      if (map.exportPNG()) toast('Текущий вид сохраняется в PNG', 'info');
    });
    el.onboardClose.addEventListener('click', hideOnboard);
  }

  function setMode(mode) {
    map.setMode(mode);
    el.toolSelect.classList.toggle('active', mode === 'select');
    el.toolPan.classList.toggle('active', mode === 'pan');
    el.mapWrap.classList.toggle('pan-mode', mode === 'pan');
  }

  function hideOnboard() {
    if (!el.mapOnboard) return;
    el.mapOnboard.classList.add('hidden');
    try { localStorage.setItem('pixel10000.onboard', '1'); } catch (e) { /* ignore */ }
  }

  /* ---------- stats ---------- */
  function refreshStats() {
    var st = Store.stats();
    el.statSold.textContent = fmtInt(st.sold);
    el.statAvg.textContent = st.count ? fmtNum1(st.avg) : '—';
    el.statMedian.textContent = st.count ? fmtNum1(st.median) : '—';

    var pct = st.sold / (Store.WORLD * Store.WORLD) * 100;
    el.fillbar.style.width = (pct > 0 ? Math.max(0.6, pct) : 0) + '%';
    el.fillPct.textContent = pct > 0 && pct < 0.01 ? '<0,01%'
      : pct.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';
    el.tabMarketCount.textContent = st.count;
    el.mAvg.textContent = st.count ? fmtNum1(st.avg) : '—';
    el.mMedian.textContent = st.count ? fmtNum1(st.median) : '—';
    el.mCount.textContent = st.count;
    el.mVolume.textContent = fmtCompact(st.volume);

    renderHistogram(st);
  }

  /* ---------- market ---------- */
  function getListings() {
    return Store.lots();
  }

  function sortListings(list) {
    return list.sort(function (a, b) {
      if (marketSort === 'price-desc') return b.perPx - a.perPx;
      if (marketSort === 'size-desc') return b.area - a.area;
      if (marketSort === 'new') return b.at - a.at;
      return a.perPx - b.perPx;
    });
  }

  function renderHistogram(st) {
    var vals = st.listings.map(function (e) { return e.perPx; });
    if (!vals.length) {
      el.hist.innerHTML = '';
      el.histMin.textContent = '—';
      el.histMax.textContent = '—';
      return;
    }
    var lo = Math.min.apply(null, vals);
    var hi = Math.max.apply(null, vals);
    if (hi - lo < 0.5) { lo = Math.max(0, lo - 0.25); hi = lo + 0.5; }
    var buckets = [0, 0, 0, 0, 0, 0, 0, 0];
    vals.forEach(function (v) {
      var idx = Math.floor((v - lo) / (hi - lo) * 8);
      if (idx < 0) idx = 0;
      if (idx > 7) idx = 7;
      buckets[idx]++;
    });
    var maxCount = Math.max.apply(null, buckets.concat([1]));
    var medianIdx = Math.floor((st.median - lo) / (hi - lo) * 8);
    if (medianIdx < 0) medianIdx = 0;
    if (medianIdx > 7) medianIdx = 7;
    el.hist.innerHTML = buckets.map(function (c, i) {
      var height = c ? Math.max(8, c / maxCount * 100) : 2;
      return '<div class="bar' + (i === medianIdx ? ' hot' : '') + '" style="height:' + height + '%" title="' + c + ' ' + plural(c, 'лот', 'лота', 'лотов') + '"></div>';
    }).join('');
    el.histMin.textContent = fmtNum1(lo);
    el.histMax.textContent = fmtNum1(hi);
  }

  function renderMarket() {
    var list = sortListings(getListings());
    if (!list.length) {
      el.marketList.innerHTML = '<div class="empty"><b>Лотов пока нет</b><span>Купите участок и выставьте его на продажу по своей цене.</span></div>';
    } else {
      el.marketList.innerHTML = list.map(function (item) {
        var p = item.plot;
        var lot = item.lot;
        var mine = Store.isMine(p);
        var key = p.id + (lot ? '/' + lot.id : '');
        var title = lot ? (p.title + ' · лот') : p.title;
        var size = lot ? (lot.w + ' × ' + lot.h + ' px · ' + fmtInt(item.area) + ' px') : sizeLabel(p);
        return '<div class="lot' + (mine ? ' mine' : '') + '" data-plot="' + p.id + '" title="Показать на карте">'
          + '<span class="swatch-dot" style="--c:' + safeColor(p.color) + '"></span>'
          + '<span class="lot-main"><span class="lot-title">' + esc(title) + '</span>'
          + '<span class="lot-sub">' + size + ' · ' + esc(p.owner.name)
          + (p.artCount ? ' · арт' : '') + '</span></span>'
          + '<span class="lot-price"><b>' + fmtPerPx(item.perPx) + '</b><small>' + fmtMoney(item.total) + '</small></span>'
          + (mine ? '<span class="lot-buy">ваш лот</span>' : '<button type="button" class="lot-buy" data-buy="' + key + '">Купить</button>')
          + '</div>';
      }).join('');
    }
    renderSales(el.salesList, state.sales, 8, 'buyer');
  }

  function renderSales(container, sales, limit, who) {
    if (!sales.length) {
      container.innerHTML = '<div class="sale"><span>Пока нет сделок</span></div>';
      return;
    }
    container.innerHTML = sales.slice(0, limit).map(function (s) {
      var name = who === 'seller' ? ('у ' + esc(s.seller.name)) : esc(s.buyer.name);
      return '<div class="sale" title="' + esc(s.title) + ' · ' + fmtMoney(s.price) + '">'
        + '<i style="--c:' + safeColor(s.color) + '"></i>'
        + '<span class="sale-name">' + name + '</span>'
        + '<b>' + s.w + '×' + s.h + '</b>'
        + '<b>' + fmtMoney(s.price) + '</b>'
        + '<small>' + timeAgo(s.at) + '</small></div>';
    }).join('');
  }

  /* ---------- my ---------- */
  function renderMy() {
    var me = state && state.me;
    var my = me ? state.plots.filter(function (p) { return Store.isMine(p); }) : [];
    var pixels = 0, spent = 0;
    my.forEach(function (p) {
      pixels += Store.area(p);
      spent += p.acquiredPrice || 0;
    });
    var earned = 0;
    if (me) {
      state.sales.forEach(function (s) {
        if (s.seller && s.seller.id === me.id) earned += s.price - s.commission;
      });
    }

    el.mePlots.textContent = my.length;
    el.mePixels.textContent = fmtInt(pixels);
    el.meSpent.textContent = fmtCompact(spent);
    el.meEarned.textContent = fmtCompact(earned);
    el.tabMyCount.textContent = my.length;

    if (!my.length) {
      el.myList.innerHTML = '';
      el.myEmpty.hidden = false;
    } else {
      el.myEmpty.hidden = true;
      el.myList.innerHTML = my.slice().sort(function (a, b) { return b.acquiredAt - a.acquiredAt; }).map(function (p) {
        var area = Store.area(p);
        var lots = Store.lotsOf(p);
        var status;
        if (p.listing) {
          status = '<span class="badge sale">' + fmtPerPx(p.listing.total / area) + '</span>';
        } else if (lots.length) {
          var lotsArea = 0;
          lots.forEach(function (l) { lotsArea += l.w * l.h; });
          status = '<span class="badge sale">' + fmtInt(lotsArea) + ' px · ' + lots.length + ' ' + plural(lots.length, 'лот', 'лота', 'лотов') + '</span>';
        } else {
          status = '<span class="badge plain">не в продаже</span>';
        }
        return '<div class="my-card" data-plot="' + p.id + '" title="Открыть участок">'
          + '<span class="swatch-dot" style="--c:' + safeColor(p.color) + '"></span>'
          + '<span class="my-main"><span class="my-title">' + esc(p.title) + '</span>'
          + '<span class="my-sub">' + sizeLabel(p) + ' · ' + fmtMoney(p.acquiredPrice)
          + (p.artCount ? ' · арт ' + fmtInt(p.artCount) + ' px' : '') + '</span></span>'
          + '<span class="my-actions">' + status + '</span></div>';
      }).join('');
    }

    var myBuys = me ? state.sales.filter(function (s) { return s.buyer && s.buyer.id === me.id; }) : [];
    renderSales(el.mySalesList, myBuys, 6, 'seller');
  }

  function refreshAll() {
    state = Store.state;
    refreshStats();
    renderMarket();
    renderMy();
    renderBalance();
    renderUser();
    revalidateSelection();
    renderSelection();
    map.invalidate();
  }

  function revalidateSelection() {
    if (!selection) return;
    selectionError = null;
    if (selection.x < 0 || selection.y < 0 ||
        selection.x + selection.w > Store.WORLD || selection.y + selection.h > Store.WORLD) {
      selectionError = 'Участок выходит за границы холста';
    } else if (!Store.rectFree(selection)) {
      selectionError = 'Это место уже занято';
    }
  }

  function renderUser() {
    var me = Store.state && Store.state.me;
    if (el.userName) el.userName.textContent = me ? me.name : 'Войти';
    if (el.userAvatar) el.userAvatar.textContent = me ? (me.name.charAt(0) || '?').toUpperCase() : '?';
    if (el.userBtn) {
      el.userBtn.classList.toggle('logged', !!me);
      el.userBtn.title = me ? (me.name + ' · ' + fmtMoney(me.balance)) : 'Войти или создать аккаунт';
    }
  }

  function renderBalance() {
    var text = fmtMoney(Store.balance());
    if (el.walletBalance) el.walletBalance.textContent = text;
    if (el.topBalance) el.topBalance.textContent = text;
  }

  /* ---------- purchase flows ---------- */
  function buySelection() {
    if (!selection || selectionError) return;
    if (!requireAuth(buySelection)) return;
    var sel = { x: selection.x, y: selection.y, w: selection.w, h: selection.h };
    var price = Store.priceFor(sel);
    var title = el.buyTitle.value.trim();
    var link = normalizeLink(el.buyLink.value);
    if (link === false) { toast('Ссылка должна быть вида https://…', 'err'); return; }

    openPayment({
      title: 'Покупка участка',
      subtitle: sel.w + ' × ' + sel.h + ' px · ' + fmtInt(sel.w * sel.h) + ' ' + plural(sel.w * sel.h, 'пиксель', 'пикселя', 'пикселей'),
      amount: price,
      lines: [
        ['Координаты', 'X ' + fmtInt(sel.x) + ', Y ' + fmtInt(sel.y)],
        ['Размер', sel.w + ' × ' + sel.h + ' px'],
        ['Цена', '1 ₽ × ' + fmtInt(sel.w * sel.h) + ' px'],
        ['Комиссия сайта', '0 ₽']
      ],
      successTitle: 'Участок ваш!',
      successText: 'Пиксели добавлены на холст. Можно нарисовать арт, подписать участок и продать его целиком или частями.',
      onPaid: function () {
        return Store.addPlot(sel, { title: title, link: link || '', color: selectedColor }).then(function (plot) {
          if (!plot) { toast('Не удалось купить участок', 'err'); return false; }
          el.buyTitle.value = '';
          el.buyLink.value = '';
          selection = null;
          map.clearSelection();
          hideOnboard();
          refreshAll();
          map.focusRect(plot);
          toast('Участок куплен за ' + fmtMoney(price), 'ok');
          return true;
        });
      }
    });
  }

  function startResaleBuy(key) {
    var bits = String(key).split('/');
    var plot = Store.byId(bits[0]);
    if (!plot) return;
    if (Store.isMine(plot)) { toast('Это ваш собственный лот', 'info'); return; }
    if (!requireAuth(function () { startResaleBuy(key); })) return;

    var lot = null;
    if (bits[1]) {
      var lots = Store.lotsOf(plot);
      for (var i = 0; i < lots.length; i++) {
        if (lots[i].id === bits[1]) { lot = lots[i]; break; }
      }
    }
    if (!lot && !plot.listing) return;

    var area = lot ? lot.w * lot.h : Store.area(plot);
    var total = lot ? lot.total : plot.listing.total;
    var perPx = lot ? lot.pricePerPx : total / area;
    var commission = Math.round(total * Store.COMMISSION);
    var subtitle = lot
      ? (lot.w + ' × ' + lot.h + ' px · ' + fmtInt(area) + ' px · продавец ' + plot.owner.name)
      : (sizeLabel(plot) + ' · продавец ' + plot.owner.name);

    openPayment({
      title: lot ? 'Покупка части участка' : 'Покупка лота',
      subtitle: subtitle,
      amount: total,
      lines: [
        ['Продавец', plot.owner.name],
        ['Цена продавца', fmtPerPx(perPx)],
        ['Площадь', fmtInt(area) + ' px'],
        ['В том числе комиссия сайта', fmtMoney(commission)]
      ],
      successTitle: lot ? 'Пиксели ваши!' : 'Лот ваш!',
      successText: lot
        ? 'Пиксели влились в вашу территорию: без нового участка и рамок.'
        : 'Участок влился в вашу территорию, объявление снято с продажи.',
      onPaid: function () {
        var buy = lot ? Store.buyLot(plot.id, lot.id) : Store.buyResale(plot.id);
        return buy.then(function (res) {
          if (!res) { toast('Лот уже недоступен', 'err'); return false; }
          refreshAll();
          if (lot && res.rect) map.focusRect(res.rect);
          else if (res.target) map.focusRect(res.target);
          else map.focusRect(plot);
          toast((lot ? 'Пиксели влились в вашу территорию · ' : 'Территория пополнилась · ') + fmtMoney(total), 'ok');
          return true;
        });
      }
    });
  }

  /* ---------- modal ---------- */
  function openModal(html) {
    el.modalCard.onclick = null;
    el.modalCard.innerHTML = html;
    var heading = el.modalCard.querySelector('h3');
    el.modalCard.setAttribute('aria-label', heading && heading.textContent.trim() ? heading.textContent.trim() : 'Диалог');
    el.modal.hidden = false;
    document.body.classList.add('modal-open');
    $$('[data-close]', el.modalCard).forEach(function (b) {
      b.addEventListener('click', closeModal);
    });
  }

  function closeModal() {
    if (el.modal.hidden) return;
    el.modal.hidden = true;
    document.body.classList.remove('modal-open');
    el.modalCard.innerHTML = '';
    if (modalCleanup) {
      var fn = modalCleanup;
      modalCleanup = null;
      fn();
    }
  }

  function toast(text, type) {
    var box = el.toasts;
    var node = document.createElement('div');
    node.className = 'toast ' + (type || 'ok');
    node.textContent = text;
    box.appendChild(node);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(function () {
      node.classList.add('out');
      setTimeout(function () { if (node.parentNode) node.remove(); }, 280);
    }, 2800);
  }

  /* ---------- accounts ---------- */
  function requireAuth(after) {
    if (Store.isAuthed()) return true;
    openAuth({ after: after });
    return false;
  }

  function openAuth(opts) {
    opts = opts || {};
    modalCleanup = null;
    var mode = opts.mode === 'register' ? 'register' : 'login';
    var busy = false;
    var lastName = '';

    function render(errorText) {
      var reg = mode === 'register';
      var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
        + '<div class="auth-tabs">'
        + '<button type="button" class="auth-tab' + (reg ? '' : ' active') + '" data-auth="login">Вход</button>'
        + '<button type="button" class="auth-tab' + (reg ? ' active' : '') + '" data-auth="register">Регистрация</button>'
        + '</div>'
        + '<div class="modal-head"><div><h3>' + (reg ? 'Новый аккаунт' : 'Вход в аккаунт') + '</h3>'
        + '<p>' + (reg ? 'Никнейм и пароль — этого достаточно' : 'Введите никнейм и пароль') + '</p></div></div>'
        + '<form id="authForm" autocomplete="on">'
        + '<div class="field"><label for="authName">Никнейм</label>'
        + '<input id="authName" maxlength="20" autocomplete="username" placeholder="Например, «Художник»" value="' + esc(lastName) + '"></div>'
        + '<div class="field"><label for="authPass">Пароль</label>'
        + '<input id="authPass" type="password" maxlength="64" autocomplete="' + (reg ? 'new-password' : 'current-password') + '" placeholder="Минимум 4 символа"></div>'
        + (errorText ? '<div class="auth-error">' + esc(errorText) + '</div>' : '')
        + '<button type="submit" class="btn btn-primary btn-block" id="authGo">' + (reg ? 'Создать аккаунт' : 'Войти') + '</button>'
        + '</form>'
        + '<p class="modal-note">' + (reg
          ? 'Новому аккаунту начисляется 50 000 ₽ демо-баланса. Реальные деньги не используются.'
          : 'Аккаунт нужен, чтобы покупать, продавать и видеть свои участки.') + '</p>';
      openModal(html);

      $$('.auth-tab', el.modalCard).forEach(function (tab) {
        tab.addEventListener('click', function () {
          if (busy) return;
          mode = tab.getAttribute('data-auth');
          var current = document.getElementById('authName');
          lastName = current ? current.value : lastName;
          render();
        });
      });

      var form = document.getElementById('authForm');
      var nameInput = document.getElementById('authName');
      var passInput = document.getElementById('authPass');
      var go = document.getElementById('authGo');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (busy) return;
        var name = nameInput.value.trim();
        var pass = passInput.value;
        if (name.length < 2) { toast('Введите никнейм (от 2 символов)', 'err'); nameInput.focus(); return; }
        if (pass.length < 4) { toast('Пароль должен быть не короче 4 символов', 'err'); passInput.focus(); return; }
        busy = true;
        go.disabled = true;
        go.innerHTML = '<span class="spinner"></span> ' + (mode === 'register' ? 'Создаём…' : 'Входим…');
        var req = mode === 'register' ? Store.register(name, pass) : Store.login(name, pass);
        req.then(function () {
          busy = false;
          closeModal();
          refreshAll();
          toast('Вы вошли как ' + Store.state.me.name, 'ok');
          if (opts.after) opts.after();
        }).catch(function (err) {
          busy = false;
          lastName = name;
          render(err.message || 'Не удалось войти');
          var pi = document.getElementById('authPass');
          if (pi) pi.focus();
        });
      });
      setTimeout(function () { if (nameInput) nameInput.focus(); }, 30);
    }

    render();
  }

  function openAccount() {
    modalCleanup = null;
    var me = Store.state && Store.state.me;
    if (!me) { openAuth({}); return; }
    var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="account-head"><span class="account-avatar">' + esc((me.name.charAt(0) || '?').toUpperCase()) + '</span>'
      + '<div><h3>' + esc(me.name) + '</h3><p>аккаунт на этом сервере</p></div></div>'
      + '<div class="wallet-summary"><span>Внутренний баланс</span><b>' + fmtMoney(me.balance) + '</b></div>'
      + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Закрыть</button>'
      + '<button type="button" class="btn btn-primary" id="accTopUp">Пополнить</button></div>'
      + '<button type="button" class="btn btn-danger btn-block" id="accLogout">Выйти из аккаунта</button>'
      + '<p class="modal-note">Баланс и участки хранятся на сервере и общие для всех посетителей.</p>';
    openModal(html);
    document.getElementById('accTopUp').addEventListener('click', function () {
      closeModal();
      openTopUp({});
    });
    document.getElementById('accLogout').addEventListener('click', function () {
      var btn = this;
      btn.disabled = true;
      Store.logout().then(function () {
        closeModal();
        refreshAll();
        toast('Вы вышли из аккаунта', 'info');
      }).catch(function (err) {
        btn.disabled = false;
        toast(err.message || 'Не удалось выйти', 'err');
      });
    });
  }

  /* ---------- payment (internal demo balance) ---------- */
  function paymentHead(title, subtitle, active, strip) {
    return '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="demo-strip">' + esc(strip || 'Демо-оплата · Внутренний баланс') + '</div>'
      + '<div class="modal-head"><div><h3>' + esc(title) + '</h3><p>' + esc(subtitle) + '</p></div></div>'
      + '<div class="pay-dots">' + [0, 1, 2].map(function (i) {
        return '<i class="' + (i <= active ? 'on' : '') + '"></i>';
      }).join('') + '</div>';
  }

  var TOPUP_METHODS = [
    { id: 'sbp', tag: 'СБП', name: 'СБП', note: 'QR-код банковского приложения' },
    { id: 'card', tag: 'КАРТА', name: 'Банковская карта', note: 'МИР, Visa или Mastercard' }
  ];

  /* Демо-пополнение внутреннего баланса. Реальные деньги не участвуют. */
  function openTopUp(opts) {
    opts = opts || {};
    if (!requireAuth(function () { openTopUp(opts); })) return;
    var suggested = Math.max(100, Math.round(Number(opts.suggested) || 1000));
    var amountValue = suggested;
    var method = 'sbp';

    function credit(amount) {
      return Store.topUp(amount).then(function () {
        renderBalance();
        showTopUpSuccess(amount);
      });
    }

    function topUpFailed(err) {
      toast((err && err.message) || 'Не удалось пополнить баланс', 'err');
      if (err && err.status === 401) {
        openAuth({ after: function () { openTopUp(opts); } });
        return true;
      }
      return false;
    }

    function showTopUpSuccess(amount) {
      var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
        + '<div class="pay-success"><div class="success-check">✓</div>'
        + '<h3>Баланс пополнен</h3>'
        + '<p>Зачислено ' + fmtMoney(amount) + ' · теперь на балансе ' + fmtMoney(Store.balance()) + '</p>'
        + '<button type="button" class="btn btn-primary btn-block" id="topContinue">Продолжить</button>'
        + '<p class="modal-note">Демо-пополнение: реальные деньги не списывались.</p></div>';
      openModal(html);
      document.getElementById('topContinue').addEventListener('click', function () {
        var after = opts.after;
        closeModal();
        if (after) after();
      });
    }

    function amountScreen() {
      modalCleanup = null;
      var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
        + '<div class="demo-strip">Демо-пополнение · без реальных денег</div>'
        + '<div class="modal-head"><div><h3>' + esc(opts.title || 'Пополнить баланс') + '</h3>'
        + '<p>' + esc(opts.subtitle || 'Выберите сумму и способ пополнения') + '</p></div></div>'
        + '<div class="wallet-summary"><span>Текущий баланс</span><b id="topCurrent">' + fmtMoney(Store.balance()) + '</b></div>'
        + '<div class="wallet-form">'
        + '<label for="topAmount">Сумма пополнения, ₽</label>'
        + '<input id="topAmount" type="number" min="1" max="1000000" step="1" value="' + amountValue + '">'
        + '<div class="wallet-presets">'
        + [500, 1000, 5000, 10000].map(function (v) {
          return '<button type="button" class="chip" data-top="' + v + '">' + fmtInt(v) + ' ₽</button>';
        }).join('')
        + '</div></div>'
        + '<div class="pay-method-title">Способ пополнения</div>'
        + '<div class="pay-methods" id="topMethods">'
        + TOPUP_METHODS.map(function (m) {
          return '<button type="button" class="pmt' + (m.id === method ? ' active' : '') + '" data-method="' + m.id + '" aria-pressed="' + (m.id === method) + '">'
            + '<span class="pmt-ico">' + m.tag + '</span>'
            + '<span class="pmt-text"><b>' + m.name + '</b><span>' + m.note + '</span></span>'
            + '<span class="pmt-check">✓</span></button>';
        }).join('')
        + '</div>'
        + '<p class="modal-note">Это виртуальный баланс прототипа: пополнение имитируется, реальные деньги не списываются.</p>'
        + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Отмена</button>'
        + '<button type="button" class="btn btn-primary" id="topGo">Перейти к оплате</button></div>';
      openModal(html);

      var input = document.getElementById('topAmount');
      var go = document.getElementById('topGo');
      $$('.wallet-presets .chip', el.modalCard).forEach(function (chip) {
        chip.addEventListener('click', function () {
          input.value = chip.getAttribute('data-top');
          input.focus();
        });
      });
      $$('.pmt', el.modalCard).forEach(function (btn) {
        btn.addEventListener('click', function () {
          method = btn.getAttribute('data-method');
          $$('.pmt', el.modalCard).forEach(function (b) {
            var on = b === btn;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', String(on));
          });
        });
      });
      function submit() {
        var v = Math.round(Number(input.value));
        if (!isFinite(v) || v < 1 || v > 1000000) {
          toast('Введите сумму от 1 до 1 000 000 ₽', 'err');
          return;
        }
        amountValue = v;
        if (method === 'card') cardScreen(v);
        else sbpScreen(v);
      }
      go.addEventListener('click', submit);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') submit();
      });
      setTimeout(function () { if (input) input.focus(); }, 30);
    }

    function sbpScreen(amount) {
      var remaining = 300;
      var timer = null;
      var paying = false;
      var expired = false;
      var closed = false;

      function stopTimer() {
        if (timer) { clearInterval(timer); timer = null; }
      }
      modalCleanup = function () {
        closed = true;
        stopTimer();
      };
      function paintTimer() {
        var t = document.getElementById('qrTimer');
        if (!t) return;
        if (remaining <= 0) { t.textContent = 'Код истёк'; t.classList.add('low'); return; }
        var mm = Math.floor(remaining / 60);
        var ss = remaining % 60;
        t.textContent = (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
        t.classList.toggle('low', remaining <= 30);
      }
      function startTimer() {
        stopTimer();
        paintTimer();
        timer = setInterval(function () {
          remaining--;
          if (remaining <= 0) {
            remaining = 0;
            expired = true;
            stopTimer();
            paintTimer();
            var btn = document.getElementById('payDone');
            if (btn && !paying) btn.textContent = 'Обновить QR';
          } else {
            paintTimer();
          }
        }, 1000);
      }

      var html = paymentHead('Пополнение через СБП', 'Отсканируйте QR-код банковским приложением', 1, 'Демо-пополнение · без реальных денег')
        + '<div class="pay-amount">' + fmtInt(amount) + ' <small>₽</small></div>'
        + '<div class="qr-box"><div class="qr-frame"><canvas id="qrCanvas"></canvas></div>'
        + '<div class="qr-timer" id="qrTimer">05:00</div>'
        + '<div class="qr-status">Сумма: <b>' + fmtMoney(amount) + '</b> · зачисление на баланс</div></div>'
        + '<div class="modal-actions"><button type="button" class="btn btn-ghost" id="topBack">Назад</button>'
        + '<button type="button" class="btn btn-primary" id="payDone">Я оплатил (демо)</button></div>'
        + '<p class="modal-note">Настоящий QR-код не подключён: нажмите «Я оплатил», чтобы сымитировать платёж.</p>';
      openModal(html);
      drawFakeQR(document.getElementById('qrCanvas'));
      startTimer();

      document.getElementById('topBack').addEventListener('click', function () {
        if (paying) return;
        stopTimer();
        amountScreen();
      });
      document.getElementById('payDone').addEventListener('click', function () {
        var btn = this;
        if (closed) return;
        if (expired) {
          remaining = 300;
          expired = false;
          btn.textContent = 'Я оплатил (демо)';
          drawFakeQR(document.getElementById('qrCanvas'));
          startTimer();
          return;
        }
        if (paying) return;
        paying = true;
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Проверяем платёж…';
        setTimeout(function () {
          if (closed) return;
          stopTimer();
          credit(amount).catch(function (err) {
            if (closed) return;
            if (topUpFailed(err)) return;
            amountScreen();
          });
        }, 900);
      });
    }

    function cardScreen(amount) {
      var paying = false;
      var closed = false;
      modalCleanup = function () { closed = true; };
      var html = paymentHead('Пополнение картой', 'Демо-форма: реальные данные не нужны', 1, 'Демо-пополнение · без реальных денег')
        + '<div class="pay-amount">' + fmtInt(amount) + ' <small>₽</small></div>'
        + '<div class="card-form">'
        + '<label for="cardNum">Номер карты</label>'
        + '<input id="cardNum" inputmode="numeric" autocomplete="off" maxlength="23" placeholder="0000 0000 0000 0000" value="2200 0000 0000 0000">'
        + '<div class="card-row">'
        + '<div><label for="cardExp">Срок действия</label>'
        + '<input id="cardExp" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="ММ/ГГ" value="12/29"></div>'
        + '<div><label for="cardCvc">CVC</label>'
        + '<input id="cardCvc" type="password" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="•••" value="123"></div>'
        + '</div>'
        + '<label for="cardName">Держатель карты</label>'
        + '<input id="cardName" autocomplete="off" maxlength="40" placeholder="IVAN IVANOV" value="IVAN IVANOV">'
        + '</div>'
        + '<p class="modal-note">Тестовые данные уже заполнены. Реальная карта не нужна, деньги не списываются.</p>'
        + '<div class="modal-actions"><button type="button" class="btn btn-ghost" id="topBack">Назад</button>'
        + '<button type="button" class="btn btn-primary" id="cardPay">Оплатить ' + fmtMoney(amount) + '</button></div>';
      openModal(html);

      var num = document.getElementById('cardNum');
      var exp = document.getElementById('cardExp');
      var cvc = document.getElementById('cardCvc');
      var name = document.getElementById('cardName');

      num.addEventListener('input', function () {
        var d = num.value.replace(/\D/g, '').slice(0, 19);
        num.value = d.replace(/(\d{4})(?=\d)/g, '$1 ');
      });
      exp.addEventListener('input', function () {
        var d = exp.value.replace(/\D/g, '').slice(0, 4);
        exp.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
      });
      cvc.addEventListener('input', function () {
        cvc.value = cvc.value.replace(/\D/g, '').slice(0, 3);
      });

      document.getElementById('topBack').addEventListener('click', function () {
        if (paying) return;
        amountScreen();
      });

      document.getElementById('cardPay').addEventListener('click', function () {
        if (paying) return;
        var btn = this;
        var digits = num.value.replace(/\D/g, '');
        if (digits.length < 16) { toast('Введите номер карты', 'err'); num.focus(); return; }
        var m = /^(\d{2})\/(\d{2})$/.exec(exp.value);
        if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) { toast('Проверьте срок действия', 'err'); exp.focus(); return; }
        if (cvc.value.length !== 3) { toast('Проверьте CVC', 'err'); cvc.focus(); return; }
        if (name.value.trim().length < 2) { toast('Введите имя держателя', 'err'); name.focus(); return; }
        paying = true;
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Проводим платёж…';
        setTimeout(function () {
          if (closed) return;
          credit(amount).catch(function (err) {
            if (closed) return;
            if (topUpFailed(err)) return;
            amountScreen();
          });
        }, 900);
      });
    }

    amountScreen();
  }

  function drawFakeQR(canvas) {
    if (!canvas) return;
    var size = 29, pad = 3, cell = 6;
    canvas.width = canvas.height = (size + pad * 2) * cell;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    var m = [];
    for (var y = 0; y < size; y++) {
      m[y] = [];
      for (var x = 0; x < size; x++) m[y][x] = false;
    }
    var sd = 2166136261 ^ (Date.now() & 0xffff);
    function rnd() {
      sd ^= sd << 13; sd ^= sd >>> 17; sd ^= sd << 5; sd = sd >>> 0;
      return sd / 4294967296;
    }
    for (var yy = 0; yy < size; yy++) {
      for (var xx = 0; xx < size; xx++) m[yy][xx] = rnd() < 0.46;
    }
    function finder(fx, fy) {
      for (var j = -1; j <= 7; j++) {
        for (var i = -1; i <= 7; i++) {
          var ax = fx + i, ay = fy + j;
          if (ax < 0 || ay < 0 || ax >= size || ay >= size) continue;
          m[ay][ax] = (i >= 0 && i <= 6 && j >= 0 && j <= 6)
            && (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4));
        }
      }
    }
    finder(0, 0);
    finder(size - 7, 0);
    finder(0, size - 7);
    for (var t = 8; t < size - 8; t++) {
      m[6][t] = t % 2 === 0;
      m[t][6] = t % 2 === 0;
    }
    ctx.fillStyle = '#0b0d16';
    for (var py = 0; py < size; py++) {
      for (var px = 0; px < size; px++) {
        if (m[py][px]) ctx.fillRect((pad + px) * cell, (pad + py) * cell, cell, cell);
      }
    }
  }

  function openPayment(opts) {
    var paying = false;
    var done = false;

    function showSummary() {
      if (done) return;
      var bal = Store.balance();
      var enough = bal >= opts.amount;
      var need = Math.max(0, opts.amount - bal);
      var html = paymentHead(opts.title, opts.subtitle, 0)
        + '<div class="pay-amount">' + fmtInt(opts.amount) + ' <small>₽</small></div>'
        + '<ul class="pay-lines">' + opts.lines.map(function (l) {
          return '<li><span>' + esc(l[0]) + '</span><b>' + esc(l[1]) + '</b></li>';
        }).join('') + '</ul>'
        + '<div class="wallet-pay"><span>Баланс</span><b>' + fmtMoney(bal) + '</b></div>'
        + (enough
          ? '<button type="button" class="btn btn-primary btn-block btn-pay" id="payGo">Оплатить с баланса</button>'
          : '<div class="wallet-pay"><span>Не хватает</span><b class="short">' + fmtMoney(need) + '</b></div>'
            + '<button type="button" class="btn btn-primary btn-block btn-pay" id="payTopUp">Пополнить баланс</button>')
        + '<p class="modal-note">Покупка спишется с внутреннего демо-баланса. Реальные деньги не используются.</p>';
      openModal(html);

      var go = document.getElementById('payGo');
      if (go) go.addEventListener('click', pay);
      var top = document.getElementById('payTopUp');
      if (top) top.addEventListener('click', function () {
        openTopUp({
          title: 'Пополнение для покупки',
          subtitle: 'Не хватает ' + fmtMoney(need),
          suggested: Math.max(500, need),
          after: showSummary
        });
      });
    }

    function refreshThenSummary() {
      Store.refreshState().then(function () {
        refreshAll();
        showSummary();
      }).catch(function () {
        showSummary();
      });
    }

    function pay() {
      if (paying || done) return;
      if (!Store.isAuthed()) {
        openAuth({ after: showSummary });
        return;
      }
      if (Store.balance() < opts.amount) {
        toast('Недостаточно средств на балансе', 'err');
        showSummary();
        return;
      }
      paying = true;
      var go = document.getElementById('payGo');
      if (go) {
        go.disabled = true;
        go.innerHTML = '<span class="spinner"></span> Оплачиваем…';
      }

      var result;
      try {
        result = opts.onPaid ? opts.onPaid() : true;
      } catch (e) {
        result = Promise.reject(e);
      }

      Promise.resolve(result).then(function (ok) {
        paying = false;
        if (!ok) {
          refreshThenSummary();
          return;
        }
        done = true;
        renderBalance();
        showSuccess();
      }).catch(function (err) {
        paying = false;
        console.error(err);
        if (err && err.status === 401) {
          openAuth({ after: showSummary });
          return;
        }
        toast((err && err.message) || 'Не удалось выполнить покупку', 'err');
        refreshThenSummary();
      });
    }

    function showSuccess() {
      var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
        + '<div class="pay-success"><div class="success-check">✓</div>'
        + '<h3>' + esc(opts.successTitle || 'Готово!') + '</h3>'
        + '<p>' + esc(opts.successText || 'Покупка оплачена с внутреннего баланса.') + '</p>'
        + '<button type="button" class="btn btn-primary btn-block" data-close>Продолжить</button>'
        + '<p class="modal-note">Списано ' + fmtMoney(opts.amount) + ' · баланс ' + fmtMoney(Store.balance()) + '</p></div>';
      openModal(html);
    }

    showSummary();
  }

  /* ---------- plot modal ---------- */
  function openPlotById(id) {
    var p = Store.byId(id);
    if (!p) return;
    var mine = Store.isMine(p);
    var area = Store.area(p);
    var lots = Store.lotsOf(p);
    var lotRows = '';
    var lotsArea = 0;
    lots.forEach(function (l) {
      lotsArea += l.w * l.h;
      lotRows += '<div class="pm-lot">'
        + '<span class="pm-lot-size">' + l.w + ' × ' + l.h + ' px · ' + fmtInt(l.w * l.h) + ' px</span>'
        + '<span class="pm-lot-price"><b>' + fmtPerPx(l.pricePerPx) + '</b><small>' + fmtMoney(l.total) + '</small></span>'
        + (mine
          ? '<button type="button" class="pm-lot-act" data-unlot="' + esc(l.id) + '">Снять</button>'
          : '<button type="button" class="pm-lot-act buy" data-buy-lot="' + esc(l.id) + '">Купить</button>')
        + '</div>';
    });
    var listedPx = p.listing ? p.listing.total / area : 0;
    var link = safeUrl(p.link);
    var date = new Date(p.acquiredAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
    var commission = p.listing ? Math.round(p.listing.total * Store.COMMISSION) : 0;

    function cell(label, value) {
      return '<div><span>' + label + '</span><b>' + value + '</b></div>';
    }

    var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="pm-head"><span class="pm-swatch" style="--c:' + safeColor(p.color) + '"></span>'
      + '<div><h3>' + esc(p.title) + '</h3><p>участок #' + esc(p.id.replace(/^p/, ''))
      + ' · ' + (mine ? 'ваш участок' : esc(p.owner.name)) + '</p></div></div>'
      + '<div class="pm-grid">'
      + cell('Координаты', 'X ' + fmtInt(p.x) + ', Y ' + fmtInt(p.y))
      + (p.parts && p.parts.length > 1
        ? cell('Форма', 'единая территория')
        : cell('Размер', p.w + ' × ' + p.h + ' px'))
      + cell('Площадь', fmtInt(area) + ' px')
      + cell('Куплен за', fmtMoney(p.acquiredPrice))
      + cell('Цена покупки', fmtPerPx(p.acquiredPrice / area))
      + cell('На холсте с', date)
      + (p.artCount ? cell('Пиксель-арт', fmtInt(p.artCount) + ' px') : '')
      + (lots.length ? cell('На продаже', fmtInt(lotsArea) + ' px · ' + lots.length + ' ' + plural(lots.length, 'лот', 'лота', 'лотов')) : '')
      + '</div>'
      + (link ? '<div class="pm-link"><span>Ссылка:</span><a href="' + esc(link) + '" target="_blank" rel="noopener">'
        + esc(link.replace(/^https?:\/\//, '').slice(0, 44)) + '</a></div>' : '')
      + (p.listing ? '<div class="pm-sale"><div><span>Продаётся весь участок</span><b>' + fmtMoney(p.listing.total) + '</b></div>'
        + '<div><small>' + fmtPerPx(listedPx) + '</small>'
        + '<small>продавец получит ' + fmtMoney(p.listing.total - commission) + '</small></div></div>' : '')
      + (lots.length ? '<div class="pm-lots"><div class="pm-lots-head">Области на продаже<span>территория остаётся единым участком</span></div>'
        + lotRows + '</div>' : '')
      + '<div class="pm-actions">'
      + '<button type="button" class="btn btn-ghost" data-act="focus">На карте</button>'
      + (mine
        ? '<button type="button" class="btn btn-dark" data-act="art">Рисовать</button>'
          + '<button type="button" class="btn btn-ghost" data-act="sellpart">Продать пиксели</button>'
          + (lots.length ? '<button type="button" class="btn btn-ghost" data-act="unlistall">Снять лоты</button>' : '')
          + (p.listing
            ? '<button type="button" class="btn btn-ghost" data-act="sell">Изменить цену</button>'
              + '<button type="button" class="btn btn-ghost" data-act="unlist">Снять</button>'
              + '<button type="button" class="btn btn-primary" data-act="edit">Редактировать</button>'
            : '<button type="button" class="btn btn-ghost" data-act="edit">Редактировать</button>'
              + '<button type="button" class="btn btn-primary" data-act="sell">Продать</button>')
        : (p.listing
          ? '<button type="button" class="btn btn-primary btn-block" data-act="buy">Купить за ' + fmtMoney(p.listing.total) + '</button>'
          : (lots.length
            ? '<span class="micro" style="padding:8px 0">Можно купить отдельные области выше — участок остаётся у владельца.</span>'
            : '<span class="micro" style="padding:8px 0">Владелец пока не продаёт этот участок.</span>')))
      + '</div>';

    openModal(html);
    el.modalCard.onclick = function (e) {
      var unlot = e.target.closest('[data-unlot]');
      if (unlot) {
        Store.unlistPart(p.id, unlot.getAttribute('data-unlot')).then(function () {
          openPlotById(p.id);
          refreshAll();
          toast('Лот снят с продажи', 'info');
        }).catch(function (err) {
          toast(err.message || 'Не удалось снять лот', 'err');
        });
        return;
      }
      var buyLot = e.target.closest('[data-buy-lot]');
      if (buyLot) {
        startResaleBuy(p.id + '/' + buyLot.getAttribute('data-buy-lot'));
        return;
      }
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act === 'focus') {
        closeModal();
        if (window.innerWidth <= 900) closePanel();
        map.focusRect(p);
      }
      else if (act === 'buy') startResaleBuy(p.id);
      else if (act === 'art') openArtEditor(p);
      else if (act === 'sellpart') openSellPart(p);
      else if (act === 'sell') openSell(p);
      else if (act === 'edit') openEdit(p);
      else if (act === 'unlist') {
        Store.unlistPlot(p.id).then(function () {
          closeModal();
          refreshAll();
          toast('Лот снят с продажи', 'info');
        }).catch(function (err) {
          toast(err.message || 'Не удалось снять лот', 'err');
        });
      }
      else if (act === 'unlistall') {
        Store.unlistAll(p.id).then(function () {
          openPlotById(p.id);
          refreshAll();
          toast('Все лоты сняты с продажи', 'info');
        }).catch(function (err) {
          toast(err.message || 'Не удалось снять лоты', 'err');
        });
      }
    };
  }

  /* ---------- edit ---------- */
  function openEdit(p) {
    var color = safeColor(p.color);
    var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="modal-head"><div><h3>Редактировать участок</h3><p>название, ссылка и цвет видны на холсте</p></div></div>'
      + '<div class="field"><label for="editTitle">Название</label>'
      + '<input id="editTitle" maxlength="40" value="' + esc(p.title) + '"></div>'
      + '<div class="field"><label for="editLink">Ссылка <span class="opt">необязательно</span></label>'
      + '<input id="editLink" maxlength="200" placeholder="https://..." value="' + esc(p.link) + '"></div>'
      + '<span class="fld-label">Цвет</span><div class="palette edit-palette" id="editPalette"></div>'
      + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Отмена</button>'
      + '<button type="button" class="btn btn-primary" id="editSave">Сохранить</button></div>';
    openModal(html);

    buildPalette(document.getElementById('editPalette'), color, function (c) { color = c; });
    document.getElementById('editSave').addEventListener('click', function () {
      var title = document.getElementById('editTitle').value.trim();
      if (!title) { toast('Введите название участка', 'err'); return; }
      var link = normalizeLink(document.getElementById('editLink').value);
      if (link === false) { toast('Некорректная ссылка', 'err'); return; }
      var btn = this;
      btn.disabled = true;
      Store.updatePlot(p.id, { title: title, link: link, color: color }).then(function () {
        closeModal();
        refreshAll();
        toast('Участок обновлён', 'ok');
      }).catch(function (err) {
        btn.disabled = false;
        toast(err.message || 'Не удалось сохранить участок', 'err');
      });
    });
  }

  /* ---------- pixel art ---------- */
  var ART_COLORS = [
    '#0b0d09', '#ffffff', '#ef4444', '#f97316', '#facc15', '#a3e635',
    '#22c55e', '#2dd4bf', '#22d3ee', '#3b82f6', '#8b5cf6', '#e879f9',
    '#f472b6', '#94a3b8', '#6b7280', '#c3f53c'
  ];

  function copyArt(src) {
    var out = {};
    for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    return out;
  }

  function openArtEditor(p) {
    // у большой составной территории рисуем в её крупнейшей области
    var region = { x: 0, y: 0, w: p.w, h: p.h };
    var partList = Store.localParts(p);
    if (Math.max(p.w, p.h) > 512) {
      region = partList.reduce(function (a, b) {
        return (b.w * b.h > a.w * a.h) ? b : a;
      }, partList[0]);
      if (Math.max(region.w, region.h) > 512) {
        toast('Рисование доступно для областей до 512 px по стороне', 'err');
        return;
      }
    }

    var ox = region.x, oy = region.y;
    var w = region.w, h = region.h;
    var base = safeColor(region.c || p.color).toLowerCase();
    var art = copyArt(p.pixels || {});
    var color = artLastColor;
    var tool = 'brush';
    var undo = [];
    var cell = fitCell(Math.floor(Math.min(420 / w, 260 / h)));
    var drawing = false, last = null, pending = null, changed = false;

    function fitCell(v) {
      v = Math.max(3, Math.min(32, Math.round(v) || 3));
      var cap = Math.max(2, Math.floor(3600 / Math.max(w, h)));
      return Math.min(v, cap);
    }

    function pkey(x, y) { return (x + ox) + ',' + (y + oy); }
    function colorAt(x, y) { return (art[pkey(x, y)] || base).toLowerCase(); }
    function keyOf(c) { return String(c || '').toLowerCase(); }
    function owned(x, y) { return Store.containsLocal(p, x + ox, y + oy); }

    var swatches = ART_COLORS.map(function (c) {
      return '<button type="button" class="art-swatch" data-color="' + c + '" '
        + 'style="--c:' + c + '" title="' + c + '" aria-label="Цвет ' + c + '"></button>';
    }).join('');

    openModal('<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="modal-head art-head"><div><h3>Пиксель-арт</h3>'
      + '<p>' + esc(p.title) + ' · ' + sizeLabel(p) + '</p></div>'
      + '<span class="art-count" id="artCount">0 px</span></div>'
      + '<div class="art-tools" id="artTools">'
      + '<button type="button" class="art-tool active" data-tool="brush">Кисть</button>'
      + '<button type="button" class="art-tool" data-tool="eraser">Ластик</button>'
      + '<button type="button" class="art-tool" data-tool="fill">Заливка</button>'
      + '<button type="button" class="art-tool" data-tool="pick">Пипетка</button>'
      + '</div>'
      + '<div class="art-view" id="artView" data-tool="brush"><canvas id="artCanvas" width="1" height="1" aria-label="Поле для рисования пиксель-арта"></canvas></div>'
      + '<div class="art-meta"><span id="artPos">наведите на холст</span>'
      + '<span class="art-zoom"><button type="button" id="artZoomOut" aria-label="Уменьшить">−</button>'
      + '<b id="artZoom">' + cell + '×</b>'
      + '<button type="button" id="artZoomIn" aria-label="Увеличить">+</button></span></div>'
      + '<div class="art-colors" id="artColors">'
      + '<span class="art-current" id="artCurrent" style="--c:' + color + '" title="Текущий цвет"></span>'
      + swatches
      + '<label class="art-custom" id="artCustom" title="Свой цвет">'
      + '<input type="color" id="artColor" value="' + color + '" aria-label="Свой цвет"><span></span></label>'
      + '<input class="art-hex" id="artHex" value="' + color + '" maxlength="7" spellcheck="false" aria-label="HEX-цвет">'
      + '</div>'
      + '<div class="art-actions">'
      + '<button type="button" class="btn btn-ghost" id="artUndo" disabled>Отменить</button>'
      + '<button type="button" class="btn btn-ghost" id="artClear">Очистить</button>'
      + '<button type="button" class="btn btn-primary" id="artSave">Сохранить</button>'
      + '</div>');

    var canvas = document.getElementById('artCanvas');
    var ctx = canvas.getContext('2d');
    var view = document.getElementById('artView');
    var hex = document.getElementById('artHex');

    function draw() {
      var cw = w * cell, ch = h * cell;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      canvas.style.width = cw + 'px';
      canvas.style.height = ch + 'px';
      ctx.imageSmoothingEnabled = false;

      // «вырезы» (пиксели, проданные другому человеку) показываем штриховкой
      ctx.fillStyle = '#edf0e3';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = 'rgba(11,13,9,.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var d = -ch; d < cw; d += 8) {
        ctx.moveTo(d, 0);
        ctx.lineTo(d + ch, ch);
      }
      ctx.stroke();

      var parts = Store.localParts(p);
      ctx.fillStyle = base;
      for (var pt = 0; pt < parts.length; pt++) {
        var part = parts[pt];
        ctx.fillRect(part.x * cell, part.y * cell, part.w * cell, part.h * cell);
      }

      for (var k in art) {
        if (!Object.prototype.hasOwnProperty.call(art, k)) continue;
        var kv = k.split(',');
        var ax = parseInt(kv[0], 10);
        var ay = parseInt(kv[1], 10);
        var rx = ax - ox, ry = ay - oy;
        if (rx < 0 || ry < 0 || rx >= w || ry >= h) continue;
        if (!Store.containsLocal(p, ax, ay)) continue;
        ctx.fillStyle = art[k];
        ctx.fillRect(rx * cell, ry * cell, cell, cell);
      }

      if (cell >= 7) {
        ctx.strokeStyle = 'rgba(11,13,9,.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var gx = 1; gx < w; gx++) {
          var px = gx * cell + 0.5;
          ctx.moveTo(px, 0);
          ctx.lineTo(px, ch);
        }
        for (var gy = 1; gy < h; gy++) {
          var py = gy * cell + 0.5;
          ctx.moveTo(0, py);
          ctx.lineTo(cw, py);
        }
        ctx.stroke();
      }
    }

    function updateMeta() {
      var n = 0;
      for (var k in art) if (Object.prototype.hasOwnProperty.call(art, k)) n++;
      document.getElementById('artCount').textContent = n ? fmtInt(n) + ' px' : 'чисто';
      document.getElementById('artUndo').disabled = !undo.length;
      document.getElementById('artZoom').textContent = cell + '×';
    }

    function applyColorUI() {
      var lower = keyOf(color);
      $$('.art-swatch', el.modalCard).forEach(function (b) {
        b.classList.toggle('active', keyOf(b.getAttribute('data-color')) === lower);
      });
      document.getElementById('artCustom').classList.toggle('active', ART_COLORS.indexOf(lower) === -1);
      document.getElementById('artCurrent').style.setProperty('--c', lower);
      document.getElementById('artColor').value = lower;
      if (document.activeElement !== hex) hex.value = lower;
    }

    function setColor(c) {
      c = keyOf(c);
      if (!/^#[0-9a-f]{6}$/.test(c)) return;
      color = c;
      applyColorUI();
    }

    function paint(x, y, erase) {
      if (!owned(x, y)) return;
      var k = pkey(x, y);
      var target = erase ? base : keyOf(color);
      if (target === base) {
        if (art[k]) { delete art[k]; changed = true; }
      } else if (keyOf(art[k] || '') !== target) {
        art[k] = target;
        changed = true;
      }
    }

    function lineTo(a, b) {
      var x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y;
      var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
      var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
      var err = dx + dy;
      for (;;) {
        paint(x0, y0, tool === 'eraser');
        if (x0 === x1 && y0 === y1) break;
        var e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }

    function flood(sx, sy) {
      if (!owned(sx, sy)) return;
      var target = colorAt(sx, sy);
      var repl = keyOf(color);
      if (target === repl) return;
      var stack = [sx, sy];
      var seen = Object.create(null);
      while (stack.length) {
        var y = stack.pop(), x = stack.pop();
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (!owned(x, y)) continue;
        var k = pkey(x, y);
        if (seen[k]) continue;
        seen[k] = 1;
        if (colorAt(x, y) !== target) continue;
        paint(x, y, false);
        stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
      }
    }

    function point(e) {
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      var x = Math.floor((e.clientX - r.left) / r.width * w);
      var y = Math.floor((e.clientY - r.top) / r.height * h);
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      return { x: x, y: y };
    }

    function setTool(t) {
      tool = t;
      $$('.art-tool', el.modalCard).forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-tool') === t);
      });
      view.setAttribute('data-tool', t);
    }

    function finishStroke() {
      if (!drawing) return;
      drawing = false;
      last = null;
      if (changed && pending) {
        undo.push(pending);
        if (undo.length > 40) undo.shift();
      }
      pending = null;
      changed = false;
      updateMeta();
    }

    document.getElementById('artTools').addEventListener('click', function (e) {
      var b = e.target.closest('.art-tool');
      if (b) setTool(b.getAttribute('data-tool'));
    });

    document.getElementById('artColors').addEventListener('click', function (e) {
      var b = e.target.closest('.art-swatch');
      if (!b) return;
      setColor(b.getAttribute('data-color'));
      if (tool === 'pick') setTool('brush');
    });

    document.getElementById('artColor').addEventListener('input', function () {
      setColor(this.value);
    });

    hex.addEventListener('input', function () {
      var v = hex.value.trim().toLowerCase();
      if (v.charAt(0) !== '#') v = '#' + v;
      if (/^#[0-9a-f]{6}$/.test(v)) setColor(v);
    });
    hex.addEventListener('blur', function () { hex.value = color; });

    canvas.addEventListener('pointerdown', function (e) {
      var pt = point(e);
      if (!pt) return;
      if (!owned(pt.x, pt.y)) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }

      if (tool === 'pick') {
        setColor(colorAt(pt.x, pt.y));
        setTool('brush');
        return;
      }
      if (tool === 'fill') {
        pending = copyArt(art);
        changed = false;
        flood(pt.x, pt.y);
        if (changed) {
          undo.push(pending);
          if (undo.length > 40) undo.shift();
        }
        pending = null;
        changed = false;
        draw();
        updateMeta();
        return;
      }
      pending = copyArt(art);
      changed = false;
      drawing = true;
      last = pt;
      paint(pt.x, pt.y, tool === 'eraser');
      draw();
      updateMeta();
    });

    canvas.addEventListener('pointermove', function (e) {
      var pt = point(e);
      var pos = document.getElementById('artPos');
      if (!pt) { pos.textContent = '—'; return; }
      pos.textContent = 'X ' + pt.x + ' · Y ' + pt.y + (owned(pt.x, pt.y) ? '' : ' · чужое');
      if (!drawing) return;
      if (last) lineTo(last, pt);
      else paint(pt.x, pt.y, tool === 'eraser');
      last = pt;
      draw();
      updateMeta();
    });

    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);

    document.getElementById('artUndo').addEventListener('click', function () {
      if (!undo.length) return;
      art = undo.pop();
      draw();
      updateMeta();
    });

    document.getElementById('artClear').addEventListener('click', function () {
      var n = 0;
      for (var k in art) if (Object.prototype.hasOwnProperty.call(art, k)) n++;
      if (!n) return;
      if (!window.confirm('Очистить весь рисунок на этом участке?')) return;
      undo.push(copyArt(art));
      if (undo.length > 40) undo.shift();
      art = {};
      draw();
      updateMeta();
    });

    document.getElementById('artZoomIn').addEventListener('click', function () {
      cell = fitCell(cell + 2);
      draw();
      updateMeta();
    });
    document.getElementById('artZoomOut').addEventListener('click', function () {
      cell = fitCell(cell - 2);
      draw();
      updateMeta();
    });

    document.getElementById('artSave').addEventListener('click', function () {
      var btn = this;
      if (btn.disabled) return;
      artLastColor = color;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Сохраняем…';
      Store.setPlotPixels(p.id, art).then(function () {
        closeModal();
        refreshAll();
        toast('Пиксель-арт сохранён', 'ok');
      }).catch(function (err) {
        btn.disabled = false;
        btn.textContent = 'Сохранить';
        toast(err.message || 'Не удалось сохранить рисунок', 'err');
      });
    });

    draw();
    updateMeta();
    applyColorUI();
    view.scrollLeft = Math.max(0, (w * cell - view.clientWidth) / 2);
    view.scrollTop = Math.max(0, (h * cell - view.clientHeight) / 2);
  }

  /* ---------- sell part of a plot ---------- */
  function openSellPart(p) {
    var totalArea = Store.area(p);
    var allParts = Store.localParts(p);
    var wasListed = !!p.listing;
    var existingLots = Store.lotsOf(p);
    var start = wasListed
      ? p.listing.pricePerPx
      : Math.max(2, Math.round((p.acquiredPrice / totalArea) * 10) / 10);
    var largest = allParts.reduce(function (a, b) {
      return (b.w * b.h > a.w * a.h) ? b : a;
    }, allParts[0]);
    // у составной территории показываем крупнейшую область, а не весь
    // огромный габарит: иначе схема может стать невероятно большой
    var ox = largest.x, oy = largest.y;
    var w = largest.w, h = largest.h;
    var sel = { x: largest.x, y: largest.y, w: largest.w, h: largest.h };
    // если крупнейшая область уже занята лотами — начинаем со свободного пикселя
    if (Store.rectHasLot(p, sel)) {
      var probe = { x: ox, y: oy, w: 1, h: 1 };
      var free = null;
      for (var fy = oy; fy < oy + h && !free; fy++) {
        for (var fx = ox; fx < ox + w; fx++) {
          probe.x = fx; probe.y = fy;
          if (!Store.rectHasLot(p, probe)) { free = { x: fx, y: fy, w: 1, h: 1 }; break; }
        }
      }
      if (free) sel = free;
    }
    var cell = Math.max(2, Math.min(24, Math.floor(Math.min(360 / w, 200 / h))));
    var dragging = false, startPt = null;
    var wholeMode = false;

    openModal('<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="modal-head"><div><h3>Продать пиксели</h3>'
      + '<p>выделите область и назначьте цену за пиксель</p></div></div>'
      + '<div class="sp-plot"><span class="swatch-dot" style="--c:' + safeColor(p.color) + '"></span>'
      + '<div><b>' + esc(p.title) + '</b><span>' + sizeLabel(p) + '</span></div></div>'
      + (wasListed
        ? '<p class="sp-note">Объявление на весь участок будет заменено новым.</p>'
        : (existingLots.length
          ? '<p class="sp-note">На продаже уже ' + existingLots.length + ' ' + plural(existingLots.length, 'лот', 'лота', 'лотов') + '. Новый лот не должен пересекаться с ними.</p>'
          : ''))
      + '<div class="sp-view" id="spView"><canvas id="spCanvas" width="1" height="1" aria-label="Схема участка для выбора области продажи"></canvas></div>'
      + '<div class="sp-quick">'
      + '<button type="button" class="chip" data-preset="pixel">1 × 1</button>'
      + '<button type="button" class="chip" data-preset="half">Половина</button>'
      + '<button type="button" class="chip" data-preset="all">Весь участок</button>'
      + '</div>'
      + '<p class="sp-note sp-warn" id="spWarn" hidden></p>'
      + '<div class="sp-coords">'
      + '<label>X<input id="spX" type="number" min="0" value="' + ox + '"></label>'
      + '<label>Y<input id="spY" type="number" min="0" value="' + oy + '"></label>'
      + '<label>Ширина<input id="spW" type="number" min="1" value="' + w + '"></label>'
      + '<label>Высота<input id="spH" type="number" min="1" value="' + h + '"></label>'
      + '</div>'
      + '<label class="fld-label" for="spPrice">Цена за пиксель, ₽</label>'
      + '<div class="sell-field"><input id="spPrice" type="number" min="0.1" step="0.1" value="' + start + '"></div>'
      + '<div class="chips">' + [2, 5, 10, 25].map(function (v) {
        return '<button type="button" class="chip" data-price="' + v + '">' + v + ' ₽/px</button>';
      }).join('') + '</div>'
      + '<div class="sell-calc">'
      + '<div><span>Площадь лота</span><b id="spArea">—</b></div>'
      + '<div><span>Покупатель платит</span><b id="spTotal">—</b></div>'
      + '<div><span>Комиссия сайта 10%</span><b id="spComm">—</b></div>'
      + '<div class="net"><span>Вы получите</span><b id="spNet">—</b></div>'
      + '</div>'
      + '<p class="comm-note">Можно продать как весь участок, так и один пиксель или любую прямоугольную область. '
      + 'Пока лот не куплен, он остаётся частью вашего участка — территория не делится на отдельные участки.</p>'
      + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Отмена</button>'
      + '<button type="button" class="btn btn-primary" id="spGo">Выставить на продажу</button></div>');

    var canvas = document.getElementById('spCanvas');
    var ctx = canvas.getContext('2d');
    var view = document.getElementById('spView');
    var priceInput = document.getElementById('spPrice');
    var go = document.getElementById('spGo');

    function draw() {
      var cw = w * cell, ch = h * cell;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      canvas.style.width = cw + 'px';
      canvas.style.height = ch + 'px';
      ctx.imageSmoothingEnabled = false;

      // вырезы (уже проданные пиксели) — штриховка
      ctx.fillStyle = '#edf0e3';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = 'rgba(11,13,9,.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var d = -ch; d < cw; d += 8) {
        ctx.moveTo(d, 0);
        ctx.lineTo(d + ch, ch);
      }
      ctx.stroke();

      ctx.fillStyle = safeColor(p.color);
      for (var pi = 0; pi < allParts.length; pi++) {
        var lp = allParts[pi];
        ctx.fillStyle = safeColor(lp.c || p.color);
        ctx.fillRect((lp.x - ox) * cell, (lp.y - oy) * cell, lp.w * cell, lp.h * cell);
      }

      var px = p.pixels || {};
      for (var k in px) {
        if (!Object.prototype.hasOwnProperty.call(px, k)) continue;
        var kv = k.split(',');
        var ax = parseInt(kv[0], 10);
        var ay = parseInt(kv[1], 10);
        if (ax < ox || ay < oy || ax >= ox + w || ay >= oy + h) continue;
        if (!Store.containsLocal(p, ax, ay)) continue;
        ctx.fillStyle = px[k];
        ctx.fillRect((ax - ox) * cell, (ay - oy) * cell, cell, cell);
      }

      if (cell >= 7) {
        ctx.strokeStyle = 'rgba(255,255,255,.24)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var gx = 1; gx < w; gx++) {
          ctx.moveTo(gx * cell + 0.5, 0);
          ctx.lineTo(gx * cell + 0.5, ch);
        }
        for (var gy = 1; gy < h; gy++) {
          ctx.moveTo(0, gy * cell + 0.5);
          ctx.lineTo(cw, gy * cell + 0.5);
        }
        ctx.stroke();
      }

      // уже выставленные области — лёгкая лаймовая подсветка, без «разрезания»
      function drawExistingLots() {
        for (var li = 0; li < existingLots.length; li++) {
          var lot = existingLots[li];
          var lx = (lot.x - ox) * cell, ly = (lot.y - oy) * cell;
          ctx.fillStyle = 'rgba(195,245,60,.32)';
          ctx.fillRect(lx, ly, lot.w * cell, lot.h * cell);
          ctx.strokeStyle = 'rgba(11,13,9,.5)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(lx + .5, ly + .5, Math.max(0, lot.w * cell - 1), Math.max(0, lot.h * cell - 1));
          ctx.setLineDash([]);
        }
      }

      if (wholeMode) {
        ctx.fillStyle = 'rgba(195,245,60,.4)';
        for (var wi = 0; wi < allParts.length; wi++) {
          var wp = allParts[wi];
          ctx.fillRect((wp.x - ox) * cell, (wp.y - oy) * cell, wp.w * cell, wp.h * cell);
        }
        ctx.strokeStyle = '#0b0d09';
        ctx.lineWidth = 2;
        for (var oi = 0; oi < allParts.length; oi++) {
          var op = allParts[oi];
          ctx.strokeRect((op.x - ox) * cell + 1, (op.y - oy) * cell + 1,
            Math.max(0, op.w * cell - 2), Math.max(0, op.h * cell - 2));
        }
      } else if (sel) {
        var valid = Store.coversLocal(p, sel) && !Store.rectHasLot(p, sel);
        var sx = (sel.x - ox) * cell, sy = (sel.y - oy) * cell, sw = sel.w * cell, sh = sel.h * cell;
        ctx.fillStyle = 'rgba(11,13,9,.55)';
        ctx.fillRect(0, 0, cw, sy);
        ctx.fillRect(0, sy + sh, cw, ch - sy - sh);
        ctx.fillRect(0, sy, sx, sh);
        ctx.fillRect(sx + sw, sy, cw - sx - sw, sh);
        // лоты показываем поверх затемнения, чтобы их было видно при выделении
        drawExistingLots();
        ctx.strokeStyle = valid ? '#0b0d09' : '#d94a3d';
        ctx.lineWidth = 4;
        ctx.strokeRect(sx - 2, sy - 2, sw + 4, sh + 4);
        ctx.strokeStyle = valid ? '#c3f53c' : '#d94a3d';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2);
        // внутренняя рамка видна, даже когда выбрана вся площадь
        ctx.strokeRect(sx + 1, sy + 1, Math.max(0, sw - 2), Math.max(0, sh - 2));
      }
    }

    function syncInputs() {
      document.getElementById('spX').value = sel.x;
      document.getElementById('spY').value = sel.y;
      document.getElementById('spW').value = sel.w;
      document.getElementById('spH').value = sel.h;
    }

    function readInputs() {
      var x = parseInt(document.getElementById('spX').value, 10);
      var y = parseInt(document.getElementById('spY').value, 10);
      var ww = parseInt(document.getElementById('spW').value, 10);
      var hh = parseInt(document.getElementById('spH').value, 10);
      if (!isFinite(x) || !isFinite(y) || !isFinite(ww) || !isFinite(hh)) return false;
      if (ww < 1 || hh < 1 || x < ox || y < oy || x + ww > ox + w || y + hh > oy + h) return false;
      sel = { x: x, y: y, w: ww, h: hh };
      return true;
    }

    function calc() {
      var v = parseFloat(priceInput.value);
      var okPrice = isFinite(v) && v >= 0.1 && v <= 10000;
      var area = wholeMode ? totalArea : (sel ? sel.w * sel.h : 0);
      var owned = wholeMode || (sel && Store.coversLocal(p, sel));
      var busy = !wholeMode && sel && Store.rectHasLot(p, sel);
      var valid = owned && !busy;
      var total = okPrice ? Math.max(1, Math.round(area * v)) : 0;
      var comm = okPrice ? Math.round(total * Store.COMMISSION) : 0;
      document.getElementById('spArea').textContent = fmtInt(area) + ' px';
      document.getElementById('spTotal').textContent = okPrice ? fmtMoney(total) : '—';
      document.getElementById('spComm').textContent = okPrice ? '−' + fmtMoney(comm) : '—';
      document.getElementById('spNet').textContent = okPrice ? fmtMoney(total - comm) : '—';
      var warn = document.getElementById('spWarn');
      if (!owned) {
        warn.hidden = false;
        warn.textContent = 'В выделении есть пиксели, которые вам не принадлежат.';
      } else if (busy) {
        warn.hidden = false;
        warn.textContent = 'Эта область пересекается с уже выставленным лотом.';
      } else {
        warn.hidden = true;
      }
      go.disabled = !okPrice || !valid;
      go.textContent = wholeMode ? 'Выставить весь участок' : 'Выставить на продажу';
    }

    function point(e) {
      var r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      var x = Math.floor((e.clientX - r.left) / r.width * w) + ox;
      var y = Math.floor((e.clientY - r.top) / r.height * h) + oy;
      if (x < ox || y < oy || x >= ox + w || y >= oy + h) return null;
      return { x: x, y: y };
    }

    canvas.addEventListener('pointerdown', function (e) {
      var pt = point(e);
      if (!pt) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      wholeMode = false;
      dragging = true;
      startPt = pt;
      sel = { x: pt.x, y: pt.y, w: 1, h: 1 };
      syncInputs();
      draw();
      calc();
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!dragging || !startPt) return;
      var pt = point(e);
      if (!pt) return;
      sel = {
        x: Math.min(startPt.x, pt.x),
        y: Math.min(startPt.y, pt.y),
        w: Math.abs(pt.x - startPt.x) + 1,
        h: Math.abs(pt.y - startPt.y) + 1
      };
      syncInputs();
      draw();
      calc();
    });

    canvas.addEventListener('pointerup', function () {
      dragging = false;
      startPt = null;
    });
    canvas.addEventListener('pointercancel', function () {
      dragging = false;
      startPt = null;
    });

    $$('.sp-coords input', el.modalCard).forEach(function (input) {
      input.addEventListener('change', function () {
        wholeMode = false;
        if (readInputs()) {
          syncInputs();
          draw();
          calc();
        } else {
          syncInputs();
        }
      });
    });

    $$('.sp-quick .chip', el.modalCard).forEach(function (chip) {
      chip.addEventListener('click', function () {
        var preset = chip.getAttribute('data-preset');
        if (preset === 'pixel') {
          wholeMode = false;
          sel = {
            x: largest.x + Math.floor(largest.w / 2),
            y: largest.y + Math.floor(largest.h / 2),
            w: 1, h: 1
          };
        } else if (preset === 'half') {
          wholeMode = false;
          sel = {
            x: largest.x,
            y: largest.y,
            w: Math.max(1, Math.ceil(largest.w / 2)),
            h: Math.max(1, Math.ceil(largest.h / 2))
          };
        } else {
          wholeMode = true;
        }
        syncInputs();
        draw();
        calc();
      });
    });

    priceInput.addEventListener('input', calc);
    $$('.chips .chip', el.modalCard).forEach(function (chip) {
      if (!chip.getAttribute('data-price')) return;
      chip.addEventListener('click', function () {
        priceInput.value = chip.getAttribute('data-price');
        calc();
      });
    });

    go.addEventListener('click', function () {
      var v = parseFloat(priceInput.value);
      if (!isFinite(v) || v < 0.1 || v > 10000) { toast('Цена должна быть от 0,1 до 10 000 ₽/px', 'err'); return; }
      if (!wholeMode) {
        if (!readInputs()) { toast('Область должна быть внутри участка', 'err'); return; }
        if (!Store.coversLocal(p, sel)) { toast('В выделении есть чужие пиксели', 'err'); return; }
        if (Store.rectHasLot(p, sel)) { toast('Эта область уже выставлена', 'err'); return; }
      }
      go.disabled = true;
      var release = function () { go.disabled = false; };
      if (wholeMode) {
        Store.listPlot(p.id, v).then(function (listed) {
          if (!listed) { release(); toast('Не удалось выставить участок', 'err'); return; }
          closeModal();
          refreshAll();
          map.focusRect(p);
          toast('Весь участок выставлен: ' + fmtInt(totalArea) + ' px по ' + fmtPerPx(v), 'ok');
        }).catch(function (err) {
          release();
          toast(err.message || 'Не удалось выставить участок', 'err');
        });
        return;
      }
      Store.listPart(p.id, sel, v).then(function (res) {
        if (!res) { release(); toast('Не удалось выставить часть участка', 'err'); return; }
        closeModal();
        refreshAll();
        map.focusRect(p);
        toast('Выставлено ' + fmtInt(sel.w * sel.h) + ' px по ' + fmtPerPx(v) + ' · участок остался единым', 'ok');
      }).catch(function (err) {
        release();
        toast(err.message || 'Не удалось выставить часть участка', 'err');
      });
    });

    draw();
    syncInputs();
    calc();
    view.scrollLeft = Math.max(0, (w * cell - view.clientWidth) / 2);
    view.scrollTop = Math.max(0, (h * cell - view.clientHeight) / 2);
  }

  /* ---------- sell ---------- */
  function openSell(p) {
    var area = Store.area(p);
    var wasListed = !!p.listing;
    var start = wasListed
      ? p.listing.pricePerPx
      : Math.max(2, Math.round((p.acquiredPrice / area) * 10) / 10);

    var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="modal-head"><div><h3>' + (wasListed ? 'Изменить цену' : 'Продать участок') + '</h3>'
      + '<p>лот появится на карте и в маркете</p></div></div>'
      + '<div class="sell-plot"><span class="swatch-dot" style="--c:' + safeColor(p.color) + '"></span>'
      + '<div><b>' + esc(p.title) + '</b><span>' + sizeLabel(p) + '</span></div></div>'
      + (p.lots && p.lots.length ? '<p class="sp-note">Отдельные лоты будут заменены объявлением на весь участок.</p>' : '')
      + '<label class="fld-label" for="sellPrice">Цена за пиксель, ₽</label>'
      + '<div class="sell-field"><input id="sellPrice" type="number" min="0.1" step="0.1" value="' + start + '"></div>'
      + '<div class="chips">' + [2, 5, 10, 25].map(function (v) {
        return '<button type="button" class="chip" data-price="' + v + '">' + v + ' ₽/px</button>';
      }).join('') + '</div>'
      + '<div class="sell-calc">'
      + '<div><span>Покупатель платит</span><b id="sellTotal">—</b></div>'
      + '<div><span>Комиссия сайта 10%</span><b id="sellComm">—</b></div>'
      + '<div class="net"><span>Вы получите</span><b id="sellNet">—</b></div>'
      + '</div>'
      + '<p class="comm-note">Покупатель платит указанную сумму. Сайт удерживает 10% комиссии, остальное получает продавец.</p>'
      + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Отмена</button>'
      + '<button type="button" class="btn btn-primary" id="sellGo">' + (wasListed ? 'Обновить цену' : 'Выставить на продажу') + '</button></div>';
    openModal(html);

    var input = document.getElementById('sellPrice');
    var go = document.getElementById('sellGo');

    function calc() {
      var v = parseFloat(input.value);
      var ok = isFinite(v) && v >= 0.1 && v <= 10000;
      var total = ok ? Math.max(1, Math.round(area * v)) : 0;
      var comm = ok ? Math.round(total * Store.COMMISSION) : 0;
      document.getElementById('sellTotal').textContent = ok ? fmtMoney(total) : '—';
      document.getElementById('sellComm').textContent = ok ? '−' + fmtMoney(comm) : '—';
      document.getElementById('sellNet').textContent = ok ? fmtMoney(total - comm) : '—';
      go.disabled = !ok;
    }

    input.addEventListener('input', calc);
    $$('.chip', el.modalCard).forEach(function (chip) {
      chip.addEventListener('click', function () {
        input.value = chip.getAttribute('data-price');
        calc();
      });
    });
    calc();

    go.addEventListener('click', function () {
      var v = parseFloat(input.value);
      if (!isFinite(v) || v < 0.1 || v > 10000) { toast('Цена должна быть от 0,1 до 10 000 ₽/px', 'err'); return; }
      go.disabled = true;
      Store.listPlot(p.id, v).then(function () {
        closeModal();
        refreshAll();
        toast(wasListed ? 'Цена обновлена' : 'Лот выставлен на продажу', 'ok');
      }).catch(function (err) {
        go.disabled = false;
        toast(err.message || 'Не удалось выставить лот', 'err');
      });
    });
  }

  /* ---------- help ---------- */
  function openHelp() {
    var st = Store.stats();
    var html = '<button type="button" class="modal-x" data-close aria-label="Закрыть">×</button>'
      + '<div class="modal-head"><div><h3>Как это работает</h3><p>Прототип рынка пикселей 10 000 × 10 000</p></div></div>'
      + '<div class="help-steps">'
      + step('1', 'Войдите в аккаунт', 'Никнейм и пароль — этого достаточно. Аккаунт общий для сайта: с любого устройства вы увидите ту же карту, свои участки и баланс.')
      + step('2', 'Выделите участок', 'Потяните мышью по свободной области холста. Цена — 1 ₽ за пиксель на первичной продаже. Пополнение демо: СБП по QR-коду или банковская карта, реальные деньги не списываются.')
      + step('3', 'Оформите и нарисуйте', 'Задайте название, ссылку и цвет, затем откройте «Рисовать»: кисть, ластик, заливка, пипетка и свой цвет для каждого пикселя.')
      + step('4', 'Продавайте', 'Назначьте цену за пиксель для всего участка или продайте часть — вплоть до одного пикселя. Лот остаётся внутри вашего участка, поэтому территория не делится. При покупке пиксели вливаются в территорию покупателя — без нового участка и рамок. Сайт берёт 10% с перепродажи.')
      + '</div>'
      + '<div class="help-stats">'
      + '<div><span>Средняя</span><b>' + (st.count ? fmtNum1(st.avg) : '—') + ' ₽/px</b></div>'
      + '<div><span>Медиана</span><b>' + (st.count ? fmtNum1(st.median) : '—') + ' ₽/px</b></div>'
      + '<div><span>Лотов</span><b>' + st.count + '</b></div>'
      + '</div>'
      + '<p class="modal-note">Это демо-прототип с общим сервером: карта, участки, лоты и баланс хранятся на сервере и видны всем посетителям. '
      + 'Реальные деньги не используются. Для запуска нужен локальный сервер — см. README.</p>'
      + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>Понятно</button>'
      + '<button type="button" class="btn btn-primary" id="helpBuy">Выбрать участок</button></div>';

    openModal(html);
    document.getElementById('helpBuy').addEventListener('click', function () {
      closeModal();
      setTab('buy');
      if (window.innerWidth <= 900) closePanel();
    });
  }

  function step(n, title, text) {
    return '<div class="help-step"><i>' + n + '</i><div><b>' + title + '</b><span>' + text + '</span></div></div>';
  }

  /* ---------- events ---------- */
  function initEvents() {
    el.helpBtn.addEventListener('click', openHelp);
    el.userBtn.addEventListener('click', function () {
      if (Store.isAuthed()) openAccount();
      else openAuth({});
    });
    el.mobilePanelBtn.addEventListener('click', togglePanel);
    el.panelScrim.addEventListener('click', closePanel);
    if (el.walletTopUp) {
      el.walletTopUp.addEventListener('click', function () {
        openTopUp({});
      });
    }
    if (el.topBalanceBtn) {
      el.topBalanceBtn.addEventListener('click', function () {
        openTopUp({});
      });
    }

    el.marketSort.addEventListener('change', function () {
      marketSort = this.value;
      renderMarket();
    });

    el.marketList.addEventListener('click', function (e) {
      var buy = e.target.closest('[data-buy]');
      if (buy) {
        e.stopPropagation();
        startResaleBuy(buy.getAttribute('data-buy'));
        return;
      }
      var card = e.target.closest('[data-plot]');
      if (card) openPlotById(card.getAttribute('data-plot'));
    });

    el.myList.addEventListener('click', function (e) {
      var card = e.target.closest('[data-plot]');
      if (card) openPlotById(card.getAttribute('data-plot'));
    });

    var backdrop = el.modal.querySelector('.modal-backdrop');
    if (backdrop) backdrop.addEventListener('click', closeModal);

    window.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
    });

    el.buyTitle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') el.buyBtn.click();
    });
    el.buyLink.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') el.buyBtn.click();
    });
  }

  function togglePanel() {
    var open = el.sidebar.classList.toggle('open');
    el.panelScrim.classList.toggle('show', open);
  }

  function closePanel() {
    el.sidebar.classList.remove('open');
    el.panelScrim.classList.remove('show');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();



