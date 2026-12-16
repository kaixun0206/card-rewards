/* 資料驗證與清洗：瀏覽器與 Node 共用（Node 端供自測使用）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.Sanitize = factory(root.Engine);
})(typeof self !== 'undefined' ? self : this, function (Engine) {
  'use strict';
  var DEFAULT_COLOR = '#6c5ce7';
  // 資料格式版本：格式改變時換新資料夾，舊版 App 仍讀 data/ 下的舊格式，不會被新欄位算錯
  var SCHEMA = 2;
  var BAD_KEYS = ['__proto__', 'constructor', 'prototype'];

  /* ---------- 資料驗證與清洗 ---------- */
  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function str(v, max) { return typeof v === 'string' ? v.slice(0, max || 200) : ''; }
  function fin(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function okKey(k) { return typeof k === 'string' && k.length > 0 && k.length <= 100 && BAD_KEYS.indexOf(k) < 0; }
  function safeColor(c) { return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : DEFAULT_COLOR; }
  function safeUrl(u) {
    if (typeof u !== 'string' || u.indexOf('https://') !== 0) return '';
    try { return new URL(u).protocol === 'https:' ? u : ''; } catch (e) { return ''; }
  }
  function cleanDict(o, fn) {
    var out = {};
    if (!isObj(o)) return out;
    Object.keys(o).forEach(function (k) { if (okKey(k)) { var v = fn(o[k], k); if (v !== undefined) out[k] = v; } });
    return out;
  }
  function cleanValue(v) {
    if (isObj(v) && isObj(v.values)) return { key: str(v.key, 50), values: cleanDict(v.values, function (x) { return typeof x === 'string' ? x : fin(x, undefined); }) };
    return v;
  }
  function cleanRate(v) {
    if (isObj(v) && isObj(v.values)) return { key: str(v.key, 50), values: cleanDict(v.values, function (x) { return fin(x, undefined); }) };
    return fin(v, 0);
  }

  // 權益資料（內建或遠端）：限制型別，數值一律轉為有限數字，色碼與網址做白名單檢查
  function sanitizeBenefits(b) {
    if (!isObj(b) || !Array.isArray(b.cards) || b.schema !== SCHEMA) throw new Error('權益資料格式不正確');
    var out = {
      schema: SCHEMA, version: str(b.version, 40), updatedAt: str(b.updatedAt, 20), confirmedMonth: str(b.confirmedMonth, 7),
      disclaimer: str(b.disclaimer, 1000), assumptions: str(b.assumptions, 1000),
      lists: cleanDict(b.lists, function (arr) { return Array.isArray(arr) ? arr.filter(function (x) { return typeof x === 'string'; }) : undefined; }),
      cards: []
    };
    b.cards.forEach(function (c) {
      if (!isObj(c) || !okKey(c.id)) return;
      out.cards.push({
        id: c.id, name: str(c.name, 60) || c.id, bank: str(c.bank, 40), color: safeColor(c.color),
        foreignFee: Math.max(0, fin(c.foreignFee, 1.5)), defaultInWallet: c.defaultInWallet !== false,
        exclude: isObj(c.exclude) ? c.exclude : null,
        settings: Array.isArray(c.settings) ? c.settings.filter(function (s) { return isObj(s) && okKey(s.key); }).map(function (s) {
          return Object.assign({}, s, { max: fin(s.max, 0), label: str(s.label, 100) });
        }) : [],
        sources: (Array.isArray(c.sources) ? c.sources : []).map(safeUrl).filter(Boolean),
        rules: (Array.isArray(c.rules) ? c.rules : []).filter(isObj).map(function (r) {
          // bypassExclude 只給自訂卡片用；內建與遠端資料要突破排除，必須在 match.merchants 明確點名店家
          return Object.assign({}, r, {
            bypassExclude: false, rate: cleanRate(r.rate), raw: cleanValue(r.raw), cap: cleanValue(r.cap),
            maxRate: r.maxRate == null ? null : fin(r.maxRate, null)
          });
        })
      });
    });
    return out;
  }

  function sanitizeMerchants(m) {
    if (!isObj(m) || !Array.isArray(m.merchants) || !isObj(m.categories) || m.schema !== SCHEMA) throw new Error('店家資料格式不正確');
    var cats = cleanDict(m.categories, function (v) { return typeof v === 'string' ? v.slice(0, 40) : undefined; });
    return {
      schema: SCHEMA, version: str(m.version, 40), categories: cats,
      onlineCategories: (m.onlineCategories || []).filter(function (x) { return typeof x === 'string'; }),
      merchants: m.merchants.filter(function (x) { return isObj(x) && okKey(x.id) && typeof x.n === 'string'; }).map(function (x) {
        return Object.assign({}, x, { a: (Array.isArray(x.a) ? x.a : []).filter(function (s) { return typeof s === 'string'; }), c: has(cats, x.c) ? x.c : 'general' });
      })
    };
  }

  function has(o, k) { return o != null && Object.prototype.hasOwnProperty.call(o, k); }

  function sanitizeWallet(w) {
    if (!isObj(w) || !Array.isArray(w.ids)) return null;
    return {
      ids: w.ids.filter(okKey).filter(function (x, i, a) { return a.indexOf(x) === i; }),
      off: cleanDict(w.off, function (v) { return v === true ? true : undefined; })
    };
  }
  function sanitizeSettings(s) {
    return cleanDict(s, function (v) {
      return isObj(v) ? cleanDict(v, function (x) {
        if (typeof x === 'string') return x.slice(0, 50);
        if (Array.isArray(x)) return x.filter(function (y) { return typeof y === 'string'; }).slice(0, 20);
        return undefined;
      }) : undefined;
    });
  }
  // 自訂卡片一律用表單資料重建，不直接信任匯入的規則
  function sanitizeCustom(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(isObj).map(function (c) {
      var f = isObj(c.form) ? c.form : {
        name: c.name, bank: c.bank, color: c.color, foreignFee: c.foreignFee,
        baseRate: ((c.rules || []).filter(function (r) { return r && r.base; })[0] || {}).rate,
        rules: (c.rules || []).filter(function (r) { return r && !r.base && r.match && r.match.categories; }).map(function (r) {
          return { category: r.match.categories[0], rate: r.rate, note: r.condition || '' };
        })
      };
      var id = /^custom_[0-9a-z_]{1,40}$/.test(c.id || '') ? c.id : 'custom_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      return Engine.buildCustomCard({
        id: id, name: str(f.name, 60) || '自訂卡片', bank: str(f.bank, 40), color: safeColor(f.color),
        baseRate: fin(f.baseRate, 0), foreignFee: fin(f.foreignFee, 0),
        payments: Array.isArray(f.payments) ? f.payments : null, excludeNonGeneral: f.excludeNonGeneral !== false,
        rules: (Array.isArray(f.rules) ? f.rules : []).filter(isObj).map(function (r) {
          return { category: str(r.category, 40), rate: fin(r.rate, ''), note: str(r.note, 100) };
        })
      });
    });
  }
  function sanitizeMerchantMap(m) {
    return cleanDict(m, function (v) {
      return isObj(v) && typeof v.name === 'string' && typeof v.cat === 'string' ? { name: v.name.slice(0, 60), cat: v.cat.slice(0, 40) } : undefined;
    });
  }

  return {
    SCHEMA: SCHEMA, DEFAULT_COLOR: DEFAULT_COLOR, isObj: isObj, has: has, okKey: okKey, safeColor: safeColor, safeUrl: safeUrl, cleanDict: cleanDict,
    benefits: sanitizeBenefits, merchants: sanitizeMerchants, wallet: sanitizeWallet, settings: sanitizeSettings,
    custom: sanitizeCustom, merchantMap: sanitizeMerchantMap
  };
});
