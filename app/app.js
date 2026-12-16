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

  var PAYMENTS = [['card', '實體刷卡'], ['mobile', '手機感應（Apple／Google／Samsung Pay）'], ['linepay', 'LINE Pay'], ['epay', '其他電子支付（街口／全支付／悠遊付）']];
  var REGIONS = [['auto', '自動判斷'], ['tw', '國內'], ['jp', '日本'], ['kr', '韓國'], ['hkmo', '港澳'], ['us', '美國'], ['other', '其他海外']];
  var CHANNELS = [['auto', '自動判斷'], ['offline', '實體店面'], ['online', '線上／App']];
  var SHORTCUTS = ['pxmart', 'seven', 'family', 'shopee', 'momo', 'costco', 'cpc', 'starbucks', 'skm', 'jp_store'];

  var state = {
    benefits: null, merchants: null, merchantById: {},
    wallet: LS.get('cc.wallet', null),
    settings: LS.get('cc.settings', {}),
    custom: LS.get('cc.custom', []),
    merchantMap: LS.get('cc.merchantMap', {}),
    selected: null, unknownQuery: '',
    filters: { payment: 'card', region: 'auto', channel: 'auto' }
  };

  function todayStr() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ---------- 資料載入 ---------- */
  function newer(a, b) { return (a && a.version || '') >= (b && b.version || '') ? a : b; }

  function indexMerchants() {
    state.merchantById = {};
    state.merchants.merchants.forEach(function (m) { state.merchantById[m.id] = m; });
  }

  function loadData() {
    return Promise.all([
      fetch('data/benefits.json').then(function (r) { return r.json(); }),
      fetch('data/merchants.json').then(function (r) { return r.json(); })
    ]).then(function (res) {
      var cached = LS.get('cc.remote', null);
      state.benefits = cached ? newer(res[0], cached.benefits) : res[0];
      state.merchants = (cached && cached.benefits === state.benefits && cached.merchants) ? cached.merchants : res[1];
      indexMerchants();
      ensureWallet();
    });
  }

  function checkUpdate(manual) {
    var base = (window.APP_CONFIG && window.APP_CONFIG.DATA_BASE_URL || '').replace(/\/$/, '');
    var msg = $('#update-msg');
    if (!base) { if (manual) msg.textContent = '尚未設定更新網址，目前使用 App 內建的權益資料。'; return Promise.resolve(); }
    if (manual) msg.textContent = '檢查中…';
    return Promise.all([
      fetch(base + '/benefits.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }),
      fetch(base + '/merchants.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); })
    ]).then(function (res) {
      if ((res[0].version || '') > (state.benefits.version || '')) {
        LS.set('cc.remote', { benefits: res[0], merchants: res[1], fetchedAt: Date.now() });
        state.benefits = res[0]; state.merchants = res[1]; indexMerchants(); ensureWallet();
        if (manual) msg.textContent = '已更新到 ' + res[0].updatedAt + ' 版。';
      } else if (manual) msg.textContent = '目前已是最新版（' + state.benefits.updatedAt + '）。';
      renderAll();
    }).catch(function () { if (manual) msg.textContent = '無法連線，繼續使用目前的資料。'; });
  }

  /* ---------- 卡包 ---------- */
  function allCards() { return state.benefits.cards.concat(state.custom); }
  function cardById(id) { return allCards().filter(function (c) { return c.id === id; })[0]; }

  function ensureWallet() {
    if (!state.wallet) state.wallet = { ids: state.benefits.cards.map(function (c) { return c.id; }), off: {} };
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

  function onInput() {
    var q = $('#q').value.trim();
    var box = $('#suggest');
    if (!q) { box.hidden = true; return; }
    var list = E.searchMerchants(allMerchants(), q, 7);
    var html = list.map(function (m) {
      return '<button data-id="' + esc(m.id) + '"><span>' + esc(m.n) + '</span><small>' + esc(state.merchants.categories[m.c] || '') + '</small></button>';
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

  function fmtRate(n) { return (Math.round(n * 100) / 100) + '%'; }

  function renderResult() {
    var box = $('#result');
    if (state.unknownQuery) {
      var opts = Object.keys(state.merchants.categories).map(function (k) {
        return '<option value="' + k + '">' + esc(state.merchants.categories[k]) + '</option>';
      }).join('');
      box.innerHTML = '<div class="panel"><strong>找不到「' + esc(state.unknownQuery) + '」</strong>' +
        '<p class="muted">請指定它屬於哪一類，App 會記住，下次直接可查。</p>' +
        '<label>店家類別<select id="cat-pick">' + opts + '</select></label>' +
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
    var html = '<div class="merchant-head"><h2>' + esc(m.n) + '</h2><span class="muted">' + esc(state.merchants.categories[m.c] || '') +
      '・' + esc(PAYMENTS.filter(function (p) { return p[0] === ctx.payment; })[0][1].split('（')[0]) + '</span>' +
      (m.note ? '<div class="muted">' + esc(m.note) + '</div>' : '') + '</div>';
    ranked.forEach(function (r, i) {
      var c = r.card, best = i === 0;
      var badges = '';
      if (r.fee) badges += '<span class="badge">已扣國外手續費 ' + fmtRate(r.fee) + '</span>';
      if (r.maxRate) badges += '<span class="badge">活動最高 ' + fmtRate(r.maxRate) + '</span>';
      if (r.validTo) badges += '<span class="badge">活動至 ' + esc(r.validTo) + '</span>';
      if (r.cap) badges += '<span class="badge">' + esc(r.cap) + '</span>';
      if (r.check) badges += '<span class="badge warn">⚠ 待核對</span>';
      var body;
      if (r.noData) body = '<div class="raw">此卡在這個通路沒有收錄優惠，也沒有一般消費資料。</div>';
      else body = '<div class="rate">' + fmtRate(r.net) + '<small>' + (r.fee ? '淨回饋' : '約當現金') + '</small></div>' +
        '<div class="raw">' + esc(r.raw) + (r.label ? '・' + esc(r.label) : '') + '</div>' +
        (r.condition ? '<div class="cond">' + esc(r.condition) + '</div>' : '');
      html += '<div class="rcard' + (best ? ' best' : '') + '" style="--c:' + esc(c.color) + '">' +
        '<div class="name">' + esc(c.name) + (best && !r.noData ? '<span class="crown">最划算</span>' : '') + '</div>' +
        '<div class="bank">' + esc(c.bank) + '</div>' + body + '<div class="badges">' + badges + '</div></div>';
    });
    box.innerHTML = html;
  }

  /* ---------- 卡包頁 ---------- */
  function renderWallet() {
    var html = '';
    walletCards(false).forEach(function (c) {
      var off = !!state.wallet.off[c.id];
      var s = E.mergedSettings(c, state.settings[c.id]);
      var body = '';
      (c.settings || []).forEach(function (st) {
        if (st.visibleIf && st.visibleIf.in.indexOf(s[st.visibleIf.key]) < 0) return;
        if (st.type === 'select') {
          body += '<label>' + esc(st.label) + '<select data-card="' + esc(c.id) + '" data-key="' + esc(st.key) + '">' +
            st.options.map(function (o) { return '<option value="' + esc(o.v) + '"' + (s[st.key] === o.v ? ' selected' : '') + '>' + esc(o.l) + '</option>'; }).join('') +
            '</select></label>';
        } else if (st.type === 'merchants') {
          var items = state.benefits.lists[st.list].map(function (id) { return { id: id, n: (state.merchantById[id] || {}).n || id }; }).concat(st.extras || []);
          body += '<label>' + esc(st.label) + '（最多 ' + st.max + ' 個，已選 ' + (s[st.key] || []).length + '）</label><div class="picks">' +
            items.map(function (it) {
              return '<label><input type="checkbox" data-card="' + esc(c.id) + '" data-pick="' + esc(st.key) + '" data-max="' + st.max + '" value="' + esc(it.id) + '"' +
                ((s[st.key] || []).indexOf(it.id) >= 0 ? ' checked' : '') + '>' + esc(it.n) + '</label>';
            }).join('') + '</div>';
        }
      });
      if (c.rules && !c.custom) body += '<p class="muted">共 ' + c.rules.length + ' 條回饋規則。國外交易手續費預設 ' + (c.foreignFee || 0) + '%。</p>';
      var src = (c.sources || []).map(function (u, i) { return '<a href="' + esc(u) + '" target="_blank" rel="noopener">來源 ' + (i + 1) + '</a>'; }).join('　');
      if (src) body += '<p class="muted">資料來源：' + src + '</p>';
      body += '<div class="btns"><button class="btn danger" data-remove="' + esc(c.id) + '">' + (c.custom ? '刪除這張卡' : '從卡包移除') + '</button></div>';
      html += '<div class="wcard' + (off ? ' off' : '') + '" style="--c:' + esc(c.color) + '"><div class="whead">' +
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
        return '<div class="wcard" style="--c:' + esc(c.color) + '"><div class="whead"><div class="t"><b>' + esc(c.name) + '</b><span>' + esc(c.bank) +
          '</span></div><button class="btn primary" data-add="' + esc(c.id) + '">加入</button></div></div>';
      }).join('');
    } else html += '<p class="muted">內建卡片都已在卡包中。</p>';
    html += '<div class="btns"><button class="btn" id="custom-open">自訂卡片（自己填回饋）</button><button class="btn" data-close="1">關閉</button></div>';
    openModal(html);
  }

  var customRows = 1;
  function openCustom() {
    var cats = Object.keys(state.merchants.categories).map(function (k) { return '<option value="' + k + '">' + esc(state.merchants.categories[k]) + '</option>'; }).join('');
    var rows = '';
    for (var i = 0; i < customRows; i++) {
      rows += '<div class="rulerow"><select class="r-cat">' + cats + '</select><input class="r-rate" type="number" step="0.1" min="0" placeholder="回饋 %">' +
        '<input class="note r-note" type="text" placeholder="備註（例如：需登錄、每月上限）"></div>';
    }
    openModal('<h3>自訂卡片</h3>' +
      '<label>卡片名稱<input type="text" id="c-name" placeholder="例如：台新 @GoGo 卡"></label>' +
      '<label>發卡銀行<input type="text" id="c-bank" placeholder="例如：台新銀行"></label>' +
      '<label>代表色<input type="color" id="c-color" value="#6c5ce7" style="height:42px;padding:2px"></label>' +
      '<label>一般消費回饋 %<input type="number" id="c-base" step="0.1" min="0" value="1"></label>' +
      '<label>國外交易手續費 %（沒有就填 0）<input type="number" id="c-fee" step="0.1" min="0" value="1.5"></label>' +
      '<p class="muted" style="margin-bottom:0">各類別的加碼回饋：</p>' + rows +
      '<div class="btns"><button class="btn" id="c-addrow">＋ 再加一列</button></div>' +
      '<div class="btns"><button class="btn primary" id="c-save">儲存</button><button class="btn" data-close="1">取消</button></div>');
  }

  function saveCustom() {
    var name = $('#c-name').value.trim();
    if (!name) { alert('請輸入卡片名稱'); return; }
    var rules = [];
    document.querySelectorAll('.rulerow').forEach(function (row) {
      var rate = row.querySelector('.r-rate').value;
      if (rate !== '') rules.push({ category: row.querySelector('.r-cat').value, rate: rate, note: row.querySelector('.r-note').value.trim() });
    });
    var card = E.buildCustomCard({
      id: 'custom_' + Date.now(), name: name, bank: $('#c-bank').value.trim(), color: $('#c-color').value,
      baseRate: $('#c-base').value, foreignFee: $('#c-fee').value, rules: rules
    });
    state.custom.push(card); LS.set('cc.custom', state.custom);
    state.wallet.ids.push(card.id); saveWallet();
    customRows = 1; closeModal(); renderAll();
  }

  /* ---------- 設定頁 ---------- */
  function renderSettings() {
    var b = state.benefits, cur = todayStr().slice(0, 7);
    $('#data-info').innerHTML = '<div class="row-between"><span>權益資料版本</span><b>' + esc(b.version) + '</b></div>' +
      '<div class="row-between"><span>資料整理日期</span><b>' + esc(b.updatedAt) + '</b></div>' +
      '<div class="row-between"><span>最近確認月份</span><b>' + esc(b.confirmedMonth) + (b.confirmedMonth < cur ? '（待確認）' : '') + '</b></div>' +
      '<p class="muted">' + esc(b.disclaimer || '') + '</p>';
    $('#assump').textContent = b.assumptions || '';
  }

  function renderBanner() {
    var cur = todayStr().slice(0, 7);
    var c = state.benefits.confirmedMonth;
    $('#banner').innerHTML = c < cur
      ? '<div class="warn">⚠ 本月（' + cur + '）權益尚待確認。目前顯示的是 ' + esc(c) + ' 的資料，回饋可能已變動，刷卡前請再核對。</div>' : '';
  }

  /* ---------- 匯出入 ---------- */
  function doExport() {
    var data = JSON.stringify({ app: 'card-rewards', v: 1, wallet: state.wallet, settings: state.settings, custom: state.custom, merchantMap: state.merchantMap }, null, 1);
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
      if (d.app !== 'card-rewards') throw new Error('不是本 App 的備份');
      state.wallet = d.wallet; state.settings = d.settings || {}; state.custom = d.custom || []; state.merchantMap = d.merchantMap || {};
      LS.set('cc.settings', state.settings); LS.set('cc.custom', state.custom); LS.set('cc.merchantMap', state.merchantMap);
      ensureWallet(); closeModal(); renderAll();
    } catch (e) { $('#im-msg').textContent = '匯入失敗：' + e.message; }
  }

  /* ---------- 事件 ---------- */
  function renderAll() { renderBanner(); renderChips(); renderResult(); renderWallet(); renderSettings(); }

  function renderChips() {
    $('#chips').innerHTML = SHORTCUTS.map(function (id) {
      var m = state.merchantById[id]; return m ? '<button data-id="' + id + '">' + esc(m.n.replace(/（.*/, '').replace('福利中心', '').replace('便利商店', '')) + '</button>' : '';
    }).join('');
  }

  function fillSelect(sel, opts, val) {
    $(sel).innerHTML = opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('');
  }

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
        var cat = $('#cat-pick').value, name = state.unknownQuery;
        state.merchantMap[norm(name)] = { name: name, cat: cat }; LS.set('cc.merchantMap', state.merchantMap);
        state.selected = { id: 'custom:' + norm(name), n: name, a: [], c: cat, custom: true }; state.unknownQuery = '';
        renderResult(); return;
      }
      if (t.dataset.add) { state.wallet.ids.push(t.dataset.add); saveWallet(); openAddCard(); renderAll(); return; }
      if (t.dataset.close) { closeModal(); return; }
      if (t.id === 'custom-open') { customRows = 1; openCustom(); return; }
      if (t.id === 'c-addrow') {
        var keep = { n: $('#c-name').value, b: $('#c-bank').value, c: $('#c-color').value, base: $('#c-base').value, fee: $('#c-fee').value };
        customRows++; openCustom();
        $('#c-name').value = keep.n; $('#c-bank').value = keep.b; $('#c-color').value = keep.c; $('#c-base').value = keep.base; $('#c-fee').value = keep.fee; return;
      }
      if (t.id === 'c-save') { saveCustom(); return; }
      if (t.dataset.remove) {
        var card = cardById(t.dataset.remove);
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
      if (t.dataset.toggle) { state.wallet.off[t.dataset.toggle] = !t.checked; saveWallet(); renderAll(); return; }
      if (t.dataset.card && t.dataset.key) {
        (state.settings[t.dataset.card] = state.settings[t.dataset.card] || {})[t.dataset.key] = t.value;
        LS.set('cc.settings', state.settings); renderAll(); return;
      }
      if (t.dataset.pick) {
        var cs = state.settings[t.dataset.card] = state.settings[t.dataset.card] || {};
        var arr = cs[t.dataset.pick] || [];
        if (t.checked) {
          if (arr.length >= Number(t.dataset.max)) { t.checked = false; alert('最多只能選 ' + t.dataset.max + ' 個'); return; }
          arr.push(t.value);
        } else arr = arr.filter(function (x) { return x !== t.value; });
        cs[t.dataset.pick] = arr; LS.set('cc.settings', state.settings);
        var det = t.closest('details'); renderAll();
        var again = document.querySelectorAll('#wallet details'); // 保持展開
        walletCards(false).forEach(function (c, i) { if (c.id === t.dataset.card && again[i]) again[i].open = true; });
        return;
      }
    });
  }

  loadData().then(function () {
    bind(); renderAll();
    checkUpdate(false);
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0 && !window.Capacitor) navigator.serviceWorker.register('sw.js').catch(function () {});
  }).catch(function (e) {
    document.querySelector('main').innerHTML = '<div class="panel">資料載入失敗：' + esc(e && e.message) + '</div>';
  });
})();
