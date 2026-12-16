# 信用卡刷卡回饋權益

搜尋店家、百貨或電商，馬上列出你卡包裡哪張卡回饋最高。Android 用 APK 安裝，資料存在手機本機。

## 專案結構

| 路徑 | 用途 |
|---|---|
| `app/` | 網頁版 App（Capacitor 會把它包成 APK，也能直接當 PWA 開） |
| `app/data/benefits.json` | 各卡權益規則。**每月只需要更新這個檔案** |
| `app/data/merchants.json` | 店家與類別對照表 |
| `app/engine.js` | 回饋計算引擎（瀏覽器與 Node 共用） |
| `scripts/test-engine.mjs` | 引擎自測：`npm test` |
| `scripts/watch-sources.mjs` | 每月偵測各卡來源頁面是否變動 |
| `.github/workflows/` | 打包 APK、發布資料、每月偵測 |

## 本機預覽

```
node scripts/serve.mjs      # 開 http://localhost:5173
node scripts/test-engine.mjs
```

## 第一次上線（需要 GitHub 帳號，repo 要設為 Public，GitHub Pages 才免費）

1. 建立 Public repo，把整個資料夾推上去（分支 `main`）。
2. repo 的 Settings → Pages → Source 選「GitHub Actions」。
3. 到 Actions 手動執行「發布權益資料」，完成後會得到網址 `https://<帳號>.github.io/<repo>/`。
4. 編輯 `app/config.js`，把 `DATA_BASE_URL` 設成 `https://<帳號>.github.io/<repo>/data`，推送。
5. 到 Actions 手動執行「打包 Android APK」，完成後到 repo 的 Releases 頁，用手機下載 `刷卡回饋.apk` 安裝（要允許「安裝未知來源應用程式」）。

之後 App 開啟時會自動下載最新的 `benefits.json`，不必重裝 APK。

## 每月 1 號流程

1. GitHub Actions 在台灣時間 09:00 執行「每月 1 號權益變動偵測」，抓取各卡來源頁面，與上月快照比對，並列出已到期的規則。
2. 有項目需要檢查時，自動開一個 Issue 並 @ 你，GitHub 會寄 Email。
3. 你把 Issue 連結貼給 Claude，確認後更新 `benefits.json`、把 `confirmedMonth` 改成當月，推送。
4. 在你確認之前，App 會顯示黃色提示「本月權益尚待確認」。

偵測只比對頁面文字，不會自動改寫回饋數字。有些銀行頁面要 JavaScript 才會顯示內容，這類來源抓不到內容，網頁側欄、廣告也會造成誤報。

## 資料說明

- 回饋都換算成約當現金 %。LINE POINTS、玉山 e point、小樹點、mo幣、Hami Point 暫以 1 點 = 1 元計。
- 國外消費預設扣除 1.5% 國外交易服務費（熊本熊卡為 0），可在 `benefits.json` 的 `foreignFee` 調整。
- 標示「待核對」（`"check": true`）的規則，是來源不一致或資料不完整的項目。
- 帶有 `validTo` 的規則過期後，引擎會自動停用，不需要手動刪除。
- 通路名單不完整（例如 UniCard 百大特店、CUBE 集精選的部分通路），沒收錄的店家會落在「一般消費」。

## 覆蓋安裝的注意事項

這個專案用 debug 簽章打包，每次雲端建置的簽章不同。覆蓋安裝若失敗，請先在 App「設定 → 匯出」備份，解除安裝後重裝，再「匯入」。只有 App 程式碼更新才需要重裝，權益資料更新不用。
