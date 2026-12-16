// 引擎自測：node scripts/test-engine.mjs
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const Engine = require('../app/engine.js');
const data = JSON.parse(fs.readFileSync(new URL('../app/data/v2/benefits.json', import.meta.url)));
const mer = JSON.parse(fs.readFileSync(new URL('../app/data/v2/merchants.json', import.meta.url)));
const byId = Object.fromEntries(mer.merchants.map(m => [m.id, m]));
const online = new Set(mer.onlineCategories);
// 預設卡包：只含 defaultInWallet 不為 false 的 9 張卡
const WALLET = data.cards.filter(c => c.defaultInWallet !== false);
const card = id => data.cards.find(c => c.id === id);

function ctxFor(id, over = {}) {
  const m = byId[id];
  if (!m) throw new Error('沒有店家 ' + id);
  return Object.assign({
    merchant: m, category: m.c, region: m.r || 'tw',
    payment: 'card', channel: m.ch || (online.has(m.c) ? 'online' : 'offline')
  }, over);
}
let fail = 0, total = 0;
function expect(name, got, want) {
  total++;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
}
const TODAY = '2026-12-16';
function top(id, over, settings, cards, today) {
  return Engine.rank(cards || WALLET, ctxFor(id, over), settings || {}, data.lists, today || TODAY);
}
const of = (r, id) => r.find(x => x.card.id === id);

/* ---- 原有案例 ---- */
let r = top('shopee');
expect('蝦皮：第一名應為 UniCard 3%', [r[0].card.id, r[0].rate], ['unicard', 3]);
r = top('shopee', {}, { cube: { level: '3' } });
expect('蝦皮：Cube Level3 3.3% 勝過 UniCard', [r[0].card.id, r[0].rate], ['cube', 3.3]);
r = top('pxmart');
expect('全聯：Cube 集精選 2%', [r[0].card.id, r[0].rate], ['cube', 2]);
expect('全聯：UniCard 不列一般消費 0%', of(r, 'unicard').rate, 0);
r = top('seven');
expect('7-11：Cube 2%', [r[0].card.id, r[0].rate], ['cube', 2]);
r = top('costco');
expect('好市多店內：富邦好市多卡 2%', [r[0].card.id, r[0].rate], ['fubon_costco', 2]);
r = top('momo');
expect('momo：最高 3%', r[0].rate, 3);
r = top('jp_drug');
expect('日本藥妝：熊本熊 8.5%（淨 7%）', [r[0].card.id, r[0].rate, r[0].net], ['kumamon', 8.5, 7]);
r = top('jp_store');
expect('日本一般實體（12/31 前）：LINE Pay 卡登錄加碼 5% 淨值最高', r[0].card.id, 'ctbc_linepay');
r = top('jp_store', {}, {}, null, '2027-01-02');
expect('日本一般實體（2027 後）：LINE Pay 卡 2.8% 最高', r[0].card.id, 'ctbc_linepay');
r = top('cpc');
expect('中油：UniCard 百大 3% 最高，Cube 集精選 2% 次之', [r[0].card.id, r[1].card.id], ['unicard', 'cube']);
r = top('netflix');
expect('Netflix：Ubear 10%', [r[0].card.id, r[0].rate], ['ubear', 10]);
r = top('general');
expect('一般消費：1% 的卡排前面', r[0].rate, 1);
r = top('shopee', { payment: 'linepay' });
expect('蝦皮用 LINE Pay：UniCard 行動支付 3%', of(r, 'unicard').rate, 3);
r = top('pxmart', { payment: 'allpay' });
expect('全聯用全支付：Cube 全支付 2%', of(r, 'cube').rate, 2);
r = top('seven', {}, { unicard: { plan: 'any', picks: ['seven'] } });
expect('任意選指定 7-11 但不在百大名單：仍為 0%', of(r, 'unicard').rate, 0);
r = top('shopee', {}, { unicard: { plan: 'any', picks: ['shopee'] } });
expect('任意選指定蝦皮：3.5%', of(r, 'unicard').rate, 3.5);
r = top('shopee', {}, { unicard: { plan: 'any', picks: [] } });
expect('任意選沒指定蝦皮：只剩 1%', of(r, 'unicard').rate, 1);
r = top('shopee', {}, { unicard: { plan: 'up' } });
expect('UP 選蝦皮 4.5%', of(r, 'unicard').rate, 4.5);
r = top('shopee', {}, { cube: { fixed: 'yes' } });
expect('Cube 固定回饋：蝦皮只剩 1.2%', of(r, 'cube').rate, 1.2);
r = top('jp_store', {}, {}, null, '2027-01-02');
expect('2027 年過期規則停用：熊本熊日本回到一般 0.5%', of(r, 'kumamon').rate, 0.5);
r = top('jp_store', { payment: 'linepay' });
expect('日本用 LINE Pay 付款：不吃實體刷卡加碼', of(r, 'ctbc_linepay').rate, 1);
expect('搜尋「蝦」找到蝦皮', Engine.searchMerchants(mer.merchants, '蝦')[0].id, 'shopee');
expect('搜尋 7-11', Engine.searchMerchants(mer.merchants, '7-11')[0].id, 'seven');

