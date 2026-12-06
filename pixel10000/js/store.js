/* PIXEL 10000 — данные и демо-рынок (общая логика для браузера и сервера) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Store = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var WORLD = 10000;
  var BASE_PRICE = 1;       // ₽ за пиксель при первичной продаже
  var COMMISSION = 0.10;    // комиссия сайта при перепродаже
  var START_BALANCE = 50000; // стартовый демо-баланс покупателя
  var STORAGE_KEY = 'pixel10000.v1';

  var PALETTE = [
    '#22d3ee', '#8b5cf6', '#f472b6', '#a3e635', '#fbbf24', '#fb7185',
    '#34d399', '#60a5fa', '#f97316', '#e879f9', '#2dd4bf', '#facc15',
    '#94a3b8', '#ef4444', '#818cf8', '#4ade80'
  ];

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  /* Участок может состоять из нескольких прямоугольников (после продажи
     внутренней части остаётся «территория» с вырезами). parts хранятся
     в локальных координатах участка, а x/y/w/h — общий прямоугольник. */
  function localParts(p) {
    return (p.parts && p.parts.length) ? p.parts : [{ x: 0, y: 0, w: p.w, h: p.h }];
  }

  function plotArea(p) {
    var ps = localParts(p);
    var area = 0;
    for (var i = 0; i < ps.length; i++) area += ps[i].w * ps[i].h;
    return area;
  }

  function containsLocal(p, lx, ly) {
    var ps = localParts(p);
    for (var i = 0; i < ps.length; i++) {
      var r = ps[i];
      if (lx >= r.x && lx < r.x + r.w && ly >= r.y && ly < r.y + r.h) return true;
    }
    return false;
  }

  function coversLocal(p, rect) {
    if (!rect || rect.w < 1 || rect.h < 1) return false;
    var need = rect.w * rect.h;
    var got = 0;
    var ps = localParts(p);
    for (var i = 0; i < ps.length; i++) {
      var r = ps[i];
      var x0 = Math.max(rect.x, r.x), y0 = Math.max(rect.y, r.y);
      var x1 = Math.min(rect.x + rect.w, r.x + r.w);
      var y1 = Math.min(rect.y + rect.h, r.y + r.h);
      if (x1 > x0 && y1 > y0) got += (x1 - x0) * (y1 - y0);
    }
    return got >= need;
  }

  function subtractRect(rect, cut) {
    if (!overlaps(rect, cut)) return [rect];
    function piece(x, y, w, h) {
      var r = { x: x, y: y, w: w, h: h };
      if (rect.c) r.c = rect.c;
      return r;
    }
    var out = [];
    var iy = Math.max(rect.y, cut.y);
    var ih = Math.min(rect.y + rect.h, cut.y + cut.h) - iy;
    if (cut.y > rect.y) out.push(piece(rect.x, rect.y, rect.w, cut.y - rect.y));
    if (cut.y + cut.h < rect.y + rect.h) {
      out.push(piece(rect.x, cut.y + cut.h, rect.w, rect.y + rect.h - (cut.y + cut.h)));
    }
    if (cut.x > rect.x) out.push(piece(rect.x, iy, cut.x - rect.x, ih));
    if (cut.x + cut.w < rect.x + rect.w) {
      out.push(piece(cut.x + cut.w, iy, rect.x + rect.w - (cut.x + cut.w), ih));
    }
    return out;
  }

  /* Лоты на продажу — это области ВНУТРИ участка, а не отдельные участки.
     Пока лот не куплен, территория владельца остаётся единым целым. */
  function plotLots(p) {
    return (p && p.lots && p.lots.length) ? p.lots : [];
  }

  function rectHasLot(p, rect) {
    var lots = plotLots(p);
    for (var i = 0; i < lots.length; i++) {
      if (overlaps(rect, lots[i])) return true;
    }
    return false;
  }

  /* Склеивает соприкасающиеся прямоугольники одного цвета, чтобы купленные
     пиксели не превращались в отдельные «секторы». Разный цвет сохраняем
     отдельными областями — территория остаётся единой, но рисунок цветов
     не теряется. */
  function normalizeParts(rects) {
    var list = [];
    for (var i = 0; i < rects.length; i++) {
      var r = { x: rects[i].x, y: rects[i].y, w: rects[i].w, h: rects[i].h };
      if (rects[i].c) r.c = rects[i].c;
      list.push(r);
    }
    function sameColor(a, b) {
      return String(a.c || '').toLowerCase() === String(b.c || '').toLowerCase();
    }
    var changed = true;
    while (changed) {
      changed = false;
      for (var a = 0; a < list.length && !changed; a++) {
        for (var b = a + 1; b < list.length; b++) {
          var ra = list[a], rb = list[b], merged = null;
          if (!sameColor(ra, rb)) continue;
          if (ra.x === rb.x && ra.w === rb.w && (ra.y + ra.h === rb.y || rb.y + rb.h === ra.y)) {
            merged = {
              x: ra.x, y: Math.min(ra.y, rb.y), w: ra.w, h: ra.h + rb.h
            };
          } else if (ra.y === rb.y && ra.h === rb.h && (ra.x + ra.w === rb.x || rb.x + rb.w === ra.x)) {
            merged = {
              x: Math.min(ra.x, rb.x), y: ra.y, w: ra.w + rb.w, h: ra.h
            };
          } else if (ra.x <= rb.x && ra.y <= rb.y &&
                     ra.x + ra.w >= rb.x + rb.w && ra.y + ra.h >= rb.y + rb.h) {
            merged = ra;
          } else if (rb.x <= ra.x && rb.y <= ra.y &&
                     rb.x + rb.w >= ra.x + ra.w && rb.y + rb.h >= ra.y + ra.h) {
            merged = rb;
          }
          if (merged) {
            if (ra.c) merged.c = ra.c;
            list[a] = merged;
            list.splice(b, 1);
            changed = true;
            break;
          }
        }
      }
    }
    return list;
  }

  /* Вырезает область из участка. Мутирует plot, возвращает остаток и
     данные для вливания области в территорию покупателя. null — если
     вырезать нечего. */
  function carvePlot(plot, selRect, at) {
    var sourceParts = localParts(plot).map(function (r) {
      var copy = { x: r.x, y: r.y, w: r.w, h: r.h };
      if (r.c) copy.c = r.c;
      return copy;
    });
    var totalArea = plotArea(plot);
    var carvedColor = plot.color;
    for (var ci = 0; ci < sourceParts.length; ci++) {
      var cp = sourceParts[ci];
      if (selRect.x >= cp.x && selRect.y >= cp.y &&
          selRect.x < cp.x + cp.w && selRect.y < cp.y + cp.h) {
        carvedColor = cp.c || plot.color;
        break;
      }
    }
    var rest = [];
    for (var i = 0; i < sourceParts.length; i++) {
      var pieces = subtractRect(sourceParts[i], selRect);
      for (var j = 0; j < pieces.length; j++) rest.push(pieces[j]);
    }
    if (!rest.length) return null;

    var newBox = rest.length === 1
      ? rest[0]
      : { x: 0, y: 0, w: plot.w, h: plot.h };
    var srcArt = plot.pixels || {};
    var carvedPixels = {}, carvedCount = 0;
    var pixels = {}, count = 0;

    for (var k in srcArt) {
      if (!Object.prototype.hasOwnProperty.call(srcArt, k)) continue;
      var parts = k.split(',');
      var ax = parseInt(parts[0], 10);
      var ay = parseInt(parts[1], 10);

      if (ax >= selRect.x && ay >= selRect.y &&
          ax < selRect.x + selRect.w && ay < selRect.y + selRect.h) {
        carvedPixels[(ax - selRect.x) + ',' + (ay - selRect.y)] = srcArt[k];
        carvedCount++;
        continue;
      }

      var inRest = false;
      for (var r = 0; r < rest.length; r++) {
        var rr = rest[r];
        if (ax >= rr.x && ay >= rr.y && ax < rr.x + rr.w && ay < rr.y + rr.h) {
          inRest = true;
          break;
        }
      }
      if (!inRest) continue;
      var nx = ax - newBox.x, ny = ay - newBox.y;
      if (nx < 0 || ny < 0 || nx >= newBox.w || ny >= newBox.h) continue;
      pixels[nx + ',' + ny] = srcArt[k];
      count++;
    }

    plot.x += newBox.x;
    plot.y += newBox.y;
    plot.w = newBox.w;
    plot.h = newBox.h;
    if (rest.length > 1) plot.parts = rest;
    else delete plot.parts;
    if (count) {
      plot.pixels = pixels;
      plot.artCount = count;
    } else {
      delete plot.pixels;
      delete plot.artCount;
    }
    plot.acquiredPrice = Math.max(0, Math.round((plot.acquiredPrice || 0) * (totalArea - selRect.w * selRect.h) / totalArea));

    // остальные лоты остаются на местах относительно нового габарита
    var lots = plotLots(plot);
    for (var li = 0; li < lots.length; li++) {
      lots[li].x -= newBox.x;
      lots[li].y -= newBox.y;
    }

    return {
      rest: rest,
      newBox: newBox,
      totalArea: totalArea,
      carvedPixels: carvedPixels,
      carvedCount: carvedCount,
      carvedColor: carvedColor
    };
  }

  var TITLES = [
    'NEON DREAM', 'Кот в космосе', '8-bit avatars', 'Мем-архив', 'Pixel Farm', 'Лавка чудес',
    'SKYLINE', 'Ретро-игры', 'Moon Labs', 'Тихий уголок', 'GIF-станция', 'Звёздный порт',
    'Pixel Art Club', 'Собака-робот', 'Лента новостей', 'Дом у моря', 'Всё по 1 ₽', 'Тайный сад',
    'Cyber Cafe', 'Гараж 404', 'Солнечная станция', 'Малая родина', 'Кибер-роза', 'Город огней',
    'Пушистый код', 'Зеркальный зал', 'Космос рядом', 'Пиксель-бар', 'Улитка-ниндзя', 'Ретро-волна'
  ];

  var OWNERS = [
    'neon_dream', 'kot_vasya', 'pixel_lord', 'masha.design', '8bit_alex', 'cyber_ira',
    'seller_2077', 'pixel_pushka', 'tanya_px', 'max_market', 'web_artel', 'boss_pixel',
    'nina.draws', 'retro_guy'
  ].map(function (name, i) { return { id: 'u' + (i + 1), name: name }; });

  function seed() {
    var r = mulberry32(0x5EED2026);
    var rf = function (a, b) { return a + r() * (b - a); };
    var ri = function (a, b) { return Math.floor(a + r() * (b - a + 1)); };
    var pick = function (arr) { return arr[Math.floor(r() * arr.length)]; };
    var now = Date.now();
    var me = { id: 'me', name: 'Вы', balance: START_BALANCE };
    var plots = [];
    var sales = [];
    var seqPlot = 1;
    var seqSale = 1;

    function pushPlot(rect, owner, opts) {
      opts = opts || {};
      var area = rect.w * rect.h;
      var plot = {
        id: 'p' + seqPlot++,
        x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        color: opts.color || pick(PALETTE),
        title: opts.title || pick(TITLES),
        link: opts.link || '',
        owner: { id: owner.id, name: owner.name },
        acquiredPrice: opts.acquiredPrice != null ? opts.acquiredPrice : area * BASE_PRICE,
        acquiredAt: opts.acquiredAt || now - ri(0, 90) * 86400000,
        listing: opts.listing || null
      };
      plots.push(plot);
      return plot;
    }

    // два участка, которые уже принадлежат демо-пользователю
    pushPlot({ x: 4850, y: 4850, w: 48, h: 32 }, me, {
      title: 'Мой первый пиксель', color: '#22d3ee', acquiredAt: now - 12 * 86400000
    });
    pushPlot({ x: 4930, y: 4940, w: 36, h: 36 }, me, {
      title: 'Витрина', color: '#f472b6', acquiredAt: now - 6 * 86400000,
      listing: { pricePerPx: 4.5, total: Math.round(36 * 36 * 4.5), at: now - 4 * 3600000 }
    });

    var guard = 0;
    while (plots.length < 300 && guard < 40000) {
      guard++;
      var big = r() < 0.2;
      var w = big ? ri(46, 132) : ri(6, 42);
      var h = big ? ri(46, 132) : ri(6, 42);
      var x, y;
      if (r() < 0.76) {
        x = Math.round(5000 + (r() + r() + r() - 1.5) * 2700 - w / 2);
        y = Math.round(5000 + (r() + r() + r() - 1.5) * 2700 - h / 2);
      } else {
        x = ri(90, WORLD - w - 90);
        y = ri(90, WORLD - h - 90);
      }
      x = Math.max(40, Math.min(WORLD - w - 40, x));
      y = Math.max(40, Math.min(WORLD - h - 40, y));
      var rect = { x: x, y: y, w: w, h: h };
      var busy = false;
      for (var i = 0; i < plots.length; i++) {
        if (overlaps(rect, plots[i])) { busy = true; break; }
      }
      if (busy) continue;

      var owner = pick(OWNERS);
      var listing = null;
      if (r() < 0.33) {
        var roll = r();
        var perPx = roll < 0.52 ? rf(1.2, 4) : roll < 0.84 ? rf(4, 9) : rf(9, 30);
        perPx = Math.round(perPx * 10) / 10;
        listing = { pricePerPx: perPx, total: Math.max(1, Math.round(w * h * perPx)), at: now - ri(0, 30) * 3600000 };
      }
      pushPlot(rect, owner, {
        listing: listing,
        link: r() < 0.16 ? 'https://example.com/pixel/' + seqPlot : '',
        acquiredAt: now - ri(1, 120) * 86400000,
        acquiredPrice: Math.round(w * h * (r() < 0.7 ? 1 : rf(1.5, 6)))
      });
    }

    // история сделок
    var pool = plots.filter(function (p) { return p.owner.id !== 'me'; });
    for (var k = 0; k < 44 && pool.length; k++) {
      var plot = pool.splice(Math.floor(r() * pool.length), 1)[0];
      var area = plot.w * plot.h;
      var price = Math.max(1, Math.round(area * rf(1.2, 12)));
      var at = now - ri(0, 20) * 86400000 - ri(0, 23) * 3600000;
      var seller = pick(OWNERS);
      if (seller.id === plot.owner.id) seller = OWNERS[(OWNERS.indexOf(seller) + 1) % OWNERS.length];
      sales.push({
        id: 's' + seqSale++,
        plotId: plot.id,
        x: plot.x, y: plot.y, w: plot.w, h: plot.h,
        color: plot.color, title: plot.title,
        price: price,
        commission: Math.round(price * COMMISSION),
        seller: { id: seller.id, name: seller.name },
        buyer: { id: plot.owner.id, name: plot.owner.name },
        at: at
      });
      plot.acquiredPrice = price;
      plot.acquiredAt = at;
    }
    sales.sort(function (a, b) { return b.at - a.at; });

    return {
      v: 1,
      me: me,
      plots: plots,
      sales: sales,
      seq: { plot: seqPlot, sale: seqSale, lot: 1 }
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.plots) || !parsed.seq) return null;

      // мягкая миграция: добавляем внутренний баланс старым сохранениям
      if (!parsed.me || typeof parsed.me !== 'object') parsed.me = { id: 'me', name: 'Вы' };
      var savedBalance = Number(parsed.me.balance);
      parsed.me.balance = isFinite(savedBalance) ? Math.max(0, Math.round(savedBalance)) : START_BALANCE;

      // мягкая миграция старых сохранений: добавляем нумерацию лотов
      var maxLot = 0;
      parsed.plots.forEach(function (p) {
        if (p.lots && !Array.isArray(p.lots)) delete p.lots;
        (p.lots || []).forEach(function (lot) {
          var m = /^L(\d+)$/.exec(String(lot && lot.id));
          if (m) maxLot = Math.max(maxLot, parseInt(m[1], 10));
        });
      });
      if (!parsed.seq.lot || parsed.seq.lot <= maxLot) parsed.seq.lot = maxLot + 1;
      return parsed;
    } catch (e) { /* ignore */ }
    return null;
  }

  var Store = {
    WORLD: WORLD,
    BASE_PRICE: BASE_PRICE,
    COMMISSION: COMMISSION,
    PALETTE: PALETTE,
    storageOk: true,
    state: null,

    save: function () {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        this.storageOk = true;
      } catch (e) {
        this.storageOk = false;
      }
    },

    reset: function () {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      this.state = seed();
      this.save();
    },

    /* ---------- внутренний баланс ---------- */
    balance: function () {
      var v = Number(this.state && this.state.me && this.state.me.balance);
      return isFinite(v) ? Math.max(0, Math.round(v)) : 0;
    },

    topUp: function (amount) {
      var v = Math.round(Number(amount) || 0);
      if (!(v > 0)) return null;
      this.state.me.balance = this.balance() + v;
      this.save();
      return this.state.me.balance;
    },

    spend: function (amount) {
      var v = Math.round(Number(amount) || 0);
      var bal = this.balance();
      if (!(v > 0) || bal < v) return false;
      this.state.me.balance = bal - v;
      this.save();
      return true;
    },

    priceFor: function (rect) {
      return Math.max(1, Math.round(rect.w * rect.h * BASE_PRICE));
    },

    rectFree: function (rect, ignoreId) {
      if (!rect) return false;
      if (rect.x < 0 || rect.y < 0 || rect.w < 1 || rect.h < 1) return false;
      if (rect.x + rect.w > WORLD || rect.y + rect.h > WORLD) return false;
      var plots = this.state.plots;
      for (var i = 0; i < plots.length; i++) {
        var p = plots[i];
        if (ignoreId && p.id === ignoreId) continue;
        var ps = localParts(p);
        for (var j = 0; j < ps.length; j++) {
          var part = ps[j];
          if (overlaps(rect, {
            x: p.x + part.x, y: p.y + part.y, w: part.w, h: part.h
          })) return false;
        }
      }
      return true;
    },

    plotAt: function (x, y) {
      var plots = this.state.plots;
      for (var i = plots.length - 1; i >= 0; i--) {
        var p = plots[i];
        if (containsLocal(p, x - p.x, y - p.y)) return p;
      }
      return null;
    },

    /* Прямоугольники участка в мировых координатах. */
    rects: function (p) {
      var ps = localParts(p);
      var out = [];
      for (var i = 0; i < ps.length; i++) {
        var r = { x: p.x + ps[i].x, y: p.y + ps[i].y, w: ps[i].w, h: ps[i].h };
        if (ps[i].c) r.c = ps[i].c;
        out.push(r);
      }
      return out;
    },

    localParts: localParts,
    area: plotArea,
    containsLocal: containsLocal,
    coversLocal: coversLocal,
    lotsOf: plotLots,
    rectHasLot: rectHasLot,

    byId: function (id) {
      var plots = this.state.plots;
      for (var i = 0; i < plots.length; i++) if (plots[i].id === id) return plots[i];
      return null;
    },

    isMine: function (plot) {
      var me = this.state && this.state.me;
      return !!plot && !!me && plot.owner && plot.owner.id === me.id;
    },

    addPlot: function (rect, opts) {
      opts = opts || {};
      if (!this.rectFree(rect)) return null;
      var area = rect.w * rect.h;
      var num = this.state.seq.plot++;
      var plot = {
        id: 'p' + num,
        x: rect.x, y: rect.y, w: rect.w, h: rect.h,
        color: opts.color || PALETTE[0],
        title: (opts.title || '').trim() || ('Участок #' + num),
        link: (opts.link || '').trim(),
        owner: { id: this.state.me.id, name: this.state.me.name },
        acquiredPrice: area * BASE_PRICE,
        acquiredAt: Date.now(),
        listing: null
      };
      this.state.plots.push(plot);
      this.save();
      return plot;
    },

    /* Куда вливать купленные пиксели: ближайшая моя территория
       (минимальное расширение общего прямоугольника). */
    territoryFor: function (rect) {
      var best = null, bestCost = Infinity;
      for (var i = 0; i < this.state.plots.length; i++) {
        var p = this.state.plots[i];
        if (!this.isMine(p)) continue;
        var x0 = Math.min(p.x, rect.x), y0 = Math.min(p.y, rect.y);
        var x1 = Math.max(p.x + p.w, rect.x + rect.w);
        var y1 = Math.max(p.y + p.h, rect.y + rect.h);
        var cost = (x1 - x0) * (y1 - y0);
        if (cost < bestCost) { best = p; bestCost = cost; }
      }
      return best;
    },

    /* Добавляет прямоугольник (в мировых координатах) и его рисунок
       к территории покупателя. Никаких новых участков и рамок. */
    mergeRegion: function (target, rect, rectPixels, price) {
      if (!target || !rect || rect.w < 1 || rect.h < 1) return target;
      var regionColor = String(rect.c || target.color || '').toLowerCase();
      var oldParts = localParts(target).map(function (r) {
        var copy = { x: r.x, y: r.y, w: r.w, h: r.h };
        if (r.c) copy.c = r.c;
        return copy;
      });
      var oldPixels = target.pixels || {};

      var x0 = Math.min(target.x, rect.x);
      var y0 = Math.min(target.y, rect.y);
      var x1 = Math.max(target.x + target.w, rect.x + rect.w);
      var y1 = Math.max(target.y + target.h, rect.y + rect.h);
      var dx = target.x - x0, dy = target.y - y0;

      var parts = [];
      for (var i = 0; i < oldParts.length; i++) {
        var op = {
          x: oldParts[i].x + dx,
          y: oldParts[i].y + dy,
          w: oldParts[i].w,
          h: oldParts[i].h
        };
        if (oldParts[i].c) op.c = oldParts[i].c;
        parts.push(op);
      }
      var newPart = { x: rect.x - x0, y: rect.y - y0, w: rect.w, h: rect.h };
      if (regionColor && regionColor !== String(target.color || '').toLowerCase()) {
        newPart.c = regionColor;
      }
      parts.push(newPart);
      parts = normalizeParts(parts);

      var pixels = {};
      var count = 0;
      for (var k in oldPixels) {
        if (!Object.prototype.hasOwnProperty.call(oldPixels, k)) continue;
        var kv = k.split(',');
        pixels[(parseInt(kv[0], 10) + dx) + ',' + (parseInt(kv[1], 10) + dy)] = oldPixels[k];
        count++;
      }
      if (rectPixels) {
        for (var rk in rectPixels) {
          if (!Object.prototype.hasOwnProperty.call(rectPixels, rk)) continue;
          var rv = rk.split(',');
          pixels[(parseInt(rv[0], 10) + rect.x - x0) + ',' + (parseInt(rv[1], 10) + rect.y - y0)] = rectPixels[rk];
          count++;
        }
      }

      if (target.lots && target.lots.length) {
        for (var li = 0; li < target.lots.length; li++) {
          target.lots[li].x += dx;
          target.lots[li].y += dy;
        }
      }

      target.x = x0;
      target.y = y0;
      target.w = x1 - x0;
      target.h = y1 - y0;
      if (parts.length === 1 && parts[0].x === 0 && parts[0].y === 0 &&
          parts[0].w === target.w && parts[0].h === target.h &&
          (!parts[0].c || String(parts[0].c).toLowerCase() === String(target.color).toLowerCase())) {
        delete target.parts;
      } else {
        target.parts = parts;
      }
      if (count) {
        target.pixels = pixels;
        target.artCount = count;
      } else {
        delete target.pixels;
        delete target.artCount;
      }
      target.pixAt = (target.pixAt || 0) + 1;
      target.acquiredPrice = Math.max(0, (target.acquiredPrice || 0) + (Number(price) || 0));
      target.acquiredAt = target.acquiredAt || Date.now();
      if (target.listing) {
        target.listing.total = Math.max(1, Math.round(plotArea(target) * target.listing.pricePerPx));
      }
      return target;
    },

    /* Переносит целый участок (все его области и рисунок) в мою территорию. */
    mergePlot: function (target, source, price) {
      var srcPixels = source.pixels || {};
      var parts = localParts(source);
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i];
        var rect = { x: source.x + part.x, y: source.y + part.y, w: part.w, h: part.h };
        if (part.c) rect.c = part.c;
        else if (source.color) rect.c = source.color;
        var px = null;
        for (var k in srcPixels) {
          if (!Object.prototype.hasOwnProperty.call(srcPixels, k)) continue;
          var kv = k.split(',');
          var lx = parseInt(kv[0], 10), ly = parseInt(kv[1], 10);
          if (lx >= part.x && lx < part.x + part.w && ly >= part.y && ly < part.y + part.h) {
            if (!px) px = {};
            px[(lx - part.x) + ',' + (ly - part.y)] = srcPixels[k];
          }
        }
        this.mergeRegion(target, rect, px, i === 0 ? price : 0);
      }
      return target;
    },

    buyResale: function (id) {
      var plot = this.byId(id);
      if (!plot || !plot.listing || this.isMine(plot)) return null;
      var total = plot.listing.total;
      var buyer = { id: this.state.me.id, name: this.state.me.name };
      var target = this.territoryFor(plot);
      var sale = {
        id: 's' + this.state.seq.sale++,
        plotId: target ? target.id : plot.id,
        x: plot.x, y: plot.y, w: plot.w, h: plot.h,
        color: plot.color, title: plot.title,
        price: total,
        commission: Math.round(total * COMMISSION),
        seller: { id: plot.owner.id, name: plot.owner.name },
        buyer: buyer,
        at: Date.now()
      };
      this.state.sales.unshift(sale);

      if (target) {
        // пиксели вливаются в мою территорию: участок-продавец исчезает
        delete plot.lots;
        this.mergePlot(target, plot, total);
        var idx = this.state.plots.indexOf(plot);
        if (idx !== -1) this.state.plots.splice(idx, 1);
      } else {
        plot.owner = buyer;
        plot.acquiredPrice = total;
        plot.acquiredAt = Date.now();
        plot.listing = null;
        delete plot.lots;
      }
      this.save();
      return sale;
    },

    listPlot: function (id, perPx) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return null;
      var p = Math.max(0.1, Math.min(10000, Number(perPx) || 0));
      p = Math.round(p * 10) / 10;
      plot.listing = {
        pricePerPx: p,
        total: Math.max(1, Math.round(plotArea(plot) * p)),
        at: Date.now()
      };
      // лот на весь участок заменяет отдельные лоты на его части
      delete plot.lots;
      this.save();
      return plot.listing;
    },

    /**
     * Выставляет часть участка на продажу, НЕ разделяя владение.
     * Участок остаётся одним целым, лот — просто область внутри него.
     */
    listPart: function (id, local, pricePerPx) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return null;
      var lx = Math.round(Number(local && local.x));
      var ly = Math.round(Number(local && local.y));
      var lw = Math.round(Number(local && local.w));
      var lh = Math.round(Number(local && local.h));
      if (!isFinite(lx) || !isFinite(ly) || !isFinite(lw) || !isFinite(lh)) return null;
      if (lw < 1 || lh < 1 || lx < 0 || ly < 0 || lx + lw > plot.w || ly + lh > plot.h) return null;

      var selRect = { x: lx, y: ly, w: lw, h: lh };
      if (!coversLocal(plot, selRect)) return null;
      if (rectHasLot(plot, selRect)) return null;

      var price = Math.max(0.1, Math.min(10000, Number(pricePerPx) || 0));
      price = Math.round(price * 10) / 10;

      // выделение совпало со всей территорией — обычный лот на весь участок
      var parts = localParts(plot);
      if (parts.length === 1 && lw * lh === plotArea(plot) &&
          lx === parts[0].x && ly === parts[0].y &&
          lw === parts[0].w && lh === parts[0].h) {
        var whole = this.listPlot(id, price);
        return whole ? { plot: plot, lot: null, whole: true } : null;
      }

      var lot = {
        id: 'L' + this.state.seq.lot++,
        x: lx, y: ly, w: lw, h: lh,
        pricePerPx: price,
        total: Math.max(1, Math.round(lw * lh * price)),
        at: Date.now()
      };
      if (!plot.lots) plot.lots = [];
      plot.lots.push(lot);
      // отдельный лот отменяет объявление на весь участок
      if (plot.listing) plot.listing = null;
      this.save();
      return { plot: plot, lot: lot, whole: false };
    },

    unlistPart: function (id, lotId) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return false;
      var lots = plotLots(plot);
      for (var i = 0; i < lots.length; i++) {
        if (lots[i].id === lotId) {
          lots.splice(i, 1);
          if (!lots.length) delete plot.lots;
          this.save();
          return true;
        }
      }
      return false;
    },

    unlistAll: function (id) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return false;
      delete plot.lots;
      this.save();
      return true;
    },

    /**
     * Покупает отдельный лот-область. Пиксели вырезаются из территории
     * продавца и вливаются в мою территорию — без нового «сектора».
     */
    buyLot: function (id, lotId) {
      var plot = this.byId(id);
      if (!plot || this.isMine(plot)) return null;
      var lots = plotLots(plot);
      var lot = null;
      for (var i = 0; i < lots.length; i++) {
        if (lots[i].id === lotId) { lot = lots[i]; break; }
      }
      if (!lot) return null;

      var selRect = { x: lot.x, y: lot.y, w: lot.w, h: lot.h };
      if (!coversLocal(plot, selRect)) return null;

      var at = Date.now();
      var worldRect = { x: plot.x + selRect.x, y: plot.y + selRect.y, w: selRect.w, h: selRect.h };
      var total = lot.total;
      var seller = { id: plot.owner.id, name: plot.owner.name };
      var buyer = { id: this.state.me.id, name: this.state.me.name };
      var title = (plot.title + ' · лот').slice(0, 40);

      var carved = carvePlot(plot, selRect, at);
      if (!carved) {
        // лот покрывает всю территорию: переносим все пиксели продавца
        var targetAll = this.territoryFor(worldRect);
        var saleAll = {
          id: 's' + this.state.seq.sale++,
          plotId: targetAll ? targetAll.id : plot.id,
          x: plot.x, y: plot.y, w: plot.w, h: plot.h,
          color: plot.color, title: title,
          price: total,
          commission: Math.round(total * COMMISSION),
          seller: seller,
          buyer: buyer,
          at: at
        };
        this.state.sales.unshift(saleAll);
        if (targetAll) {
          delete plot.lots;
          this.mergePlot(targetAll, plot, total);
          var rem = this.state.plots.indexOf(plot);
          if (rem !== -1) this.state.plots.splice(rem, 1);
        } else {
          plot.owner = buyer;
          plot.acquiredPrice = total;
          plot.acquiredAt = at;
          plot.listing = null;
          delete plot.lots;
        }
        this.save();
        return { sale: saleAll, target: targetAll || plot, rect: worldRect, carved: targetAll || plot, rest: null };
      }

      // убираем купленный лот, остальные остаются на месте
      var left = [];
      for (var j = 0; j < lots.length; j++) {
        if (lots[j].id !== lotId) left.push(lots[j]);
      }
      if (left.length) plot.lots = left;
      else delete plot.lots;

      var target = this.territoryFor(worldRect);
      var madePlot = null;
      worldRect.c = carved.carvedColor || plot.color;
      if (target) {
        this.mergeRegion(target, worldRect, carved.carvedPixels, total);
      } else {
        // у покупателя ещё нет территории — создаём первую
        madePlot = {
          id: 'p' + this.state.seq.plot++,
          x: worldRect.x,
          y: worldRect.y,
          w: worldRect.w,
          h: worldRect.h,
          color: carved.carvedColor || plot.color,
          title: title,
          link: plot.link || '',
          owner: buyer,
          acquiredPrice: total,
          acquiredAt: at,
          listing: null,
          pixAt: at
        };
        if (carved.carvedCount) {
          madePlot.pixels = carved.carvedPixels;
          madePlot.artCount = carved.carvedCount;
        }
        this.state.plots.push(madePlot);
      }

      var sale = {
        id: 's' + this.state.seq.sale++,
        plotId: target ? target.id : madePlot.id,
        x: worldRect.x, y: worldRect.y, w: worldRect.w, h: worldRect.h,
        color: plot.color, title: title,
        price: total,
        commission: Math.round(total * COMMISSION),
        seller: seller,
        buyer: buyer,
        at: at
      };
      this.state.sales.unshift(sale);
      plot.acquiredAt = plot.acquiredAt || at;
      plot.pixAt = at;
      this.save();
      return {
        sale: sale,
        target: target || madePlot,
        rect: worldRect,
        carved: target || madePlot,
        rest: plot
      };
    },

    // обратная совместимость со старым названием
    splitPlot: function (id, local, pricePerPx) {
      return this.listPart(id, local, pricePerPx);
    },

    unlistPlot: function (id) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return false;
      plot.listing = null;
      this.save();
      return true;
    },

    updatePlot: function (id, patch) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return null;
      if (typeof patch.title === 'string') plot.title = patch.title.trim().slice(0, 40) || plot.title;
      if (typeof patch.link === 'string') plot.link = patch.link.trim().slice(0, 200);
      if (typeof patch.color === 'string' && PALETTE.indexOf(patch.color) !== -1) plot.color = patch.color;
      this.save();
      return plot;
    },

    /**
     * Сохраняет попиксельный рисунок участка.
     * pixels — объект { "localX,localY": "#rrggbb" }.
     * Пиксели, совпадающие с базовым цветом, не хранятся (экономим место).
     */
    setPlotPixels: function (id, pixels) {
      var plot = this.byId(id);
      if (!plot || !this.isMine(plot)) return null;
      var clean = {};
      var count = 0;
      var src = pixels && typeof pixels === 'object' ? pixels : {};
      for (var key in src) {
        if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
        var parts = key.split(',');
        if (parts.length !== 2) continue;
        var lx = parseInt(parts[0], 10);
        var ly = parseInt(parts[1], 10);
        var c = String(src[key] || '');
        if (!/^#[0-9a-f]{6}$/i.test(c)) continue;
        if (lx < 0 || ly < 0 || lx >= plot.w || ly >= plot.h) continue;
        if (!containsLocal(plot, lx, ly)) continue;
        // базовый цвет области: у слитых территорий он может отличаться
        var base = String(plot.color || '').toLowerCase();
        var local = localParts(plot);
        for (var pi = 0; pi < local.length; pi++) {
          var pr = local[pi];
          if (lx >= pr.x && ly >= pr.y && lx < pr.x + pr.w && ly < pr.y + pr.h) {
            base = String(pr.c || plot.color || '').toLowerCase();
            break;
          }
        }
        if (c.toLowerCase() === base) continue;
        clean[lx + ',' + ly] = c.toLowerCase();
        count++;
        if (count >= plotArea(plot)) break;
      }
      if (count) {
        plot.pixels = clean;
        plot.artCount = count;
      } else {
        delete plot.pixels;
        delete plot.artCount;
      }
      plot.pixAt = Date.now();
      this.save();
      return plot;
    },

    clearPlotPixels: function (id) {
      return this.setPlotPixels(id, {});
    },

    /* Все активные лоты: и целые участки, и отдельные области внутри них. */
    lots: function () {
      var out = [];
      var plots = this.state.plots;
      for (var i = 0; i < plots.length; i++) {
        var p = plots[i];
        if (p.listing) {
          var wholeArea = plotArea(p);
          out.push({
            plot: p, lot: null, area: wholeArea,
            total: p.listing.total, perPx: p.listing.total / wholeArea,
            at: p.listing.at
          });
        }
        var parts = plotLots(p);
        for (var j = 0; j < parts.length; j++) {
          var lot = parts[j];
          out.push({
            plot: p, lot: lot, area: lot.w * lot.h,
            total: lot.total, perPx: lot.pricePerPx,
            at: lot.at
          });
        }
      }
      return out;
    },

    stats: function () {
      var s = this.state;
      var entries = this.lots();
      var listings = entries;
      var vals = entries.map(function (e) { return e.perPx; });
      var sold = 0;
      for (var i = 0; i < s.plots.length; i++) sold += plotArea(s.plots[i]);
      vals.sort(function (a, b) { return a - b; });
      var n = vals.length;
      var sum = 0;
      for (var j = 0; j < n; j++) sum += vals[j];
      var median = 0;
      if (n) median = n % 2 ? vals[(n - 1) / 2] : (vals[n / 2 - 1] + vals[n / 2]) / 2;
      var volume = 0;
      for (var k = 0; k < s.sales.length; k++) volume += s.sales[k].price;
      return {
        sold: sold,
        free: WORLD * WORLD - sold,
        count: n,
        avg: n ? sum / n : 0,
        median: median,
        min: n ? vals[0] : 0,
        max: n ? vals[n - 1] : 0,
        volume: volume,
        listings: listings
      };
    }
  };

  Store._seed = seed;
  // В браузере сразу поднимаем демо-мир из localStorage, в Node состояние
  // приходит от сервера (server.js вызывает _seed и подставляет world).
  Store.state = typeof window !== 'undefined' ? (load() || seed()) : null;

  return Store;
});
