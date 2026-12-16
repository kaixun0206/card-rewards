# 信用卡刷卡回饋權益

搜尋店家、百貨或電商，馬上列出你卡包裡哪張卡回饋最高。Android 用 APK 安裝，資料存在手機本機。

## 專案結構

| 路徑 | 用途 |
|---|---|
| `app/` | 網頁版 App（Capacitor 會把它包成 APK，也能直接當 PWA 開） |
| `app/data/v2/benefits.json` | 各卡權益規則（格式版本 2）。**每月只需要更新這個檔案** |
| `app/data/v2/merchants.json` | 店家與類別對照表 |
| `app/data/benefits.json`、`merchants.json` | 舊格式，只留給舊版 APK 讀取，不再更新 |
| `app/engine.js` | 回饋計算引擎（瀏覽器與 Node 共用） |
| `scripts/test-engine.mjs` | 引擎自測：`npm test` |
| `scripts/watch-sources.mjs` | 每月偵測各卡來源頁面是否變動 |
| `.github/workflows/` | 打包 APK、發布資料、每月偵測 |

## 本機預覽

```
node scripts/serve.mjs      # 開 http://127.0.0.1:5173（只對本機開放）
node scripts/test-engine.mjs
```

## 第一次上線（需要 GitHub 帳號，repo 要設為 Public，GitHub Pages 才免費）

1. 建立 Public repo，把整個資料夾推上去（分支 `main`）。
2. repo 的 Settings → Pages → Source 選「GitHub Actions」。
3. 到 Actions 手動執行「發布權益資料」，完成後會得到網址 `https://<帳號>.github.io/<repo>/`。
4. 編輯 `app/config.js`，把 `DATA_BASE_URL` 設成 `https://<帳號>.github.io/<repo>/data`，推送。
5. 依下方「設定 APK 簽章金鑰」設定好 4 個 Secrets。
6. 到 Actions 手動執行「打包 Android APK」，完成後到 repo 的 Releases 頁，用手機下載 `card-rewards.apk` 安裝（要允許「安裝未知來源應用程式」）。

之後 App 開啟時會自動下載最新的 `data/v2/benefits.json`，不必重裝 APK。

資料格式改變時（新增引擎看不懂的欄位），要換新的資料夾（例如 `v3`）並把 `schema` 加 1，避免舊版 App 讀到新格式而算錯。

## 每月 1 號流程

1. GitHub Actions 在台灣時間 09:00 執行「每月 1 號權益變動偵測」，抓取各卡來源頁面，與上月快照比對，並列出已到期的規則。
2. 有項目需要檢查時，自動開一個 Issue 並 @ 你，GitHub 會寄 Email。
3. 你把 Issue 連結貼給 Claude，確認後更新 `benefits.json`、把 `confirmedMonth` 改成當月，推送。
4. 在你確認之前，App 會顯示黃色提示「本月權益尚待確認」。

偵測只比對頁面文字，不會自動改寫回饋數字。有些銀行頁面要 JavaScript 才會顯示內容，這類來源抓不到內容，網頁側欄、廣告也會造成誤報。

## 資料說明

- 回饋都換算成約當現金 %。LINE POINTS、玉山 e point、小樹點、mo幣、Hami Point 暫以 1 點 = 1 元計。
- 國外交易預設扣除 1.5% 國外交易服務費，可在 `benefits.json` 的 `foreignFee` 調整。境外收單的網站與訂閱（如 ChatGPT、Netflix、Agoda）在 `merchants.json` 標有 `"fx": true`，同樣會扣手續費。規則設 `"noForeignFee": true` 時免扣（例如熊本熊卡綁 PayPay）。
- 四大超商與全聯、大全聯列在 `lists.non_general`，各卡用 `exclude` 排除；只有在 `match.merchants` 明確點名該店家的規則才能突破。
- 特店收單限制寫在 `merchants.json`：`acceptedCards`、`acceptedPayments`、`blockedBanks`。不能刷的卡會排在最後並標示原因。
- `benefits.json` 除了你的 9 張卡，另收錄 5 張常見熱門卡（`"defaultInWallet": false`），初次開啟時不會放進卡包，可在「新增卡片」加入。
- 標示「待核對」（`"check": true`）的規則，是來源不一致或資料不完整的項目。
- 帶有 `validTo` 的規則過期後，引擎會自動停用，不需要手動刪除。
- 通路名單不完整（例如 UniCard 百大特店、CUBE 集精選的部分通路），沒收錄的店家會落在「一般消費」。

## 設定 APK 簽章金鑰

打包工作流程用固定金鑰簽出 release 版 APK，之後的新版才能直接覆蓋安裝。金鑰只需建立一次，**請務必另外備份**：遺失後就無法再發布可覆蓋安裝的新版。

1. 在有安裝 Java 的電腦產生金鑰（密碼請自己設定並記好）：

   ```
   keytool -genkeypair -v -keystore release.keystore -alias cardrewards -keyalg RSA -keysize 2048 -validity 10000
   ```

2. 轉成 Base64（PowerShell）：

   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("release.keystore")) | Set-Clipboard
   ```

3. 到 repo 的 Settings → Secrets and variables → Actions，新增：
   - `ANDROID_KEYSTORE_BASE64`：上一步複製的內容
   - `ANDROID_KEYSTORE_PASSWORD`：金鑰庫密碼
   - `ANDROID_KEY_ALIAS`：`cardrewards`
   - `ANDROID_KEY_PASSWORD`：金鑰密碼

沒設定 Secrets 時，打包會直接失敗並提示要設定哪幾項，不會退回 debug 版。

## 從舊版升級

先前的 debug 版與新的 release 版簽章不同，第一次升級時請先在 App「設定 → 匯出」備份，解除安裝後再安裝新版，最後「匯入」。之後的版本都可以直接覆蓋安裝。權益資料更新不需要重裝。
