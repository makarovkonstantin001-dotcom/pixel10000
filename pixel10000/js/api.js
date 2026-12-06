/* PIXEL 10000 — клиент общего сервера: аккаунты и общая карта */
(function () {
  'use strict';

  Store.save = function () {};
  Store.rev = 0;

  function request(path, body) {
    var opts = {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: {}
    };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).catch(function () {
      throw new Error('Нет связи с сервером. Проверьте, что сервер запущен.');
    }).then(function (res) {
      return res.text().then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (e) {
          data = { ok: false, error: 'Сервер вернул некорректный ответ' };
        }
        if (!res.ok || !data.ok) {
          var err = new Error(data.error || ('Ошибка сервера: ' + res.status));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  function apply(data) {
    Store.state = {
      me: data.me || null,
      plots: data.plots || [],
      sales: data.sales || [],
      seq: Store.state && Store.state.seq ? Store.state.seq : { plot: 1, sale: 1, lot: 1 }
    };
    if (typeof data.rev === 'number') Store.rev = data.rev;
    return data;
  }

  Store.request = request;
  Store.applyServerState = apply;
  Store.isAuthed = function () { return !!(Store.state && Store.state.me); };

  Store.loadState = function () {
    return request('/api/state').then(apply);
  };

  Store.refreshState = function () {
    return request('/api/state').then(function (data) {
      var prev = Store.state && Store.state.me;
      var next = data.me;
      var changed = data.rev !== Store.rev
        || (prev ? prev.id : null) !== (next ? next.id : null)
        || (prev ? prev.balance : 0) !== (next ? next.balance : 0);
      apply(data);
      return changed;
    });
  };

  Store.register = function (name, password) {
    return request('/api/register', { name: name, password: password }).then(apply);
  };

  Store.login = function (name, password) {
    return request('/api/login', { name: name, password: password }).then(apply);
  };

  Store.logout = function () {
    return request('/api/logout', {}).then(apply);
  };

  Store.topUp = function (amount) {
    return request('/api/topup', { amount: amount }).then(function (data) {
      apply(data);
      return Store.balance();
    });
  };

  Store.addPlot = function (rect, opts) {
    opts = opts || {};
    return request('/api/plots/buy', {
      x: rect.x, y: rect.y, w: rect.w, h: rect.h,
      title: opts.title || '', link: opts.link || '', color: opts.color || ''
    }).then(function (data) {
      apply(data);
      return Store.byId(data.plotId);
    });
  };

  Store.buyLot = function (id, lotId) {
    return request('/api/lots/buy', { plotId: id, lotId: lotId }).then(function (data) {
      apply(data);
      return data.result;
    });
  };

  Store.buyResale = function (id) {
    return request('/api/resale/buy', { plotId: id }).then(function (data) {
      apply(data);
      return data.result;
    });
  };

  Store.listPlot = function (id, perPx) {
    return request('/api/plots/list', { plotId: id, pricePerPx: perPx }).then(function (data) {
      apply(data);
      return data.listing;
    });
  };

  Store.listPart = function (id, local, pricePerPx) {
    return request('/api/lots/list', {
      plotId: id, x: local.x, y: local.y, w: local.w, h: local.h, pricePerPx: pricePerPx
    }).then(function (data) {
      apply(data);
      return data.result;
    });
  };

  Store.unlistPart = function (id, lotId) {
    return request('/api/lots/unlist', { plotId: id, lotId: lotId }).then(function (data) {
      apply(data);
      return true;
    });
  };

  Store.unlistAll = function (id) {
    return request('/api/lots/unlist-all', { plotId: id }).then(function (data) {
      apply(data);
      return true;
    });
  };

  Store.unlistPlot = function (id) {
    return request('/api/plots/unlist', { plotId: id }).then(function (data) {
      apply(data);
      return true;
    });
  };

  Store.updatePlot = function (id, patch) {
    patch = patch || {};
    return request('/api/plots/update', {
      plotId: id, title: patch.title, link: patch.link, color: patch.color
    }).then(function (data) {
      apply(data);
      return true;
    });
  };

  Store.setPlotPixels = function (id, pixels) {
    return request('/api/plots/art', { plotId: id, pixels: pixels || {} }).then(function (data) {
      apply(data);
      return true;
    });
  };

  Store.clearPlotPixels = function (id) {
    return Store.setPlotPixels(id, {});
  };

  /* Покупки списываются на сервере атомарно, клиентский spend больше не нужен. */
  Store.spend = function () { return false; };
  Store.reset = function () {};
})();
