// 每月權益變動偵測。
// 做法：抓取 benefits.json 各卡 sources 列出的頁面，只保留與回饋有關的句子，
// 與上月快照比對；另外列出已過期或本月到期的規則。
// 它「不會」自動改寫回饋數字，只負責通知。權益資料要經過人工確認才更新。
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const benefits = JSON.parse(fs.readFileSync(path.join(root, 'app/data/benefits.json'), 'utf8'));
const snapDir = path.join(root, 'snapshots');
fs.mkdirSync(snapDir, { recursive: true });

const KEEP = /%|％|回饋|加碼|上限|點數|折抵|登錄|方案|權益|活動期間|\d{4}\/\d{1,2}\/\d{1,2}/;
const MAX_LINES = 400;

function toLines(html) {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/td)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  const seen = new Set();
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 6 && l.length <= 300 && KEEP.test(l))
    .filter((l) => (seen.has(l) ? false : seen.add(l)))
    .slice(0, MAX_LINES);
}

async function fetchPage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'card-rewards-watch/1.0', 'Accept-Language': 'zh-TW' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(timer); }
}

const slug = (u) => crypto.createHash('sha1').update(u).digest('hex').slice(0, 12);
const report = [];
let count = 0;
const initial = [];

for (const card of benefits.cards) {
  for (const url of card.sources || []) {
    const file = path.join(snapDir, `${card.id}-${slug(url)}.txt`);
    let lines;
    try { lines = toLines(await fetchPage(url)); }
    catch (e) {
      count++;
      report.push(`- ❌ **${card.name}**：無法抓取 ${url}（${e.message}）。可能網站改版或封鎖機器人，請手動檢查。`);
      continue;
    }
    if (!lines.length) {
      report.push(`- ⚠️ **${card.name}**：${url} 沒有抓到回饋相關文字（可能是需要 JavaScript 才會顯示的頁面），此來源無法自動偵測。`);
      count++;
      continue;
    }
    if (!fs.existsSync(file)) {
      initial.push(`${card.name}：${url}`);
    } else {
      const old = fs.readFileSync(file, 'utf8').split('\n');
      const oldSet = new Set(old), newSet = new Set(lines);
      const added = lines.filter((l) => !oldSet.has(l)).slice(0, 12);
      const removed = old.filter((l) => !newSet.has(l)).slice(0, 12);
      if (added.length || removed.length) {
        count++;
        report.push(`### ${card.name}\n來源：${url}\n` +
          (added.length ? '\n**新增或改變的句子**\n' + added.map((l) => `+ ${l}`).join('\n') : '') +
          (removed.length ? '\n\n**消失的句子**\n' + removed.map((l) => `- ${l}`).join('\n') : ''));
      }
    }
    fs.writeFileSync(file, lines.join('\n'));
  }
}

// 已過期或本月到期的規則
const now = new Date();
const ym = now.toISOString().slice(0, 7);
const monthEnd = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0).toISOString().slice(0, 10);
const today = now.toISOString().slice(0, 10);
const expiring = [];
for (const card of benefits.cards) for (const rule of card.rules) {
  if (!rule.validTo) continue;
  if (rule.validTo < today) expiring.push(`- 🔴 ${card.name}「${rule.label}」已於 ${rule.validTo} 到期，引擎已自動停用，請確認有無續期。`);
  else if (rule.validTo <= monthEnd) expiring.push(`- 🟡 ${card.name}「${rule.label}」將於 ${rule.validTo} 到期。`);
}
if (expiring.length) count += expiring.length;

const confirmed = benefits.confirmedMonth;
const owner = process.env.GITHUB_REPOSITORY_OWNER ? `@${process.env.GITHUB_REPOSITORY_OWNER} ` : '';
let body = `${owner}${ym} 權益確認清單。App 目前顯示的資料確認月份為 **${confirmed}**，在你確認前會對自己標示「本月權益尚待確認」。\n\n`;
if (expiring.length) body += `## 到期的規則\n${expiring.join('\n')}\n\n`;
if (report.length) body += `## 官網或參考頁面有變動\n${report.join('\n\n')}\n\n`;
if (initial.length && !report.length && !expiring.length) body += `首次建立快照（共 ${initial.length} 個來源），下個月起才會有比對結果。\n`;
body += `\n---\n**怎麼處理**：回到 Claude 對話，貼上這個 Issue 的連結，請它更新 \`app/data/benefits.json\` 並把 \`confirmedMonth\` 改成 ${ym}。確認後推送，App 會自動下載新版。\n\n注意：偵測只比對頁面文字，無法保證涵蓋所有變動，也可能因為網站小改版而誤報。`;

fs.writeFileSync(path.join(root, 'watch-report.md'), body);
const out = process.env.GITHUB_OUTPUT;
const send = count > 0;
if (out) fs.appendFileSync(out, `report=${send}\ncount=${count}\n`);
console.log(`來源檢查完成：${count} 項需要注意；首次快照 ${initial.length} 個。`);
console.log(body);