/* ---- RC-01 非一般消費排除 ---- */
r = top('seven');
expect('RC-01 7-11：中信 LINE Pay 卡 0%', of(r, 'ctbc_linepay').rate, 0);
expect('RC-01 7-11：富邦 momo 卡 0%', of(r, 'fubon_momo').rate, 0);
expect('RC-01 7-11：熊本熊 0%', of(r, 'kumamon').rate, 0);
r = top('seven', {}, { cube: { fixed: 'yes' } });
expect('RC-01 7-11：CUBE 固定回饋不突破排除', of(r, 'cube').rate, 0);
r = top('seven', { payment: 'linepay' });
expect('RC-01 7-11 用 LINE Pay：UniCard 行動支付不突破排除', of(r, 'unicard').rate, 0);
r = top('pxmart', { payment: 'epay' });
expect('RC-01 全聯用街口：UniCard 行動支付不突破排除', of(r, 'unicard').rate, 0);
expect('RC-01 全聯用街口：Ubear 行動支付不突破排除', of(r, 'ubear').rate, 0);
r = top('family');
expect('RC-01 全家：CUBE 集精選明確點名可突破', of(r, 'cube').rate, 2);
r = top('rtmart');
expect('RC-01 大潤發：中信卡不列一般消費', of(r, 'ctbc_cht').rate, 0);

/* ---- RC-02 特店收單限制 ---- */
r = top('costco');
expect('RC-02 好市多：其他卡標示不收', r.filter(x => x.notAccepted).length, WALLET.length - 1);
expect('RC-02 好市多：不收的卡排在最後', r[r.length - 1].notAccepted, true);
r = top('costco', { payment: 'linepay' });
expect('RC-02 好市多用 LINE Pay：好市多卡也不支援', of(r, 'fubon_costco').notAccepted, true);
r = top('costco_gas');
expect('RC-02 好市多加油站：好市多卡 3%', [r[0].card.id, r[0].rate], ['fubon_costco', 3]);

/* ---- RC-03 付款方式 ---- */
r = top('starbucks', { payment: 'linepay' });
expect('RC-03 星巴克用 LINE Pay：中信 LINE Pay 卡加碼仍有效', of(r, 'ctbc_linepay').rate, 4);
r = top('shopee', { payment: 'linepay' });
expect('RC-03 蝦皮用 LINE Pay：Ubear 網路加碼 3%', of(r, 'ubear').rate, 3);
r = top('pxmart', { payment: 'epay' });
expect('RC-03 全聯用街口：不觸發 CUBE 全支付', of(r, 'cube').rate, 0);
r = top('jp_store', { payment: 'paypay' });
expect('RC-03 日本 PayPay：熊本熊 3.5% 且免手續費', [of(r, 'kumamon').rate, of(r, 'kumamon').net], [3.5, 3.5]);
const cc = Engine.buildCustomCard({ id: 'x', name: '測試', baseRate: 1, payments: ['linepay'], rules: [{ category: 'dining', rate: 5 }] });
r = top('starbucks', { payment: 'linepay' }, {}, [cc]);
expect('RC-03 自訂卡勾選 LINE Pay：加碼有效', r[0].rate, 5);
r = Engine.rank([cc], ctxFor('seven'), {}, data.lists, TODAY);
expect('自訂卡預設超商不列一般消費', r[0].rate, 0);
const cc2 = Engine.buildCustomCard({ id: 'y', name: 'y', baseRate: 1, excludeNonGeneral: false });
expect('自訂卡取消排除時超商 1%', Engine.rank([cc2], ctxFor('seven'), {}, data.lists, TODAY)[0].rate, 1);
r = top('starbucks', { payment: 'card' }, {}, [cc]);
expect('RC-03 自訂卡未勾實體刷卡：只剩一般 1%', r[0].rate, 1);

