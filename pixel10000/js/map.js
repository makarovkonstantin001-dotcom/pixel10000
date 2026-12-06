/* PIXEL 10000 — canvas-карта 10000×10000: зум, пан, выделение */
(function () {
  'use strict';

  var WORLD = 10000;
  var MAX_SCALE = 48;
  var STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function textOn(hex) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (r * 0.299 + g * 0.587 + b * 0.114) > 145
      ? 'rgba(5,8,14,.82)' : 'rgba(255,255,255,.92)';
  }

  function priceLabel(v) {
    var n = Math.round(v * 10) / 10;
    return String(n).replace('.', ',') + ' ₽/px';
  }

  class PixelMap {
    constructor(canvas, minimap, opts) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.minimap = minimap;
      this.mctx = minimap.getContext('2d');
      this.opts = opts || {};
      this.store = this.opts.store;
      this.cam = { x: 4900, y: 4900, scale: 0.35 };
      this.mode = 'select';
      this.selection = null;
      this.hover = null;
      this.view = { w: 1, h: 1, dpr: 1 };
      this.panning = null;
      this.selecting = null;
      this.spaceDown = false;
      this.mmDown = false;
      this.raf = 0;
      this.artCache = Object.create(null);
      this.resize();
      this.bind();
      this.invalidate();
    }

    /* ---------- view ---------- */
    resize() {
      var parent = this.canvas.parentElement;
      var rect = parent ? parent.getBoundingClientRect() : { width: 800, height: 600 };
      var w = Math.max(1, Math.round(rect.width));
      var h = Math.max(1, Math.round(rect.height));
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      this.view = { w: w, h: h, dpr: dpr };
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.cam.scale = clamp(this.cam.scale, this.minScale(), MAX_SCALE);
      this.invalidate();
    }

    minScale() {
      return Math.min(this.view.w, this.view.h) / WORLD * 0.94;
    }

    screenToWorldX(sx) { return (sx - this.view.w / 2) / this.cam.scale + this.cam.x; }
    screenToWorldY(sy) { return (sy - this.view.h / 2) / this.cam.scale + this.cam.y; }
    worldToScreenX(wx) { return (wx - this.cam.x) * this.cam.scale + this.view.w / 2; }
    worldToScreenY(wy) { return (wy - this.cam.y) * this.cam.scale + this.view.h / 2; }

    clampCam() {
      this.cam.x = clamp(this.cam.x, 0, WORLD);
      this.cam.y = clamp(this.cam.y, 0, WORLD);
    }

    invalidate() {
      if (this.raf) return;
      var self = this;
      this.raf = requestAnimationFrame(function () {
        self.raf = 0;
        self.draw();
      });
    }

    emitCamera() {
      if (this.opts.onCamera) this.opts.onCamera(this.cam, this.minScale());
    }

    emitSelection() {
      var err = null;
      var s = this.selection;
      if (s) {
        if (s.x < 0 || s.y < 0 || s.x + s.w > WORLD || s.y + s.h > WORLD) {
          err = 'Участок выходит за границы холста';
        } else if (!this.store.rectFree(s)) {
          err = 'Это место уже занято';
        }
      }
      if (this.opts.onSelection) this.opts.onSelection(s, err);
      this.invalidate();
    }

    /* ---------- draw ---------- */
    draw() {
      var ctx = this.ctx, v = this.view, s = this.cam.scale;
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
      ctx.clearRect(0, 0, v.w, v.h);
      ctx.fillStyle = '#eef1f6';
      ctx.fillRect(0, 0, v.w, v.h);

      var ox = this.worldToScreenX(0);
      var oy = this.worldToScreenY(0);
      var size = WORLD * s;

      if (ox < v.w && oy < v.h && ox + size > 0 && oy + size > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ox, oy, size, size);
      }

      this.drawGrid(ox, oy, size, s);
      this.drawPlots(s);

      if (this.selection) this.drawSelection(s);
      this.drawFrame(ox, oy, size);
      this.drawMinimap();
    }

    drawGrid(ox, oy, size, s) {
      var ctx = this.ctx, v = this.view;
      var step = STEPS[STEPS.length - 1];
      for (var i = 0; i < STEPS.length; i++) {
        if (STEPS[i] * s >= 9) { step = STEPS[i]; break; }
      }
      var left = this.screenToWorldX(0);
      var right = this.screenToWorldX(v.w);
      var top = this.screenToWorldY(0);
      var bottom = this.screenToWorldY(v.h);

      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, size, size);
      ctx.clip();

      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(15,23,42,.055)';
      ctx.beginPath();
      for (var x = Math.max(0, Math.floor(left / step) * step); x <= Math.min(WORLD, right); x += step) {
        var px = this.worldToScreenX(x);
        ctx.moveTo(px, Math.max(oy, 0));
        ctx.lineTo(px, Math.min(oy + size, v.h));
      }
      for (var y = Math.max(0, Math.floor(top / step) * step); y <= Math.min(WORLD, bottom); y += step) {
        var py = this.worldToScreenY(y);
        ctx.moveTo(Math.max(ox, 0), py);
        ctx.lineTo(Math.min(ox + size, v.w), py);
      }
      ctx.stroke();

      var major = step * 5;
      if (major * s >= 28) {
        ctx.strokeStyle = 'rgba(15,23,42,.1)';
        ctx.beginPath();
        for (var mx = Math.max(0, Math.floor(left / major) * major); mx <= Math.min(WORLD, right); mx += major) {
          var mpx = this.worldToScreenX(mx);
          ctx.moveTo(mpx, Math.max(oy, 0));
          ctx.lineTo(mpx, Math.min(oy + size, v.h));
        }
        for (var my = Math.max(0, Math.floor(top / major) * major); my <= Math.min(WORLD, bottom); my += major) {
          var mpy = this.worldToScreenY(my);
          ctx.moveTo(Math.max(ox, 0), mpy);
          ctx.lineTo(Math.min(ox + size, v.w), mpy);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    hasArt(p) {
      return !!(p.pixels && p.artCount);
    }

    /* Рисунок рисуется по каждой области отдельно: территория может
       состоять из далёких друг от друга купленных пикселей. */
    artForPart(p, part) {
      var sig = (p.pixAt || 0) + '|' + (p.artCount || 0);
      var cache = this.artCache[p.id];
      if (!cache || cache.sig !== sig) {
        cache = { sig: sig, map: {} };
        this.artCache[p.id] = cache;
      }
      var key = part.x + ',' + part.y + ',' + part.w + ',' + part.h;
      if (cache.map[key]) return cache.map[key];

      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, part.w);
      canvas.height = Math.max(1, part.h);
      var g = canvas.getContext('2d');
      var px = p.pixels || {};
      for (var k in px) {
        if (!Object.prototype.hasOwnProperty.call(px, k)) continue;
        var kv = k.split(',');
        var lx = parseInt(kv[0], 10);
        var ly = parseInt(kv[1], 10);
        if (lx < part.x || ly < part.y || lx >= part.x + part.w || ly >= part.y + part.h) continue;
        g.fillStyle = px[k];
        g.fillRect(lx - part.x, ly - part.y, 1, 1);
      }
      cache.map[key] = canvas;
      return canvas;
    }

    largestRect(rects) {
      var best = rects[0];
      for (var i = 1; i < rects.length; i++) {
        if (rects[i].w * rects[i].h > best.w * best.h) best = rects[i];
      }
      return best;
    }

    /* Контур объединения прямоугольников: общие внутренние рёбра гасятся,
       поэтому территория одного владельца выглядит единым блоком. */
    strokeUnion(rects) {
      var ctx = this.ctx;
      var xs = [], ys = [];
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        xs.push(r.x, r.x + r.w);
        ys.push(r.y, r.y + r.h);
      }
      function uniq(arr) {
        arr.sort(function (a, b) { return a - b; });
        var out = [];
        for (var i = 0; i < arr.length; i++) {
          if (!out.length || Math.abs(arr[i] - out[out.length - 1]) > 1e-6) out.push(arr[i]);
        }
        return out;
      }
      xs = uniq(xs);
      ys = uniq(ys);

      function splits(a, b, grid) {
        var pts = [a];
        for (var i = 0; i < grid.length; i++) {
          if (grid[i] > a + 1e-6 && grid[i] < b - 1e-6) pts.push(grid[i]);
        }
        pts.push(b);
        var out = [];
        for (var j = 0; j < pts.length - 1; j++) out.push([pts[j], pts[j + 1]]);
        return out;
      }

      var edges = Object.create(null);
      function key(x1, y1, x2, y2) { return x1 + ',' + y1 + '>' + x2 + ',' + y2; }
      function add(x1, y1, x2, y2) {
        var rev = key(x2, y2, x1, y1);
        if (edges[rev]) { delete edges[rev]; return; }
        edges[key(x1, y1, x2, y2)] = [x1, y1, x2, y2];
      }

      for (var pi = 0; pi < rects.length; pi++) {
        var rect = rects[pi];
        var hx = splits(rect.x, rect.x + rect.w, xs);
        var hy = splits(rect.y, rect.y + rect.h, ys);
        var ti;
        for (ti = 0; ti < hx.length; ti++) {
          add(hx[ti][0], rect.y, hx[ti][1], rect.y);
          add(hx[ti][1], rect.y + rect.h, hx[ti][0], rect.y + rect.h);
        }
        for (ti = 0; ti < hy.length; ti++) {
          add(rect.x, hy[ti][1], rect.x, hy[ti][0]);
          add(rect.x + rect.w, hy[ti][0], rect.x + rect.w, hy[ti][1]);
        }
      }

      ctx.beginPath();
      for (var k in edges) {
        var e = edges[k];
        ctx.moveTo(e[0], e[1]);
        ctx.lineTo(e[2], e[3]);
      }
      ctx.stroke();
    }

    drawPlots(s) {
      var ctx = this.ctx, v = this.view;
      var plots = this.store.state.plots;
      var hoverId = this.hover ? this.hover.id : null;

      for (var i = 0; i < plots.length; i++) {
        var p = plots[i];
        var parts = this.store.rects(p);
        if (!parts.length) continue;
        var bboxX = this.worldToScreenX(p.x);
        var bboxY = this.worldToScreenY(p.y);
        var bboxW = p.w * s, bboxH = p.h * s;
        if (bboxX + bboxW < -2 || bboxY + bboxH < -2 || bboxX > v.w + 2 || bboxY > v.h + 2) continue;

        ctx.globalAlpha = 0.94;
        for (var fi = 0; fi < parts.length; fi++) {
          var r = parts[fi];
          var rx = this.worldToScreenX(r.x);
          var ry = this.worldToScreenY(r.y);
          var rw = r.w * s, rh = r.h * s;
          ctx.fillStyle = r.c || p.color;
          // небольшой нахлёст убирает швы между прямоугольниками территории
          ctx.fillRect(rx, ry, rw + 0.4, rh + 0.4);
          if (this.hasArt(p)) {
            var art = this.artForPart(p, r);
            ctx.imageSmoothingEnabled = s < 2.5;
            ctx.drawImage(art, rx, ry, rw + 0.4, rh + 0.4);
            ctx.imageSmoothingEnabled = true;
          }
        }
        ctx.globalAlpha = 1;
      }

      // подписи участков
      if (s >= 1.5) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (var j = 0; j < plots.length; j++) {
          var q = plots[j];
          var qParts = this.store.rects(q);
          if (!qParts.length) continue;
          var qBest = this.largestRect(qParts);
          var qx = this.worldToScreenX(qBest.x), qy = this.worldToScreenY(qBest.y);
          var qw = qBest.w * s, qh = qBest.h * s;
          if (qx + qw < 0 || qy + qh < 0 || qx > v.w || qy > v.h) continue;
          if (qw < 62 || qh < 20) continue;
          if (this.hasArt(q)) continue;
          var label = q.title;
          ctx.font = '700 11px "Manrope","Segoe UI",system-ui,sans-serif';
          var maxW = qw - 10;
          var fs = 11;
          while (fs > 8 && ctx.measureText(label).width > maxW) {
            fs--;
            ctx.font = '700 ' + fs + 'px "Manrope","Segoe UI",system-ui,sans-serif';
          }
          if (ctx.measureText(label).width > maxW) {
            while (label.length > 2 && ctx.measureText(label + '…').width > maxW) {
              label = label.slice(0, -1);
            }
            label += '…';
          }
          if (ctx.measureText(label).width > maxW) continue;
          ctx.save();
          ctx.beginPath();
          ctx.rect(qx + 3, qy + 3, qw - 6, qh - 6);
          ctx.clip();
          ctx.fillStyle = textOn(qBest.c || q.color);
          ctx.fillText(label, qx + qw / 2, qy + qh / 2);
          ctx.restore();
        }
      }

      // маркеры и ценники лотов (в т.ч. отдельных областей внутри участка)
      var lots = this.store.lots();
      for (var k = 0; k < lots.length; k++) {
        var entry = lots[k];
        var lPart;
        if (entry.lot) {
          lPart = {
            x: entry.plot.x + entry.lot.x,
            y: entry.plot.y + entry.lot.y,
            w: entry.lot.w,
            h: entry.lot.h
          };
          // мягкая подсветка области лота, без внутренних границ участка
          ctx.fillStyle = 'rgba(195,245,60,.20)';
          ctx.fillRect(this.worldToScreenX(lPart.x), this.worldToScreenY(lPart.y), lPart.w * s, lPart.h * s);
        } else {
          var lParts = this.store.rects(entry.plot);
          if (!lParts.length) continue;
          lPart = this.largestRect(lParts);
        }
        var lx = this.worldToScreenX(lPart.x), ly = this.worldToScreenY(lPart.y);
        var lw = lPart.w * s, lh = lPart.h * s;
        if (lx + lw < 0 || ly + lh < 0 || lx > v.w || ly > v.h) continue;

        var area = entry.area;
        var tinyLot = area <= 4;
        if ((lw >= 58 || (tinyLot && lw >= 20)) && (lh >= 26 || (tinyLot && lh >= 14)) && s >= 0.3) {
          var label = priceLabel(entry.perPx);
          ctx.font = '700 10px "Manrope","Segoe UI",system-ui,sans-serif';
          var tw = ctx.measureText(label).width + 12;
          var tx = clamp(lx + 3, 2, v.w - tw - 2);
          var ty = clamp(ly + 3, 2, v.h - 20);
          rr(ctx, tx, ty, tw, 17, 8);
          ctx.fillStyle = 'rgba(11,13,9,.94)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(195,245,60,.6)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#d7ff72';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, tx + 6, ty + 9);
        } else if (s >= 0.09) {
          var cx = lx + lw / 2, cy = ly + lh / 2;
          ctx.beginPath();
          ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = '#0b0d09';
          ctx.fill();
          ctx.strokeStyle = 'rgba(195,245,60,.9)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // подсветка под курсором
      if (hoverId) {
        for (var m = 0; m < plots.length; m++) {
          if (plots[m].id !== hoverId) continue;
          var hp = plots[m];
          var hpParts = this.store.rects(hp);
          if (!hpParts.length) break;
          var hpScreen = hpParts.map(function (r) {
            return {
              x: this.worldToScreenX(r.x),
              y: this.worldToScreenY(r.y),
              w: r.w * s,
              h: r.h * s
            };
          }, this);
          ctx.save();
          ctx.strokeStyle = 'rgba(15,23,42,.85)';
          ctx.lineWidth = 2;
          ctx.shadowColor = hp.color;
          ctx.shadowBlur = 18;
          this.strokeUnion(hpScreen);
          ctx.restore();
          break;
        }
      }
    }

    drawSelection(s) {
      var ctx = this.ctx;
      var sel = this.selection;
      var valid = this.store.rectFree(sel);
      var x = this.worldToScreenX(sel.x);
      var y = this.worldToScreenY(sel.y);
      var w = Math.max(3, sel.w * s);
      var h = Math.max(3, sel.h * s);
      var col = valid ? '#0b0d09' : '#d94a3d';

      ctx.fillStyle = valid ? 'rgba(195,245,60,.32)' : 'rgba(217,74,61,.16)';
      ctx.fillRect(x, y, w, h);

      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 10;
      ctx.strokeRect(x + .5, y + .5, w - 1, h - 1);
      ctx.restore();

      var cs = 6;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      var pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]];
      for (var i = 0; i < pts.length; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i][0] - cs, pts[i][1]);
        ctx.lineTo(pts[i][0] + cs, pts[i][1]);
        ctx.moveTo(pts[i][0], pts[i][1] - cs);
        ctx.lineTo(pts[i][0], pts[i][1] + cs);
        ctx.stroke();
      }
    }

    drawFrame(ox, oy, size) {
      var ctx = this.ctx;
      ctx.save();
      ctx.strokeStyle = 'rgba(15,23,42,.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + .5, oy + .5, size - 1, size - 1);
      ctx.strokeStyle = 'rgba(163,230,53,.35)';
      ctx.strokeRect(ox - 3.5, oy - 3.5, size + 7, size + 7);
      ctx.restore();
    }

    /* ---------- minimap ---------- */
    minimapGeom() {
      var c = this.minimap;
      var w = Math.max(1, c.clientWidth);
      var h = Math.max(1, c.clientHeight);
      var pad = 8;
      var size = Math.max(1, Math.min(w, h) - pad * 2);
      return { w: w, h: h, pad: pad, size: size, ox: (w - size) / 2, oy: (h - size) / 2 };
    }

    drawMinimap() {
      var g = this.minimapGeom();
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      var c = this.minimap;
      var cw = Math.round(g.w * dpr), ch = Math.round(g.h * dpr);
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      var ctx = this.mctx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, g.w, g.h);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(g.ox, g.oy, g.size, g.size);

      var k = g.size / WORLD;
      var plots = this.store.state.plots;
      for (var i = 0; i < plots.length; i++) {
        var p = plots[i];
        var parts = this.store.rects(p);
        ctx.globalAlpha = .88;
        for (var j = 0; j < parts.length; j++) {
          var r = parts[j];
          ctx.fillStyle = r.c || p.color;
          ctx.fillRect(g.ox + r.x * k, g.oy + r.y * k, Math.max(1.4, r.w * k), Math.max(1.4, r.h * k));
        }
      }
      ctx.globalAlpha = 1;

      var vw = this.view.w / this.cam.scale;
      var vh = this.view.h / this.cam.scale;
      var vx = this.cam.x - vw / 2, vy = this.cam.y - vh / 2;
      var x0 = clamp(vx, 0, WORLD), x1 = clamp(vx + vw, 0, WORLD);
      var y0 = clamp(vy, 0, WORLD), y1 = clamp(vy + vh, 0, WORLD);
      ctx.strokeStyle = 'rgba(15,23,42,.7)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(g.ox + x0 * k, g.oy + y0 * k, Math.max(2, (x1 - x0) * k), Math.max(2, (y1 - y0) * k));

      ctx.fillStyle = 'rgba(11,13,9,.95)';
      ctx.fillRect(g.ox + this.cam.x * k - 1.5, g.oy + this.cam.y * k - 1.5, 3, 3);

      ctx.strokeStyle = 'rgba(15,23,42,.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(g.ox + .5, g.oy + .5, g.size - 1, g.size - 1);
    }

    minimapJump(e) {
      var g = this.minimapGeom();
      var r = this.minimap.getBoundingClientRect();
      var nx = clamp((e.clientX - r.left - g.ox) / g.size, 0, 1);
      var ny = clamp((e.clientY - r.top - g.oy) / g.size, 0, 1);
      this.cam.x = nx * WORLD;
      this.cam.y = ny * WORLD;
      this.cam.scale = clamp(this.cam.scale, this.minScale(), MAX_SCALE);
      this.clampCam();
      this.emitCamera();
      this.invalidate();
    }

    /* ---------- events ---------- */
    bind() {
      var self = this;
      this.canvas.addEventListener('pointerdown', function (e) { self.onDown(e); });
      this.canvas.addEventListener('pointermove', function (e) { self.onMove(e); });
      this.canvas.addEventListener('pointerup', function (e) { self.onUp(e); });
      this.canvas.addEventListener('pointercancel', function (e) { self.onUp(e); });
      this.canvas.addEventListener('pointerleave', function () {
        if (self.dragging()) return;
        self.hover = null;
        if (self.opts.onHover) self.opts.onHover(null, null, null);
        self.invalidate();
      });
      this.canvas.addEventListener('wheel', function (e) { self.onWheel(e); }, { passive: false });
      this.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      this.canvas.addEventListener('dblclick', function (e) {
        var p = self.pos(e);
        self.zoomAt(p.sx, p.sy, 1.8);
      });
      window.addEventListener('keydown', function (e) { self.onKey(e, true); });
      window.addEventListener('keyup', function (e) { self.onKey(e, false); });
      window.addEventListener('resize', function () { self.resize(); });

      this.minimap.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        self.mmDown = true;
        try { self.minimap.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        self.minimapJump(e);
      });
      this.minimap.addEventListener('pointermove', function (e) {
        if (self.mmDown) self.minimapJump(e);
      });
      this.minimap.addEventListener('pointerup', function (e) {
        self.mmDown = false;
        try { self.minimap.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      this.minimap.addEventListener('pointercancel', function () { self.mmDown = false; });
    }

    pos(e) {
      var r = this.canvas.getBoundingClientRect();
      return { sx: e.clientX - r.left, sy: e.clientY - r.top };
    }

    dragging() { return !!(this.panning || this.selecting); }

    onDown(e) {
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      var p = this.pos(e);
      var wantPan = e.button === 1 || e.button === 2 || this.mode === 'pan' || this.spaceDown;
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (wantPan) {
        e.preventDefault();
        this.panning = { sx: p.sx, sy: p.sy, cx: this.cam.x, cy: this.cam.y };
        this.canvas.parentElement.classList.add('panning');
        this.hover = null;
        if (this.opts.onHover) this.opts.onHover(null, null, null);
        return;
      }
      var wx = clamp(this.screenToWorldX(p.sx), 0, WORLD);
      var wy = clamp(this.screenToWorldY(p.sy), 0, WORLD);
      this.selecting = { sx: p.sx, sy: p.sy, wx: wx, wy: wy, moved: 0 };
      this.selection = {
        x: clamp(Math.floor(wx), 0, WORLD - 1),
        y: clamp(Math.floor(wy), 0, WORLD - 1),
        w: 1, h: 1
      };
      this.invalidate();
    }

    onMove(e) {
      var p = this.pos(e);
      if (this.panning) {
        var dx = (p.sx - this.panning.sx) / this.cam.scale;
        var dy = (p.sy - this.panning.sy) / this.cam.scale;
        this.cam.x = this.panning.cx - dx;
        this.cam.y = this.panning.cy - dy;
        this.clampCam();
        this.emitCamera();
        this.invalidate();
        return;
      }
      if (this.selecting) {
        this.selecting.moved = Math.max(
          this.selecting.moved,
          Math.abs(p.sx - this.selecting.sx) + Math.abs(p.sy - this.selecting.sy)
        );
        var wx = clamp(this.screenToWorldX(p.sx), 0, WORLD);
        var wy = clamp(this.screenToWorldY(p.sy), 0, WORLD);
        var x1 = Math.floor(Math.min(this.selecting.wx, wx));
        var y1 = Math.floor(Math.min(this.selecting.wy, wy));
        var x2 = Math.ceil(Math.max(this.selecting.wx, wx));
        var y2 = Math.ceil(Math.max(this.selecting.wy, wy));
        x1 = clamp(x1, 0, WORLD - 1);
        y1 = clamp(y1, 0, WORLD - 1);
        x2 = clamp(x2, 1, WORLD);
        y2 = clamp(y2, 1, WORLD);
        this.selection = { x: x1, y: y1, w: Math.max(1, x2 - x1), h: Math.max(1, y2 - y1) };
        this.emitSelection();
        return;
      }
      this.updateHover(p);
    }

    updateHover(p) {
      var wx = this.screenToWorldX(p.sx);
      var wy = this.screenToWorldY(p.sy);
      var inside = wx >= 0 && wy >= 0 && wx < WORLD && wy < WORLD;
      var plot = inside ? this.store.plotAt(wx, wy) : null;
      var prevId = this.hover ? this.hover.id : null;
      this.hover = plot;
      if ((plot ? plot.id : null) !== prevId) this.invalidate();
      if (this.opts.onHover) {
        this.opts.onHover(inside ? {
          x: Math.floor(wx), y: Math.floor(wy), sx: p.sx, sy: p.sy
        } : null, plot, p);
      }
    }

    onUp(e) {
      try { this.canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (this.panning) {
        this.panning = null;
        this.canvas.parentElement.classList.remove('panning');
      }
      if (this.selecting) {
        var st = this.selecting;
        this.selecting = null;
        if (st.moved < 4) {
          var plot = this.store.plotAt(st.wx, st.wy);
          if (plot) {
            this.selection = null;
            this.emitSelection();
            if (this.opts.onPlotClick) this.opts.onPlotClick(plot);
            return;
          }
          this.selection = {
            x: clamp(Math.floor(st.wx), 0, WORLD - 1),
            y: clamp(Math.floor(st.wy), 0, WORLD - 1),
            w: 1, h: 1
          };
        }
        this.emitSelection();
        this.invalidate();
      }
    }

    onWheel(e) {
      e.preventDefault();
      var p = this.pos(e);
      this.zoomAt(p.sx, p.sy, Math.exp(-e.deltaY * 0.0018));
    }

    onKey(e, down) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.body.classList.contains('modal-open')) return;
      if (e.code === 'Space') {
        this.spaceDown = down;
        if (down) e.preventDefault();
        return;
      }
      if (!down) return;
      if (e.key === '+' || e.key === '=') this.zoomBy(1.35);
      else if (e.key === '-' || e.key === '_') this.zoomBy(1 / 1.35);
      else if (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') this.fitAll();
    }

    /* ---------- public ---------- */
    zoomAt(sx, sy, factor) {
      var wx = this.screenToWorldX(sx);
      var wy = this.screenToWorldY(sy);
      var ns = clamp(this.cam.scale * factor, this.minScale(), MAX_SCALE);
      if (Math.abs(ns - this.cam.scale) < 1e-6) return;
      this.cam.scale = ns;
      this.cam.x = wx - (sx - this.view.w / 2) / ns;
      this.cam.y = wy - (sy - this.view.h / 2) / ns;
      this.clampCam();
      this.emitCamera();
      this.invalidate();
    }

    zoomBy(factor) {
      this.zoomAt(this.view.w / 2, this.view.h / 2, factor);
    }
    zoomIn() { this.zoomBy(1.4); }
    zoomOut() { this.zoomBy(1 / 1.4); }

    fitAll() {
      var fit = Math.min(this.view.w, this.view.h) / WORLD * 0.94;
      this.cam.scale = Math.max(this.minScale(), fit);
      this.cam.x = WORLD / 2;
      this.cam.y = WORLD / 2;
      this.emitCamera();
      this.invalidate();
    }

    focusRect(rect) {
      var fw = Math.max(6, rect.w), fh = Math.max(6, rect.h);
      var target = Math.min(
        this.view.w / (fw * 3.2),
        this.view.h / (fh * 3.2)
      );
      target = clamp(target, 0.12, 48);
      this.cam.scale = clamp(Math.max(target, this.cam.scale * 0.75), this.minScale(), 48);
      this.cam.x = rect.x + rect.w / 2;
      this.cam.y = rect.y + rect.h / 2;
      this.clampCam();
      this.emitCamera();
      this.invalidate();
    }

    setMode(mode) {
      this.mode = mode;
    }

    setSelection(rect, notify) {
      if (rect) {
        this.selection = {
          x: Math.round(rect.x), y: Math.round(rect.y),
          w: Math.round(rect.w), h: Math.round(rect.h)
        };
      } else {
        this.selection = null;
      }
      if (notify === false) this.invalidate();
      else this.emitSelection();
    }

    clearSelection() { this.setSelection(null); }

    exportPNG() {
      var self = this;
      if (!this.canvas.toBlob) return false;
      this.canvas.toBlob(function (blob) {
        if (!blob) return;
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'pixel10000-' + new Date().toISOString().slice(0, 10) + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      }, 'image/png');
      return true;
    }
  }

  window.PixelMap = PixelMap;
})();

