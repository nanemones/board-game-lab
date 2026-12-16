# 後端架構評估、學生個資保護、資料備份還原與新增模板指南

## 一、目前架構與低成本校園後端方案評估

目前 `web/` 為**零後端依賴、可離線執行的輕量純前端版本**（適合立即部署至 GitHub Pages 或本機使用）：
- 設計資料自動儲存於瀏覽器 `localStorage`；高解析學生手繪原稿獨立存放於 `IndexedDB`（避免超過 5MB 容量上限）。
- **重要提醒**：GitHub Pages 本身沒有伺服器資料庫，因此「本機離線版」的資料僅存在該台平板／電腦瀏覽器中。若不同堂課學生會換平板，請使用「匯出作品備份 JSON」或串接下列低成本校園後端之一：

| 方案 | 費用（14–30人校園規模） | 優點 | 限制與注意 |
|---|---|---|---|
| **方案 1：Google Apps Script + Google 試算表 + Google Drive（最推薦校園使用）** | **免費**（使用教師學校 Google 帳號） | 教師直接用試算表看全班進度、學生手繪圖直接進教師專屬 Google Drive 資料夾（不公開網際網路）、維護最簡單 | 需由教師部署一次 Web App 並將網址貼入後台設定；單次請求有 30 秒限制（大圖建議先壓預覽、原圖分次上傳） |
| **方案 2：Supabase（Postgres + Storage + RLS）** | 免費額度（500MB DB + 1GB Storage）足夠全學期 | 真正資料庫與列級權限控制（RLS），學生完全無法存取他人作品與原圖，跨平板即時同步 | 免費版 7 天無活動會暫停專案；需建立帳號與簡單 Auth/Edge Function（切勿將 `service_role` 金鑰放進前端！） |
| **方案 3：Firebase（Firestore + Storage）** | 免費 Spark 方案足夠 | 離線快取能力強、支援即時同步 | 須撰寫嚴格 Security Rules 防止未授權讀寫 |

> **資安原則**：本專案原始碼中**不含任何雲端 API 金鑰或正式伺服器密碼**；教師後台本機切換碼（預設 `2026`）僅用於同一台教學設備切換檢視介面，上線多人雲端環境時務必改由後端 Auth 驗證。

---

## 二、資料備份與還原操作說明

1. **單一學生作品備份**：
   - 於「我的作品空間」或 STEP 08 點擊 **「💾 備份 JSON / 匯出完整作品資料包」**，會下載包含設計設定、試玩紀錄、版本歷史及 IndexedDB 內手繪原圖的 `.json` 檔案。
2. **單一學生作品還原／跨平板移轉**：
   - 在另一台平板登入學生代號，於「我的作品空間」點 **「📥 匯入備份 JSON」** 即可完整還原。
3. **全班總備份（建議每堂課結束前執行一次）**：
   - 進入「教師管理後台」點右上角 **「💾 匯出全班資料備份 JSON」**。

---

## 三、如何維護與新增第六種桌遊模板？

因為系統採用**單一資料來源（SSOT）模組化架構**，未來若要新增模板 F（例如「生態交易市集」或「濕地拼圖」）：
1. 在 `data/templates.json` 的 `templates` 陣列中依相同結構新增一筆物件（含 `id: "F"`, `baseGame`, `questions: F01..F07`, `defaultComponents`, `prototypeKit`）。
2. 在 `data/demo-projects.json` 新增一份模板 F 的示範作品。
3. 在 `web/js/rules-engine.js`（配件與平衡檢查）、`web/js/playtest-engine.js`（動態試玩模擬）與 `web/js/app.js`（STEP 04 配件編輯器）補上 `case 'F'`。
4. 執行兩行指令，即可**同步更新網頁與紙本學習單**：
   ```bash
   .venv/bin/python scripts/sync_data.py
   .venv/bin/python scripts/generate_worksheets.py
   ```