/* ---- RC-04 境外收單 ---- */
r = top('chatgpt');
expect('RC-04 ChatGPT：扣 1.5% 國外手續費', of(r, 'ctbc_linepay').fee, 1.5);
expect('RC-04 ChatGPT：中華電信卡海外 2%', of(r, 'ctbc_cht').rate, 2);
r = top('booking');
expect('RC-04 Booking：視為線上，不觸發海外實體加碼', of(r, 'ctbc_linepay').rate, 1);

/* ---- RC-05 排序 ---- */
r = top('jp_store');
const cpc = of(r, 'ctbc_cpc');
expect('RC-05 中油卡海外無資料：不顯示負值', [cpc.noData || cpc.rate === 0.26, cpc.net === null || cpc.net > -1.5], [true, true]);
r = top('general', {}, {}, [card('ctbc_cpc'), { id: 'z', name: 'z', bank: 'z', rules: [{ id: 'b', base: true, rate: 0 }] }]);
expect('RC-05 明確 0% 排在查無資料前', r.map(x => x.card.id), ['ctbc_cpc', 'z']);
r = top('jp_store', {}, {}, [{ id: 'nd', name: 'nd', bank: 'nd', foreignFee: 1.5, rules: [] }, { id: 'z', name: 'z', bank: 'z', foreignFee: 1.5, rules: [{ id: 'b', base: true, rate: 0 }] }]);
expect('RC-05 海外：明確 0% 在前、查無資料在後', [r[0].card.id, r[1].noData, r[1].net], ['z', true, null]);

/* ---- RC-06~09 資料更正 ---- */
expect('RC-06 熊本熊國外手續費 1.5%', card('kumamon').foreignFee, 1.5);
r = top('general');
expect('RC-06 熊本熊國內一般 0.5%', of(r, 'kumamon').rate, 0.5);
r = top('shopee', {}, { unicard: { plan: 'simple', picks: ['shopee'] } });
expect('RC-07 切回簡單選後殘留的任意選不生效', of(r, 'unicard').rate, 3);
r = top('eu_store');
expect('RC-07 歐洲實體：UniCard 0%', of(r, 'unicard').rate, 0);
expect('RC-07 歐洲實體：LINE Pay 卡仍有海外 2.8%', of(r, 'ctbc_linepay').rate, 2.8);
r = top('ubereats');
expect('RC-08 Uber Eats：Ubear 網路消費 3%', of(r, 'ubear').rate, 3);
r = top('pxmart', {}, { cube: { switchMode: 'locked', lockedPlan: 'select' } });
expect('RC-09 CUBE 鎖定集精選：全聯 2%', of(r, 'cube').rate, 2);
r = top('shopee', {}, { cube: { switchMode: 'locked', lockedPlan: 'select' } });
expect('RC-09 CUBE 鎖定集精選：蝦皮只剩 0.3%', of(r, 'cube').rate, 0.3);
r = top('shopee', {}, { cube: { switchMode: 'locked', lockedPlan: 'play' } });
expect('RC-09 CUBE 鎖定玩數位：蝦皮 2%', of(r, 'cube').rate, 2);
r = top('skm');
expect('RC-09 CUBE 樂饗購改用百貨清單', of(r, 'cube').rate, 2);
r = top('cpc');
expect('RC-09 中油卡：直營站 1.3%', of(r, 'ctbc_cpc').rate, 1.3);
r = top('general');
expect('RC-09 中油卡：店外一般 0.26%', of(r, 'ctbc_cpc').rate, 0.26);
r = top('general', {}, {}, null, '2027-06-01');
expect('RC-09 好市多卡 2027 年中仍為 1%', of(r, 'fubon_costco').rate, 1);

/* ---- RC-11 通用卡片庫 ---- */
expect('RC-11 新增 5 張熱門卡且預設不入卡包', data.cards.filter(c => c.defaultInWallet === false).length, 5);
expect('RC-11 原 9 張預設入卡包', WALLET.length, 9);

