/* 回饋計算引擎：瀏覽器與 Node 共用，沒有任何相依套件。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ABROAD = ['jp', 'kr', 'hkmo', 'us', 'other'];
  var DEFAULT_PAYMENTS = ['card', 'mobile'];

  // 值可能是 {key, values}：依該卡的設定選值
  function resolve(v, settings) {
    if (v && typeof v === 'object' && !Array.isArray(v) && v.values) {
      var s = settings[v.key];
      return v.values[s] !== undefined ? v.values[s] : v.values['default'];
    }
    return v;
  }

  function defaultSettings(card) {
    var out = {};
    (card.settings || []).forEach(function (s) {
      if (s.default !== undefined) out[s.key] = s.default;
      else if (s.type === 'merchants') out[s.key] = [];
    });
    return out;
  }

  function mergedSettings(card, saved) {
    return Object.assign(defaultSettings(card), saved || {});
  }

  function pickKeys(ctx) {
    var keys = [];
    if (ctx.merchant) keys.push(ctx.merchant.id);
    if (ctx.payment === 'linepay' || ctx.payment === 'epay') keys.push('pay_any');
    if (ctx.region !== 'tw' && ctx.channel === 'offline') keys.push('abroad');
    return keys;
  }

  function requiresOk(rule, settings, ctx) {
    var reqs = rule.requires || [];
    for (var i = 0; i < reqs.length; i++) {
      var r = reqs[i];
      if (r.key) {
        var cur = settings[r.key];
        if (r.in.indexOf(cur) < 0) return false;
      } else if (r.picksAny) {
        var picks = settings.picks || [];
        var keys = pickKeys(ctx);
        if (!keys.some(function (k) { return picks.indexOf(k) >= 0; })) return false;
      } else if (r.picksHas) {
        if ((settings.picks || []).indexOf(r.picksHas) < 0) return false;
      }
    }
    return true;
  }

  function matchOk(rule, ctx, lists) {
    var m = rule.match || {};
    var hasTarget = m.merchants || m.categories || m.lists;
    if (hasTarget) {
      var hit = false;
      if (m.merchants && ctx.merchant && m.merchants.indexOf(ctx.merchant.id) >= 0) hit = true;
      if (!hit && m.categories && m.categories.indexOf(ctx.category) >= 0) hit = true;
      if (!hit && m.lists && ctx.merchant) {
        for (var i = 0; i < m.lists.length; i++) {
          if ((lists[m.lists[i]] || []).indexOf(ctx.merchant.id) >= 0) { hit = true; break; }
        }
      }
      if (!hit) return false;
    }
    if (m.region && m.region.indexOf(ctx.region) < 0) return false;
    if (m.channel && m.channel.indexOf(ctx.channel) < 0) return false;
    var pays = m.payments || (rule.base ? null : DEFAULT_PAYMENTS);
    if (pays && pays.indexOf(ctx.payment) < 0) return false;
    return true;
  }

  function dateOk(rule, today) {
    if (rule.validFrom && today < rule.validFrom) return false;
    if (rule.validTo && today > rule.validTo) return false;
    return true;
  }

  /**
   * 計算單張卡在指定情境下的最佳回饋。
   * ctx = { merchant, category, region, payment, channel }
   * 回傳 { card, rule, rate, net, raw, ... }；rule 為 null 代表查無資料。
   */
  function evaluateCard(card, ctx, savedSettings, lists, today) {
    var settings = mergedSettings(card, savedSettings);
    var bonus = null, base = null;
    (card.rules || []).forEach(function (rule) {
      if (!dateOk(rule, today)) return;
      if (!requiresOk(rule, settings, ctx)) return;
      if (!matchOk(rule, ctx, lists || {})) return;
      var rate = resolve(rule.rate, settings);
      if (typeof rate !== 'number') return;
      var cand = { rule: rule, rate: rate };
      if (rule.base) base = cand; // 後面的基本規則較具體，覆蓋前面的
      else if (!bonus || rate > bonus.rate) bonus = cand;
    });
    var best = bonus;
    if (!best || (base && base.rate > best.rate)) best = base;
    var fee = ctx.region !== 'tw' ? (card.foreignFee || 0) : 0;
    if (!best) {
      return { card: card, rule: null, rate: 0, net: 0 - fee, fee: fee, raw: '', noData: true };
    }
    // 其他規則若有比一般消費更低的，以一般消費為準的情況交給 base 處理
    var rule = best.rule;
    return {
      card: card,
      rule: rule,
      rate: best.rate,
      net: best.rate - fee,
      fee: fee,
      raw: resolve(rule.raw, settings) || (best.rate + '%'),
      cap: resolve(rule.cap, settings) || '',
      condition: rule.condition || '',
      label: rule.label || '',
      maxRate: rule.maxRate || null,
      validTo: rule.validTo || '',
      check: !!rule.check,
      isBase: !!rule.base,
      noData: false
    };
  }

  function rank(cards, ctx, settingsByCard, lists, today) {
    var results = cards.map(function (card, idx) {
      var r = evaluateCard(card, ctx, (settingsByCard || {})[card.id], lists, today);
      r.order = idx;
      return r;
    });
    results.sort(function (a, b) {
      if (b.net !== a.net) return b.net - a.net;
      if (a.isBase !== b.isBase) return a.isBase ? 1 : -1;
      return a.order - b.order;
    });
    return results;
  }

  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  function searchMerchants(merchants, query, limit) {
    var q = norm(query);
    if (!q) return [];
    var scored = [];
    merchants.forEach(function (m) {
      var names = [m.n].concat(m.a || []);
      var best = 0;
      names.forEach(function (n) {
        var t = norm(n);
        if (t === q) best = Math.max(best, 100);
        else if (t.indexOf(q) === 0) best = Math.max(best, 80);
        else if (t.indexOf(q) >= 0) best = Math.max(best, 60);
        else if (q.indexOf(t) >= 0 && t.length >= 2) best = Math.max(best, 40);
      });
      if (best) scored.push({ m: m, s: best });
    });
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, limit || 8).map(function (x) { return x.m; });
  }

  // 自訂卡片：把簡單表單轉成引擎使用的卡片格式
  function buildCustomCard(form) {
    var rules = [{ id: 'base', base: true, label: '一般消費', rate: Number(form.baseRate) || 0, raw: (Number(form.baseRate) || 0) + '%', condition: '自訂卡片：一般消費回饋。' }];
    (form.rules || []).forEach(function (r, i) {
      if (!r.category || !(Number(r.rate) >= 0)) return;
      rules.push({
        id: 'c' + i, label: r.note || '自訂回饋', match: { categories: [r.category] },
        rate: Number(r.rate), raw: Number(r.rate) + '%', condition: r.note || '', cap: r.cap || ''
      });
    });
    return {
      id: form.id, name: form.name, bank: form.bank || '自訂', color: form.color || '#6c5ce7',
      foreignFee: Number(form.foreignFee) || 0, settings: [], rules: rules, custom: true
    };
  }

  return {
    ABROAD: ABROAD, resolve: resolve, defaultSettings: defaultSettings, mergedSettings: mergedSettings,
    evaluateCard: evaluateCard, rank: rank, searchMerchants: searchMerchants, buildCustomCard: buildCustomCard
  };
});
