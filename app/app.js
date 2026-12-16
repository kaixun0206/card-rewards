/* 信用卡刷卡回饋權益：介面邏輯 */
(function () {
  'use strict';
  var E = window.Engine;
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { localStorage.setItem(k, JSON.stringify(v)); }
  };

  var PAYMENTS = [['card', '實體刷卡'], ['mobile', '手機感應（Apple／Google／Samsung Pay）'], ['linepay', 'LINE Pay'],
    ['allpay', '全支付'], ['epay', '街口／悠遊付等其他電子支付'], ['paypay', '日本 PayPay']];
  var REGIONS = [['auto', '自動判斷'], ['tw', '國內'], ['jp', '日本'], ['kr', '韓國'], ['hkmo', '港澳'], ['us', '美國'], ['eu', '歐洲（含英國）'], ['other', '其他海外']];
  var CHANNELS = [['auto', '自動判斷'], ['offline', '實體店面'], ['online', '線上／App']];
  var SHORTCUTS = ['pxmart', 'seven', 'family', 'shopee', 'momo', 'costco', 'cpc', 'starbucks', 'skm', 'jp_store'];
  var DEFAULT_COLOR = '#6c5ce7';
  // 資料格式版本：格式改變時換新資料夾，舊版 App 仍讀 data/ 下的舊格式，不會被新欄位算錯
  var SCHEMA = 2, SCHEMA_DIR = 'v2', DATA_DIR = 'data/' + SCHEMA_DIR;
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
      version: str(b.version, 40), updatedAt: str(b.updatedAt, 20), confirmedMonth: str(b.confirmedMonth, 7),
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
          return Object.assign({}, r, {
            rate: cleanRate(r.rate), raw: cleanValue(r.raw), cap: cleanValue(r.cap),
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
      version: str(m.version, 40), categories: cats,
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
      return E.buildCustomCard({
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

  // 只保留店家表裡存在的類別（需在店家表載入後呼叫）
  function knownCats(map) {
    return cleanDict(map, function (v) { return has(state.merchants.categories, v.cat) ? v : undefined; });
  }

  var state = {
    benefits: null, merchants: null, merchantById: {},
    wallet: sanitizeWallet(LS.get('cc.wallet', null)),
    settings: sanitizeSettings(LS.get('cc.settings', {})),
    custom: [],
    merchantMap: sanitizeMerchantMap(LS.get('cc.merchantMap', {})),
    selected: null, unknownQuery: '',
    filters: { payment: 'card', region: 'auto', channel: 'auto' },
    customForm: null
  };

  function todayStr() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ---------- 資料載入 ---------- */
  function newer(a, b) {
    if (!b) return a; if (!a) return b;
    return E.compareVersion(a.version, b.version) >= 0 ? a : b;
  }

  function indexMerchants() {
    state.merchantById = {};
    state.merchants.merchants.forEach(function (m) { state.merchantById[m.id] = m; });
  }

  function safeOr(fn, v) { try { return v ? fn(v) : null; } catch (e) { return null; } }

  function loadData() {
    return Promise.all([
      fetch(DATA_DIR + '/benefits.json').then(function (r) { return r.json(); }),
      fetch(DATA_DIR + '/merchants.json').then(function (r) { return r.json(); })
    ]).then(function (res) {
      var cached = LS.get('cc.remote', null) || {};
      state.benefits = newer(sanitizeBenefits(res[0]), safeOr(sanitizeBenefits, cached.benefits));
      state.merchants = newer(sanitizeMerchants(res[1]), safeOr(sanitizeMerchants, cached.merchants));
      state.custom = sanitizeCustom(LS.get('cc.custom', []));
      state.merchantMap = knownCats(state.merchantMap);
      indexMerchants();
      ensureWallet();
    });
  }

  function checkUpdate(manual) {
    var base = (window.APP_CONFIG && window.APP_CONFIG.DATA_BASE_URL || '').replace(/\/$/, '');
    var msg = $('#update-msg');
    if (!base || !safeUrl(base)) { if (manual) msg.textContent = '尚未設定更新網址，目前使用 App 內建的權益資料。'; return Promise.resolve(); }
    if (manual) msg.textContent = '檢查中…';
    return Promise.all([
      fetch(base + '/' + SCHEMA_DIR + '/benefits.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }),
      fetch(base + '/' + SCHEMA_DIR + '/merchants.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); })
    ]).then(function (res) {
      var b = sanitizeBenefits(res[0]), m = sanitizeMerchants(res[1]);
      var nb = E.compareVersion(b.version, state.benefits.version) > 0;
      var nm = E.compareVersion(m.version, state.merchants.version) > 0;
      if (nb || nm) {
        if (nb) state.benefits = b;
        if (nm) { state.merchants = m; state.merchantMap = knownCats(state.merchantMap); LS.set('cc.merchantMap', state.merchantMap); }
        LS.set('cc.remote', { benefits: state.benefits, merchants: state.merchants, fetchedAt: Date.now() });
        indexMerchants(); ensureWallet();
        if (manual) msg.textContent = '已更新：權益 ' + state.benefits.version + '，店家表 ' + (state.merchants.version || '—') + '。';
      } else if (manual) msg.textContent = '目前已是最新版（' + state.benefits.updatedAt + '）。';
      renderAll();
    }).catch(function () { if (manual) msg.textContent = '無法連線或資料格式不正確，繼續使用目前的資料。'; });
  }

  /* ---------- 卡包 ---------- */
  function allCards() { return state.benefits.cards.concat(state.custom); }
  function cardById(id) { return allCards().filter(function (c) { return c.id === id; })[0]; }

  function ensureWallet() {
    if (!state.wallet) {
      state.wallet = { ids: state.benefits.cards.filter(function (c) { return c.defaultInWallet !== false; }).map(function (c) { return c.id; }), off: {} };
    }
    state.wallet.ids = state.wallet.ids.filter(cardById);
    saveWallet();
  }
  function saveWallet() { LS.set('cc.wallet', state.wallet); }
  function walletCards(onlyEnabled) {
    return state.wallet.ids.map(cardById).filter(function (c) { return c && (!onlyEnabled || !state.wallet.off[c.id]); });
  }

  /* ---------- 搜尋 ---------- */
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  function mappedMerchants() {
    return Object.keys(state.merchantMap).map(function (k) {
      var v = state.merchantMap[k];
      return { id: 'custom:' + k, n: v.name, a: [], c: v.cat, custom: true };
    });
  }
  function allMerchants() { return state.merchants.merchants.concat(mappedMerchants()); }
  function catName(k) { return has(state.merchants.categories, k) ? state.merchants.categories[k] : ''; }

  function onInput() {
    var q = $('#q').value.trim();
    var box = $('#suggest');
    if (!q) { box.hidden = true; return; }
    var list = E.searchMerchants(allMerchants(), q, 7);
    var html = list.map(function (m) {
      return '<button data-id="' + esc(m.id) + '"><span>' + esc(m.n) + '</span><small>' + esc(catName(m.c)) + '</small></button>';
    }).join('');
    if (!list.length) html = '<button data-unknown="1"><span>找不到「' + esc(q) + '」，點此指定類別</span><small>›</small></button>';
    box.innerHTML = html;
    box.hidden = false;
  }

  function pickMerchant(m) {
    state.selected = m; state.unknownQuery = '';
    $('#suggest').hidden = true; $('#q').value = m.n;
    renderResult();
  }

  function onSubmit() {
    var q = $('#q').value.trim();
    if (!q) return;
    var list = E.searchMerchants(allMerchants(), q, 1);
    if (list.length) pickMerchant(list[0]);
    else { state.selected = null; state.unknownQuery = q; $('#suggest').hidden = true; renderResult(); }
  }

  function buildCtx() {
    var m = state.selected, f = state.filters;
    var online = state.merchants.onlineCategories || [];
    var region = f.region !== 'auto' ? f.region : (m && m.r) || 'tw';
    var channel = f.channel !== 'auto' ? f.channel : (m && (m.ch || (online.indexOf(m.c) >= 0 ? 'online' : 'offline'))) || 'offline';
    return { merchant: m, category: m ? m.c : 'general', region: region, payment: f.payment, channel: channel };
  }

  function fmtRate(n) { return (Math.round(Number(n) * 100) / 100) + '%'; }

  // 依相對亮度判斷代表色是否偏亮，偏亮時改用深色字
  function isLight(hex) {
    var c = safeColor(hex).slice(1);
    var ch = [0, 2, 4].map(function (i) {
      var v = parseInt(c.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2] > 0.4;
  }

  function categoryOptions(sel) {
    return Object.keys(state.merchants.categories).map(function (k) {
      return '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(state.merchants.categories[k]) + '</option>';
    }).join('');
  }

  function payLabel(p) { var x = PAYMENTS.filter(function (q) { return q[0] === p; })[0]; return x ? x[1].split('（')[0] : p; }

  function renderResult() {
    var box = $('#result');
    if (state.unknownQuery) {
      box.innerHTML = '<div class="panel"><strong>找不到「' + esc(state.unknownQuery) + '」</strong>' +
        '<p class="muted">請指定它屬於哪一類，App 會記住，下次直接可查。</p>' +
        '<label>店家類別<select id="cat-pick">' + categoryOptions() + '</select></label>' +
        '<div class="btns"><button class="btn primary" id="cat-save">用這個類別查詢</button></div></div>';
      return;
    }
    if (!state.selected) {
      box.innerHTML = '<p class="muted" style="text-align:center;margin-top:30px">輸入店名，馬上告訴你刷哪張卡最划算。</p>';
      return;
    }
    var cards = walletCards(true);
    if (!cards.length) { box.innerHTML = '<div class="panel">卡包裡沒有啟用中的卡片，請到「卡包」新增或啟用。</div>'; return; }
    var ctx = buildCtx();
    var ranked = E.rank(cards, ctx, state.settings, state.benefits.lists, todayStr());
    var m = state.selected;
    var html = '<div class="merchant-head"><h2>' + esc(m.n) + '</h2><span class="muted">' + esc(catName(m.c)) +
      '・' + esc(payLabel(ctx.payment)) + (E.isForeignTx(ctx) ? '・國外交易' : '') + '</span>' +
      (m.note ? '<div class="muted">' + esc(m.note) + '</div>' : '') + '</div>';
    ranked.forEach(function (r, i) {
      var c = r.card, best = i === 0 && !r.notAccepted && !r.noData;
      var badges = '';
      if (r.fee) badges += '<span class="badge">已扣國外手續費 ' + fmtRate(r.fee) + '</span>';
      if (r.maxRate) badges += '<span class="badge">活動最高 ' + fmtRate(r.maxRate) + '</span>';
      if (r.validTo) badges += '<span class="badge">活動至 ' + esc(r.validTo) + '</span>';
      if (r.cap) badges += '<span class="badge">' + esc(r.cap) + '</span>';
      if (r.check) badges += '<span class="badge warn">⚠ 待核對</span>';
      var body;
      if (r.notAccepted) body = '<div class="na-tag">✕ ' + esc(r.raw) + '</div>';
      else if (r.noData) body = '<div class="raw">查無資料：此卡在這個通路沒有收錄優惠，也沒有一般消費資料。</div>';
      else body = '<div class="rate">' + fmtRate(r.net) + '<small>' + (r.fee ? '淨回饋' : '約當現金') + '</small></div>' +
        '<div class="raw">' + esc(r.raw) + (r.label ? '・' + esc(r.label) : '') + '</div>' +
        (r.condition ? '<div class="cond">' + esc(r.condition) + '</div>' : '');
      var cls = 'rcard' + (best ? ' best' + (isLight(c.color) ? ' light-bg' : '') : '') + (r.notAccepted ? ' na' : '');
      html += '<div class="' + cls + '" style="--c:' + safeColor(c.color) + '">' +
        '<div class="name">' + esc(c.name) + (best ? '<span class="crown">最划算</span>' : '') + '</div>' +
        '<div class="bank">' + esc(c.bank) + '</div>' + body + '<div class="badges">' + badges + '</div></div>';
    });
    box.innerHTML = html;
  }

  /* ---------- 卡包頁 ---------- */
  function renderWallet() {
    var html = '';
    walletCards(false).forEach(function (c) {
      var off = !!state.wallet.off[c.id];
      var s = E.mergedSettings(c, has(state.settings, c.id) ? state.settings[c.id] : null);
      var body = '';
      (c.settings || []).forEach(function (st) {
        if (st.visibleIf && (!Array.isArray(st.visibleIf.in) || st.visibleIf.in.indexOf(s[st.visibleIf.key]) < 0)) return;
        if (st.type === 'select') {
          body += '<label>' + esc(st.label) + '<select data-card="' + esc(c.id) + '" data-key="' + esc(st.key) + '">' +
            (st.options || []).map(function (o) { return '<option value="' + esc(o.v) + '"' + (s[st.key] === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>'; }).join('') +
            '</select></label>';
        } else if (st.type === 'merchants') {
          var max = Number(st.max) || 0;
          var items = (state.benefits.lists[st.list] || []).map(function (id) { return { id: id, n: (state.merchantById[id] || {}).n || id }; }).concat(st.extras || []);
          body += '<label>' + esc(st.label) + '（最多 ' + max + ' 個，已選 ' + Number((s[st.key] || []).length) + '）</label><div class="picks">' +
            items.map(function (it) {
              return '<label><input type="checkbox" data-card="' + esc(c.id) + '" data-pick="' + esc(st.key) + '" data-max="' + max + '" value="' + esc(it.id) + '"' +
                ((s[st.key] || []).indexOf(it.id) >= 0 ? ' checked' : '') + '>' + esc(it.n) + '</label>';
            }).join('') + '</div>';
        }
      });
      if (c.rules && !c.custom) body += '<p class="muted">共 ' + Number(c.rules.length) + ' 條回饋規則。國外交易手續費預設 ' + fmtRate(Number(c.foreignFee) || 0) + '。</p>';
      if (c.custom) body += '<p class="muted">自訂卡片：一般 ' + fmtRate(c.form.baseRate) + '，適用付款方式：' + esc(c.form.payments.map(payLabel).join('、')) + '。</p>';
      var src = (c.sources || []).map(safeUrl).filter(Boolean).map(function (u, i) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">來源 ' + (i + 1) + '</a>'; }).join('　');
      if (src) body += '<p class="muted">資料來源：' + src + '</p>';
      body += '<div class="btns">' + (c.custom ? '<button class="btn" data-edit="' + esc(c.id) + '">編輯</button>' : '') +
        '<button class="btn danger" data-remove="' + esc(c.id) + '">' + (c.custom ? '刪除這張卡' : '從卡包移除') + '</button></div>';
      html += '<div class="wcard' + (off ? ' off' : '') + '" style="--c:' + safeColor(c.color) + '"><div class="whead">' +
        '<div class="t"><b>' + esc(c.name) + '</b><span>' + esc(c.bank) + (off ? '・已暫停' : '') + '</span></div>' +
        '<label class="sw" title="啟用／暫停"><input type="checkbox" data-toggle="' + esc(c.id) + '"' + (off ? '' : ' checked') + '><i></i></label></div>' +
        '<details><summary class="wbody muted" style="padding:8px 14px;cursor:pointer">設定與詳細資料</summary><div class="wbody">' + body + '</div></details></div>';
    });
    $('#wallet').innerHTML = html || '<p class="muted">卡包是空的，點右上角新增卡片。</p>';
  }

  function openModal(html) { $('#sheet').innerHTML = html; $('#modal').hidden = false; }
  function closeModal() { $('#modal').hidden = true; }

  function openAddCard() {
    var inWallet = state.wallet.ids;
    var avail = state.benefits.cards.filter(function (c) { return inWallet.indexOf(c.id) < 0; });
    var html = '<h3>新增卡片</h3>';
    if (avail.length) {
      html += '<p class="muted">內建卡片（曾移除的卡也在這裡）</p>' + avail.map(function (c) {
        return '<div class="wcard" style="--c:' + safeColor(c.color) + '"><div class="whead"><div class="t"><b>' + esc(c.name) + '</b><span>' + esc(c.bank) +
          '</span></div><button class="btn primary" data-add="' + esc(c.id) + '">加入</button></div></div>';
      }).join('');
    } else html += '<p class="muted">內建卡片都已在卡包中。</p>';
    html += '<div class="btns"><button class="btn" id="custom-open">自訂卡片（自己填回饋）</button><button class="btn" data-close="1">關閉</button></div>';
    openModal(html);
  }

  /* ---------- 自訂卡片（新增／編輯） ---------- */
  function blankForm() {
    return { editId: null, name: '', bank: '', color: DEFAULT_COLOR, baseRate: 1, foreignFee: 1.5, payments: ['card', 'mobile'], excludeNonGeneral: true, rules: [{ category: 'dining', rate: '', note: '' }] };
  }

  // 從畫面讀回目前填寫的內容，避免重繪時遺失
  function readCustomForm() {
    var f = state.customForm;
    f.name = $('#c-name').value; f.bank = $('#c-bank').value; f.color = $('#c-color').value;
    f.baseRate = $('#c-base').value; f.foreignFee = $('#c-fee').value;
    f.excludeNonGeneral = $('#c-excl').checked;
    f.payments = Array.prototype.map.call(document.querySelectorAll('.c-pay:checked'), function (x) { return x.value; });
    f.rules = Array.prototype.map.call(document.querySelectorAll('.rulerow'), function (row) {
      return { category: row.querySelector('.r-cat').value, rate: row.querySelector('.r-rate').value, note: row.querySelector('.r-note').value };
    });
    return f;
  }

  function openCustom() {
    var f = state.customForm;
    var rows = f.rules.map(function (r) {
      return '<div class="rulerow"><select class="r-cat">' + categoryOptions(r.category) + '</select>' +
        '<input class="r-rate" type="number" step="0.1" min="0" placeholder="回饋 %" value="' + esc(r.rate) + '">' +
        '<input class="note r-note" type="text" placeholder="備註（例如：需登錄、每月上限）" value="' + esc(r.note) + '"></div>';
    }).join('');
    var pays = PAYMENTS.map(function (p) {
      return '<label><input type="checkbox" class="c-pay" value="' + p[0] + '"' + (f.payments.indexOf(p[0]) >= 0 ? ' checked' : '') + '>' + esc(p[1].split('（')[0]) + '</label>';
    }).join('');
    openModal('<h3>' + (f.editId ? '編輯自訂卡片' : '自訂卡片') + '</h3>' +
      '<label>卡片名稱<input type="text" id="c-name" maxlength="60" placeholder="例如：台新 @GoGo 卡" value="' + esc(f.name) + '"></label>' +
      '<label>發卡銀行<input type="text" id="c-bank" maxlength="40" placeholder="例如：台新銀行" value="' + esc(f.bank) + '"></label>' +
      '<label>代表色<input type="color" id="c-color" value="' + safeColor(f.color) + '" style="height:42px;padding:2px"></label>' +
      '<label>一般消費回饋 %<input type="number" id="c-base" step="0.1" min="0" value="' + esc(f.baseRate) + '"></label>' +
      '<label>國外交易手續費 %（沒有就填 0）<input type="number" id="c-fee" step="0.1" min="0" value="' + esc(f.foreignFee) + '"></label>' +
      '<label class="paychecks"><input type="checkbox" id="c-excl"' + (f.excludeNonGeneral !== false ? ' checked' : '') + '>超商、全聯不列一般消費（多數銀行如此）</label>' +
      '<p class="muted" style="margin-bottom:0">加碼回饋適用的付款方式：</p><div class="paychecks">' + pays + '</div>' +
      '<p class="muted" style="margin-bottom:0">各類別的加碼回饋：</p>' + rows +
      '<div class="btns"><button class="btn" id="c-addrow">＋ 再加一列</button></div>' +
      '<div class="btns"><button class="btn primary" id="c-save">儲存</button><button class="btn" data-close="1">取消</button></div>');
  }

  function saveCustom() {
    var f = readCustomForm();
    var name = f.name.trim();
    if (!name) { alert('請輸入卡片名稱'); return; }
    if (!f.payments.length) { alert('請至少勾選一種付款方式'); return; }
    var card = E.buildCustomCard({
      id: f.editId || 'custom_' + Date.now(), name: name.slice(0, 60), bank: f.bank.trim().slice(0, 40), color: safeColor(f.color),
      baseRate: f.baseRate, foreignFee: f.foreignFee, payments: f.payments, excludeNonGeneral: f.excludeNonGeneral,
      rules: f.rules.filter(function (r) { return r.rate !== ''; }).map(function (r) { return { category: r.category, rate: r.rate, note: r.note.trim().slice(0, 100) }; })
    });
    if (f.editId) state.custom = state.custom.map(function (c) { return c.id === f.editId ? card : c; });
    else { state.custom.push(card); state.wallet.ids.push(card.id); saveWallet(); }
    LS.set('cc.custom', state.custom);
    state.customForm = null; closeModal(); renderAll();
  }

  function editCustom(id) {
    var c = state.custom.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var f = c.form;
    state.customForm = { editId: c.id, excludeNonGeneral: f.excludeNonGeneral !== false, name: f.name, bank: f.bank, color: f.color, baseRate: f.baseRate, foreignFee: f.foreignFee,
      payments: f.payments.slice(), rules: f.rules.length ? f.rules.map(function (r) { return Object.assign({}, r); }) : [{ category: 'dining', rate: '', note: '' }] };
    openCustom();
  }

  /* ---------- 設定頁 ---------- */
  function renderSettings() {
    var b = state.benefits, cur = todayStr().slice(0, 7);
    $('#data-info').innerHTML = '<div class="row-between"><span>權益資料版本</span><b>' + esc(b.version) + '</b></div>' +
      '<div class="row-between"><span>店家表版本</span><b>' + esc(state.merchants.version || '—') + '</b></div>' +
      '<div class="row-between"><span>資料整理日期</span><b>' + esc(b.updatedAt) + '</b></div>' +
      '<div class="row-between"><span>最近確認月份</span><b>' + esc(b.confirmedMonth) + (b.confirmedMonth < cur ? '（待確認）' : '') + '</b></div>' +
      '<p class="muted">' + esc(b.disclaimer || '') + '</p>';
    $('#assump').textContent = b.assumptions || '';
    var keys = Object.keys(state.merchantMap);
    $('#mmap').innerHTML = keys.length ? keys.map(function (k) {
      var v = state.merchantMap[k];
      return '<div class="row-between"><span>' + esc(v.name) + '</span><select data-mmap="' + esc(k) + '">' + categoryOptions(v.cat) + '</select>' +
        '<button class="btn danger" data-mdel="' + esc(k) + '">刪除</button></div>';
    }).join('') : '<p class="muted">目前沒有。</p>';
  }

  function renderBanner() {
    var cur = todayStr().slice(0, 7);
    var c = state.benefits.confirmedMonth;
    $('#banner').innerHTML = c < cur
      ? '<div class="warn">⚠ 本月（' + esc(cur) + '）權益尚待確認。目前顯示的是 ' + esc(c) + ' 的資料，回饋可能已變動，刷卡前請再核對。</div>' : '';
  }

  /* ---------- 匯出入 ---------- */
  function doExport() {
    var data = JSON.stringify({ app: 'card-rewards', v: 2, wallet: state.wallet, settings: state.settings, custom: state.custom, merchantMap: state.merchantMap }, null, 1);
    openModal('<h3>匯出備份</h3><p class="muted">複製下面的文字，貼到備忘錄或寄給自己保存。換手機時用「匯入」貼回來。</p>' +
      '<textarea id="ex" readonly>' + esc(data) + '</textarea><div class="btns"><button class="btn primary" id="ex-copy">複製</button>' +
      (navigator.share ? '<button class="btn" id="ex-share">分享</button>' : '') + '<button class="btn" data-close="1">關閉</button></div><p class="muted" id="ex-msg"></p>');
  }
  function doImport() {
    openModal('<h3>匯入備份</h3><p class="muted" style="color:var(--warn-text)">匯入會覆蓋目前的卡包、設定與自訂卡片。</p><textarea id="im" placeholder="貼上先前匯出的內容"></textarea>' +
      '<div class="btns"><button class="btn primary" id="im-go">匯入</button><button class="btn" data-close="1">取消</button></div><p class="muted" id="im-msg"></p>');
  }
  function runImport() {
    try {
      var d = JSON.parse($('#im').value);
      if (!isObj(d) || d.app !== 'card-rewards') throw new Error('不是本 App 的備份');
      var wallet = sanitizeWallet(d.wallet);
      if (!wallet) throw new Error('備份缺少卡包資料');
      state.custom = sanitizeCustom(d.custom);
      state.wallet = wallet; state.settings = sanitizeSettings(d.settings); state.merchantMap = knownCats(sanitizeMerchantMap(d.merchantMap));
      LS.set('cc.settings', state.settings); LS.set('cc.custom', state.custom); LS.set('cc.merchantMap', state.merchantMap);
      ensureWallet(); closeModal(); renderAll();
    } catch (e) { $('#im-msg').textContent = '匯入失敗：' + e.message; }
  }

  /* ---------- 事件 ---------- */
  function renderAll() { renderBanner(); renderChips(); renderResult(); renderWallet(); renderSettings(); }

  function renderChips() {
    $('#chips').innerHTML = SHORTCUTS.map(function (id) {
      var m = state.merchantById[id]; return m ? '<button data-id="' + esc(id) + '">' + esc(m.n.replace(/（.*/, '').replace('福利中心', '').replace('便利商店', '')) + '</button>' : '';
    }).join('');
  }

  function fillSelect(sel, opts, val) {
    $(sel).innerHTML = opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }

  function settingDef(card, key) { return (card && card.settings || []).filter(function (s) { return s.key === key; })[0]; }

  function bind() {
    fillSelect('#f-pay', PAYMENTS, state.filters.payment);
    fillSelect('#f-region', REGIONS, state.filters.region);
    fillSelect('#f-channel', CHANNELS, state.filters.channel);
    ['pay:payment', 'region:region', 'channel:channel'].forEach(function (p) {
      var kv = p.split(':');
      $('#f-' + kv[0]).addEventListener('change', function (e) { state.filters[kv[1]] = e.target.value; renderResult(); });
    });
    $('#q').addEventListener('input', onInput);
    $('#q').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); onSubmit(); $('#q').blur(); } });
    document.querySelectorAll('.bottom button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('.bottom button').forEach(function (x) { x.classList.toggle('on', x === b); });
        document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab); });
        window.scrollTo(0, 0);
      });
    });
    $('#add-card').addEventListener('click', openAddCard);
    $('#export').addEventListener('click', doExport);
    $('#import').addEventListener('click', doImport);
    $('#check-update').addEventListener('click', function () { checkUpdate(true); });
    $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });

    document.addEventListener('click', function (e) {
      var t = e.target;
      var el = t.closest('[data-id]');
      if (el && (el.parentNode.id === 'suggest' || el.parentNode.id === 'chips')) {
        var m = allMerchants().filter(function (x) { return x.id === el.dataset.id; })[0];
        if (m) pickMerchant(m); return;
      }
      if (t.closest('[data-unknown]')) { state.selected = null; state.unknownQuery = $('#q').value.trim(); $('#suggest').hidden = true; renderResult(); return; }
      if (t.id === 'cat-save') {
        var cat = $('#cat-pick').value, name = state.unknownQuery.slice(0, 60), key = norm(name);
        if (!okKey(key) || !has(state.merchants.categories, cat)) { alert('這個名稱無法使用，請換一個。'); return; }
        state.merchantMap[key] = { name: name, cat: cat }; LS.set('cc.merchantMap', state.merchantMap);
        state.selected = { id: 'custom:' + key, n: name, a: [], c: cat, custom: true }; state.unknownQuery = '';
        renderAll(); return;
      }
      if (t.dataset.mdel) {
        var mk = t.dataset.mdel;
        if (has(state.merchantMap, mk) && confirm('刪除「' + state.merchantMap[mk].name + '」的分類？')) {
          delete state.merchantMap[mk]; LS.set('cc.merchantMap', state.merchantMap); renderAll();
        }
        return;
      }
      if (t.dataset.add) { if (cardById(t.dataset.add) && state.wallet.ids.indexOf(t.dataset.add) < 0) { state.wallet.ids.push(t.dataset.add); saveWallet(); } openAddCard(); renderAll(); return; }
      if (t.dataset.close) { closeModal(); return; }
      if (t.id === 'custom-open') { state.customForm = blankForm(); openCustom(); return; }
      if (t.dataset.edit) { editCustom(t.dataset.edit); return; }
      if (t.id === 'c-addrow') {
        readCustomForm().rules.push({ category: 'dining', rate: '', note: '' });
        openCustom(); return;
      }
      if (t.id === 'c-save') { saveCustom(); return; }
      if (t.dataset.remove) {
        var card = cardById(t.dataset.remove);
        if (!card) return;
        if (!confirm((card.custom ? '確定要刪除「' : '確定要把「') + card.name + (card.custom ? '」？自訂的回饋資料也會一併刪除，無法復原。' : '」從卡包移除？之後可以在「新增卡片」重新加入。'))) return;
        state.wallet.ids = state.wallet.ids.filter(function (id) { return id !== card.id; });
        delete state.wallet.off[card.id]; saveWallet();
        if (card.custom) { state.custom = state.custom.filter(function (c) { return c.id !== card.id; }); LS.set('cc.custom', state.custom); }
        renderAll(); return;
      }
      if (t.id === 'ex-copy') {
        var ta = $('#ex'); ta.select();
        (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).catch(function () { document.execCommand('copy'); })
          .then(function () { $('#ex-msg').textContent = '已複製。'; });
        return;
      }
      if (t.id === 'ex-share') { navigator.share({ title: '刷卡回饋備份', text: $('#ex').value }).catch(function () {}); return; }
      if (t.id === 'im-go') { runImport(); return; }
    });
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (t.dataset.toggle) { if (cardById(t.dataset.toggle)) { if (t.checked) delete state.wallet.off[t.dataset.toggle]; else state.wallet.off[t.dataset.toggle] = true; saveWallet(); } renderAll(); return; }
      if (t.dataset.mmap) {
        if (has(state.merchantMap, t.dataset.mmap) && has(state.merchants.categories, t.value)) {
          state.merchantMap[t.dataset.mmap].cat = t.value; LS.set('cc.merchantMap', state.merchantMap); renderAll();
        }
        return;
      }
      if (t.dataset.card && t.dataset.key) {
        var cd = cardById(t.dataset.card), def = settingDef(cd, t.dataset.key);
        if (!def || !(def.options || []).some(function (o) { return o.v === t.value; })) return;
        (state.settings[cd.id] = has(state.settings, cd.id) ? state.settings[cd.id] : {})[def.key] = t.value;
        LS.set('cc.settings', state.settings);
        renderAll();
        reopen(cd.id); return;
      }
      if (t.dataset.pick) {
        var pc = cardById(t.dataset.card), pdef = settingDef(pc, t.dataset.pick);
        if (!pdef) return;
        var cs = state.settings[pc.id] = has(state.settings, pc.id) ? state.settings[pc.id] : {};
        var arr = cs[pdef.key] || [];
        if (t.checked) {
          if (arr.length >= Number(pdef.max)) { t.checked = false; alert('最多只能選 ' + Number(pdef.max) + ' 個'); return; }
          arr.push(t.value);
        } else arr = arr.filter(function (x) { return x !== t.value; });
        cs[pdef.key] = arr; LS.set('cc.settings', state.settings);
        renderAll();
        reopen(pc.id);
        return;
      }
    });
  }

  // 重繪後保持該卡的設定區展開
  function reopen(cardId) {
    var again = document.querySelectorAll('#wallet details');
    walletCards(false).forEach(function (c, i) { if (c.id === cardId && again[i]) again[i].open = true; });
  }

  loadData().then(function () {
    bind(); renderAll();
    checkUpdate(false);
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0 && !window.Capacitor) navigator.serviceWorker.register('sw.js').catch(function () {});
  }).catch(function (e) {
    document.querySelector('main').innerHTML = '<div class="panel">資料載入失敗：' + esc(e && e.message) + '</div>';
  });
})();