/* ---- RC-13 版本比較 ---- */
expect('RC-13 2026-12-16.10 > 2026-12-16.2', Engine.compareVersion('2026-12-16.10', '2026-12-16.2'), 1);
expect('RC-13 相同版本', Engine.compareVersion('2026-12-16.2', '2026-12-16.2'), 0);
expect('RC-13 merchants.json 有版本號', typeof mer.version, 'string');

/* ---- RC-20 原型鍵名 ---- */
const tricky = { id: 't', name: 't', bank: 't', settings: [], rules: [{ id: 'b', base: true, rate: { key: 'k', values: { 'default': 1 } } }] };
r = top('general', {}, { t: { k: 'toString' } }, [tricky]);
expect('RC-20 設定值為 toString 時不讀到原型', r[0].rate, 1);

/* ---- 新舊格式相容 ---- */
const legacy = JSON.parse(fs.readFileSync(new URL('../app/data/benefits.json', import.meta.url)));
expect('相容：新格式資料標示 schema 2', [data.schema, mer.schema], [2, 2]);
expect('相容：舊版 App 讀的 data/benefits.json 沒有新格式欄位', JSON.stringify(legacy).match(/"(foreign|exclude|anyOf|schema|defaultInWallet|bypassExclude|noForeignFee)"/), null);

/* ---- 二次複審 RR-01～RR-03 ---- */
const San = require('../app/sanitize.js');
const sb = San.benefits(data), sm = San.merchants(mer);
const sb2 = San.benefits(JSON.parse(JSON.stringify(sb))), sm2 = San.merchants(JSON.parse(JSON.stringify(sm)));
expect('RR-01 清洗後保留 schema', [sb.schema, sm.schema], [2, 2]);
expect('RR-01 清洗結果再清洗一次仍相同（冪等）', [JSON.stringify(sb2) === JSON.stringify(sb), JSON.stringify(sm2) === JSON.stringify(sm)], [true, true]);
let threw = false; try { San.benefits(Object.assign({}, data, { schema: 1 })); } catch (e) { threw = true; }
expect('RR-01 格式版本不符時拒收', threw, true);
const cvs = Engine.buildCustomCard({ id: 'z', name: 'z', baseRate: 1, rules: [{ category: 'convenience', rate: 5 }] });
expect('RR-02 自訂卡填了超商加碼，7-11 拿到 5%', Engine.rank([cvs], ctxFor('seven'), {}, data.lists, TODAY)[0].rate, 5);
expect('RR-02 自訂卡在全聯仍排除為 0%', Engine.rank([cvs], ctxFor('pxmart'), {}, data.lists, TODAY)[0].rate, 0);
expect('RR-02 匯入的自訂卡經清洗後仍保留超商加碼', Engine.rank(San.custom([cvs]), ctxFor('seven'), {}, data.lists, TODAY)[0].rate, 5);
const evil = JSON.parse(JSON.stringify(data)); evil.cards.find(c => c.id === 'ctbc_cht').rules.find(r => !r.base).bypassExclude = true;
expect('RR-02 內建或遠端資料不能用 bypassExclude', San.benefits(evil).cards.find(c => c.id === 'ctbc_cht').rules.every(r => r.bypassExclude === false), true);
expect('RR-03 舊格式與新格式卡片清單相同', legacy.cards.map(c => c.id).sort(), data.cards.map(c => c.id).sort());
const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
expect('RR-03 README 不寫出哪幾張是使用者持有的卡', /你的\s*9\s*張卡|9 張個人/.test(readme), false);

/* ---- 資料完整性 ---- */
const ids = new Set(mer.merchants.map(m => m.id));
const missing = [];
data.cards.forEach(c => (c.rules || []).forEach(rule => ((rule.match || {}).merchants || []).forEach(id => { if (!ids.has(id)) missing.push(c.id + ':' + id); })));
Object.entries(data.lists).forEach(([k, arr]) => arr.forEach(id => { if (!ids.has(id)) missing.push('list ' + k + ':' + id); }));
expect('規則與清單引用的店家都存在', missing, []);
expect('卡片代表色皆為 #rrggbb', data.cards.filter(c => !/^#[0-9a-fA-F]{6}$/.test(c.color)).map(c => c.id), []);

console.log(fail ? `\n${fail}/${total} 項失敗` : `\n全部通過（${total} 項）`);
process.exit(fail ? 1 : 0);
