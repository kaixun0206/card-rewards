// 引擎自測：node scripts/test-engine.mjs
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const Engine = require('../app/engine.js');
const data = JSON.parse(fs.readFileSync(new URL('../app/data/benefits.json', import.meta.url)));
const mer = JSON.parse(fs.readFileSync(new URL('../app/data/merchants.json', import.meta.url)));
const byId = Object.fromEntries(mer.merchants.map(m => [m.id, m]));
const online = new Set(mer.onlineCategories);

function ctxFor(id, over = {}) {
  const m = byId[id];
  return Object.assign({
    merchant: m, category: m.c, region: m.r || 'tw',
    payment: 'card', channel: m.ch || (online.has(m.c) ? 'online' : 'offline')
  }, over);
}
let fail = 0;
function expect(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fail++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
}
const TODAY = '2026-12-16';
function top(id, over, settings) {
  const r = Engine.rank(data.cards, ctxFor(id, over), settings || {}, data.lists, TODAY);
  return r;
}
let r = top('shopee');
expect('蝦皮：第一名應為 UniCard 3%', [r[0].card.id, r[0].rate], ['unicard', 3]);
r = top('shopee', {}, { cube: { level: '3' } });
expect('蝦皮：Cube Level3 3.3% 勝過 UniCard', [r[0].card.id, r[0].rate], ['cube', 3.3]);
r = top('pxmart');
expect('全聯：Cube 集精選 2%', [r[0].card.id, r[0].rate], ['cube', 2]);
r = top('pxmart');
const uni = r.find(x => x.card.id === 'unicard');
expect('全聯：UniCard 不列一般消費 0%', uni.rate, 0);
r = top('seven');
expect('7-11：Cube 2%', [r[0].card.id, r[0].rate], ['cube', 2]);
r = top('costco');
expect('好市多店內：富邦好市多卡 2%', [r[0].card.id, r[0].rate], ['fubon_costco', 2]);
r = top('momo');
expect('momo：UniCard 3% 與 momo 卡 3% 並列時依卡包順序', r[0].rate, 3);
r = top('jp_drug');
expect('日本藥妝：熊本熊 8.5%', [r[0].card.id, r[0].rate], ['kumamon', 8.5]);
r = top('jp_store');
expect('日本一般實體（12/31 前）：LINE Pay 卡登錄加碼 5% 淨值最高', r[0].card.id, 'ctbc_linepay');
r = Engine.rank(data.cards, ctxFor('jp_store'), {}, data.lists, '2027-01-02');
expect('日本一般實體（2027 後）：熊本熊 1% 與 LINE Pay 2.8% 比較', r[0].card.id, 'ctbc_linepay');
r = top('cpc');
expect('中油：UniCard 百大 3% 最高，Cube 集精選 2% 次之', [r[0].card.id, r[1].card.id], ['unicard', 'cube']);
r = top('netflix');
expect('Netflix：Ubear 10%', [r[0].card.id, r[0].rate], ['ubear', 10]);
r = top('general');
expect('一般消費：1% 的卡排前面', r[0].rate, 1);
r = top('shopee', { payment: 'linepay' });
expect('蝦皮用 LINE Pay：UniCard 以行動支付 3%', [r[0].card.id, r[0].rate], ['unicard', 3]);
r = top('pxmart', { payment: 'epay' });
expect('全聯用全支付：Cube 全支付 2%', r.find(x => x.card.id === 'cube').rate, 2);
r = top('seven', {}, { unicard: { plan: 'any', picks: ['seven'] } });
expect('任意選指定 7-11 但不在百大名單：仍為一般消費 0%', r.find(x => x.card.id === 'unicard').rate, 0);
r = top('shopee', {}, { unicard: { plan: 'any', picks: ['shopee'] } });
expect('任意選指定蝦皮：3.5%', r.find(x => x.card.id === 'unicard').rate, 3.5);
r = top('shopee', {}, { unicard: { plan: 'any', picks: [] } });
expect('任意選沒指定蝦皮：只剩 1%', r.find(x => x.card.id === 'unicard').rate, 1);
r = top('shopee', {}, { unicard: { plan: 'up' } });
expect('UP 選蝦皮 4.5%', r.find(x => x.card.id === 'unicard').rate, 4.5);
r = top('shopee', {}, { cube: { fixed: 'yes' } });
expect('Cube 固定回饋：蝦皮只剩 1.2%', r.find(x => x.card.id === 'cube').rate, 1.2);
r = Engine.rank(data.cards, ctxFor('jp_store'), {}, data.lists, '2027-01-02');
expect('2027 年過期規則停用：熊本熊日本回到 1%', r.find(x => x.card.id === 'kumamon').rate, 1);
r = top('jp_store', { payment: 'linepay' });
expect('日本用 LINE Pay 付款：不吃實體刷卡加碼', r.find(x => x.card.id === 'ctbc_linepay').rate, 1);
const s = Engine.searchMerchants(mer.merchants, '蝦');
expect('搜尋「蝦」找到蝦皮', s[0].id, 'shopee');
const s2 = Engine.searchMerchants(mer.merchants, '7-11');
expect('搜尋 7-11', s2[0].id, 'seven');
console.log(fail ? `\n${fail} 項失敗` : '\n全部通過');
process.exit(fail ? 1 : 0);
