/* 回饋計算引擎：瀏覽器與 Node 共用，沒有任何相依套件。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ABROAD = ['jp', 'kr', 'hkmo', 'us', 'eu', 'other'];
  var ALL_PAYMENTS = ['card', 'mobile', 'linepay', 'allpay', 'epay', 'paypay'];
  // 第三方支付：UniCard 等卡會把這類交易歸為「行動支付」而非原店家
  var THIRD_PARTY = ['linepay', 'allpay', 'epay', 'paypay'];
  // 規則沒寫 payments 時的預設：實體卡與手機感應（Apple／Google／Samsung Pay）
  var DEFAULT_PAYMENTS = ['card', 'mobile'];

  function has(obj, k) { return obj != null && Object.prototype.hasOwnProperty.call(obj, k); }

  // 值可能是 {key, values}：依該卡的設定選值
  function resolve(v, settings) {
    if (v && typeof v === 'object' && !Array.isArray(v) && v.values) {
      var s = settings[v.key];
      return has(v.values, s) ? v.values[s] : v.values['default'];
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

  function isForeignTx(ctx) {
    return ctx.region !== 'tw' || !!(ctx.merchant && ctx.merchant.fx);
  }

  function pickKeys(ctx) {
    var keys = [];
    if (ctx.merchant) keys.push(ctx.merchant.id);
    if (THIRD_PARTY.indexOf(ctx.payment) >= 0) keys.push('pay_any');
    if (ctx.region !== 'tw' && ctx.channel === 'offline') keys.push('abroad');
    return keys;
  }

  function requiresOk(rule, settings, ctx) {
    var reqs = rule.requires || [];
    for (var i = 0; i < reqs.length; i++) {
      var r = reqs[i];
      if (r.anyOf) {
        // 任一條件成立即可，例如「每次切換最佳方案」或「鎖定在這個方案」
        if (!r.anyOf.some(function (alt) { return requiresOk({ requires: [alt] }, settings, ctx); })) return false;
      } else if (r.key) {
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

  function inLists(names, id, lists) {
    for (var i = 0; i < (names || []).length; i++) {
      if ((lists[names[i]] || []).indexOf(id) >= 0) return true;
    }
    return false;
  }

  function matchOk(rule, ctx, lists) {
    var m = rule.match || {};
    var hasTarget = m.merchants || m.categories || m.lists;
    if (hasTarget) {
      var hit = false;
      if (m.merchants && ctx.merchant && m.merchants.indexOf(ctx.merchant.id) >= 0) hit = true;
      if (!hit && m.categories && m.categories.indexOf(ctx.category) >= 0) hit = true;
      if (!hit && m.lists && ctx.merchant && inLists(m.lists, ctx.merchant.id, lists)) hit = true;
      if (!hit) return false;
    }
    if (m.region && m.region.indexOf(ctx.region) < 0) return false;
    if (m.channel && m.channel.indexOf(ctx.channel) < 0) return false;
    if (m.foreign === true && !isForeignTx(ctx)) return false;
    if (m.foreign === false && isForeignTx(ctx)) return false;
    var pays = m.payments || (rule.base ? null : DEFAULT_PAYMENTS);
    if (pays && pays.indexOf(ctx.payment) < 0) return false;
    return true;
  }

  function dateOk(rule, today) {
    if (rule.validFrom && today < rule.validFrom) return false;
    if (rule.validTo && today > rule.validTo) return false;
    return true;
  }

  /* 非一般消費排除：回傳排除原因字串，未排除回傳空字串。 */
  function excludedReason(card, ctx, lists) {
    var ex = card.exclude;
    if (!ex) return '';
    var id = ctx.merchant && ctx.merchant.id;
    if (id && ((ex.merchants || []).indexOf(id) >= 0 || inLists(ex.lists, id, lists))) return ex.note || '此通路不列入一般消費回饋。';
    if ((ex.regionsOffline || []).indexOf(ctx.region) >= 0 && ctx.channel === 'offline') return ex.regionNote || '此地區的實體消費不列入一般消費回饋。';
    return '';
  }

  // 被排除時，只有「明確點名該店家」的專案規則，或自訂卡片使用者親自填寫的類別加碼，可以突破
  function explicitlyNames(rule, ctx) {
    if (rule.bypassExclude) return true;
    var m = rule.match || {};
    return !!(ctx.merchant && m.merchants && m.merchants.indexOf(ctx.merchant.id) >= 0);
  }

  /* 特店收單限制：回傳不受理原因字串，可刷回傳空字串。 */
  function acceptReason(card, ctx) {
    var m = ctx.merchant;
    if (!m) return '';
    if (m.acceptedCards && m.acceptedCards.indexOf(card.id) < 0) return '此通路不收這張卡';
    if (m.acceptedPayments && m.acceptedPayments.indexOf(ctx.payment) < 0) return '此通路不支援這種付款方式';
    var blocked = m.blockedBanks || [];
    for (var i = 0; i < blocked.length; i++) {
      var b = blocked[i];
      if (b.bank === card.bank && (!b.payments || b.payments.indexOf(ctx.payment) >= 0)) return b.note || '此通路不收這家銀行的卡';
    }
    return '';
  }

  /**
   * 計算單張卡在指定情境下的最佳回饋。
   * ctx = { merchant, category, region, payment, channel }
   * 回傳 { card, rule, rate, net, raw, ... }；noData 代表查無資料，notAccepted 代表不能刷。
   */
  function evaluateCard(card, ctx, savedSettings, lists, today) {
    lists = lists || {};
    var settings = mergedSettings(card, savedSettings);
    var fee = isForeignTx(ctx) ? (Number(card.foreignFee) || 0) : 0;

    var notAcc = acceptReason(card, ctx);
    if (notAcc) {
      return { card: card, rule: null, rate: 0, net: null, fee: 0, raw: notAcc, notAccepted: true, noData: false, isBase: false };
    }

    var exReason = excludedReason(card, ctx, lists);
    var bonus = null, base = null;
    (card.rules || []).forEach(function (rule) {
      if (!dateOk(rule, today)) return;
      if (!requiresOk(rule, settings, ctx)) return;
      if (!matchOk(rule, ctx, lists)) return;
      if (exReason && !explicitlyNames(rule, ctx)) return;
      var rate = Number(resolve(rule.rate, settings));
      if (!isFinite(rate)) return;
      var cand = { rule: rule, rate: rate };
      if (rule.base) base = cand; // 後面的基本規則較具體，覆蓋前面的
      else if (!bonus || rate > bonus.rate) bonus = cand;
    });
    var best = bonus;
    if (!best || (base && base.rate > best.rate)) best = base;

    if (!best && exReason) {
      best = { rule: { id: '_excluded', base: true, label: '不列一般消費', raw: '無回饋', condition: exReason }, rate: 0 };
    }
    if (!best) {
      return { card: card, rule: null, rate: 0, net: null, fee: fee, raw: '', noData: true, notAccepted: false, isBase: false };
    }
    var rule = best.rule;
    var feeWaived = !!rule.noForeignFee;
    var appliedFee = feeWaived ? 0 : fee;
    return {
      card: card,
      rule: rule,
      rate: best.rate,
      net: best.rate - appliedFee,
      fee: appliedFee,
      raw: resolve(rule.raw, settings) || (best.rate + '%'),
      cap: resolve(rule.cap, settings) || '',
      condition: rule.condition || '',
      label: rule.label || '',
      maxRate: rule.maxRate || null,
      validTo: rule.validTo || '',
      check: !!rule.check,
      isBase: !!rule.base,
      noData: false,
      notAccepted: false
    };
  }

  // 排序群組：0 正常、1 查無資料、2 不能刷
  function group(r) { return r.notAccepted ? 2 : r.noData ? 1 : 0; }

  function rank(cards, ctx, settingsByCard, lists, today) {
    var results = cards.map(function (card, idx) {
      var saved = has(settingsByCard, card.id) ? settingsByCard[card.id] : undefined;
      var r = evaluateCard(card, ctx, saved, lists, today);
      r.order = idx;
      return r;
    });
    results.sort(function (a, b) {
      var ga = group(a), gb = group(b);
      if (ga !== gb) return ga - gb;
      if (ga === 0 && b.net !== a.net) return b.net - a.net;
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

  function num(v, d) { var n = Number(v); return isFinite(n) && n >= 0 ? n : d; }

  // 自訂卡片：把簡單表單轉成引擎使用的卡片格式；form 也會原樣存回 card.form 以便編輯
  function buildCustomCard(form) {
    var pays = (form.payments && form.payments.length ? form.payments : DEFAULT_PAYMENTS).filter(function (p) { return ALL_PAYMENTS.indexOf(p) >= 0; });
    var baseRate = num(form.baseRate, 0);
    var rules = [{ id: 'base', base: true, label: '一般消費', rate: baseRate, raw: baseRate + '%', condition: '自訂卡片：一般消費回饋。' }];
    (form.rules || []).forEach(function (r, i) {
      var rate = Number(r.rate);
      if (!r.category || r.rate === '' || !(rate >= 0)) return;
      rules.push({
        id: 'c' + i, label: r.note || '自訂回饋', match: { categories: [String(r.category)], payments: pays }, bypassExclude: true,
        rate: rate, raw: rate + '%', condition: r.note || '', cap: r.cap || ''
      });
    });
    return {
      id: form.id, name: form.name, bank: form.bank || '自訂', color: /^#[0-9a-fA-F]{6}$/.test(form.color || '') ? form.color : '#6c5ce7',
      foreignFee: num(form.foreignFee, 0), settings: [], rules: rules, custom: true,
      exclude: form.excludeNonGeneral === false ? null : { lists: ['non_general'], note: '自訂卡片設定：超商與全聯不列一般消費。' },
      form: { excludeNonGeneral: form.excludeNonGeneral !== false, name: form.name, bank: form.bank || '', color: form.color, baseRate: baseRate, foreignFee: num(form.foreignFee, 0), payments: pays,
              rules: (form.rules || []).map(function (r) { return { category: String(r.category || ''), rate: r.rate, note: r.note || '' }; }) }
    };
  }

  // 版本號以數值分段比較：「2026-12-16.10」大於「2026-12-16.2」
  function compareVersion(a, b) {
    var pa = String(a || '').split(/[^0-9]+/).filter(Boolean).map(Number);
    var pb = String(b || '').split(/[^0-9]+/).filter(Boolean).map(Number);
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }

  return {
    ABROAD: ABROAD, ALL_PAYMENTS: ALL_PAYMENTS, resolve: resolve, defaultSettings: defaultSettings, mergedSettings: mergedSettings,
    evaluateCard: evaluateCard, rank: rank, searchMerchants: searchMerchants, buildCustomCard: buildCustomCard,
    compareVersion: compareVersion, isForeignTx: isForeignTx
  };
});
