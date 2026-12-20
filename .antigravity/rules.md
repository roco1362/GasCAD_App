# GasCAD_App 專案永久規範（.antigravity/rules.md）

本文件定義「瓦斯竣工圖繪圖軟體（GasCAD_App）」不可違背的架構分工、物料編號規則與互動行為準則；任何後續功能開發或重構皆須嚴格遵守。

---

## 一、三層區域職責與物料屬性分工架構

### 1. 圖塊區（右側圖塊庫清單與設定彈窗 `BlockAttributesModal`）
- 編輯單一圖塊或圖塊群屬性時，**僅設定 4 項基礎物料屬性**：
  1. `名稱`（例：`GIP管`）
  2. `物料編號-前3碼`（限 3 碼：1 大寫英文字母 + 2 數字，例 `A01`，正則 `/^[A-Z][0-9]{2}$/`）
  3. `分類`（例：`GIP`、`PE`、`CIP`）
  4. `單位`（`只` / `M`）
- **嚴禁**在圖塊區顯示「物料編號-後6碼」、「規格」或「既設 / 新設」選項。
- 圖塊種類僅區分**有屬性圖塊（計入 BOM）**與**無屬性圖塊（不計 BOM）**。
- **不設任何「套用 / 確認 / 取消」按鈕**（僅保留右上角 `×` 關閉圖示），所有修改（選擇器點擊、輸入框 `Enter` 或 `onBlur`）立即自動回存至圖塊庫與群內所有成員。

### 2. 貼圖區內的畫布（Pasting Area Canvas / `workspaceMode === 'STAMP'`）
- 圖塊放置於貼圖區內的畫布並被點選時，於**進階屬性面板（`FloatingActionBar`）**中補齊剩餘 **2 項明細屬性**（即時自動回存，無套用鍵）：
  5. `規格`（支援快選 `Ø20`~`Ø200` 或手動輸入）
  6. `物料編號-後6碼`（限 6 碼純數字，例 `000025`，正則 `/^[0-9]{6}$/`）
- 維持「同一個『物料編號-前3碼』下，自動記憶並雙向聯動『規格 ↔ 後6碼』對照表」功能。
- **移除所有「新設（紅）／既設（藍）」選項與切換按鈕**。

### 3. 主繪圖區（Main Drawing Canvas / `workspaceMode === 'DRAW'`）
- 主繪圖區內的所有物件（包含從圖塊區或貼圖區置入、或解散/炸開後的物件）皆為**純幾何單一物件或純幾何群組**。
- **完全不顯示也不編輯任何圖塊與 BOM 屬性**（置入或炸開時自動剝除 `blockName`、`partCode*`、`blockCategory`、`measureMode`、`hasMaterialAttrs`、`installStatus`、`sourceBlock*` 等欄位）。
- 亦無「既設 / 新設」設定或顏色/縮放鎖定；所有物件顏色完全由 `strokeColor` 決定。

---

## 二、物料編號規則與一次性遷移

- **完整物料編號格式**：`前3碼-後6碼`（共 9 碼，例：`A01-000025`）。
  - 前 3 碼：`/^[A-Z][0-9]{2}$/`（輸入小寫自動轉大寫）。
  - 後 6 碼：`/^[0-9]{6}$/`（僅限數字）。
- **既有舊版資料一次性自動遷移（`migrateLibraryPartCodes`）**：
  - 載入 `localStorage`、IndexedDB、CacheStorage、雲端快照或匯入 JSON 時，若尚未標記 `partCodeMigrationVersion >= 1`：
    - 舊版 4 碼前碼（如 `A010`）自動移除最後 1 碼轉為 3 碼（`A01`）。
    - 舊版後碼非空時自動移除最後 1 碼並限制最多 6 碼。
  - 遷移後立即寫入 `partCodeMigrationVersion: 1`，確保後續新輸入的 3 碼與 6 碼不會於重整時被重複截斷。

---

## 三、全站互動與幾何核心準則

1. **無「套用 / 確認 / 移動」按鈕**：
   - 屬性選擇器（色票、預設線寬、線型、填充、100% 重置等）點擊即生效並寫入單次 Undo。
   - 一般文字與數值輸入框於按下 `Enter` 或 `onBlur` 且數值有變更時即時回存並寫入單次 Undo（不可於 `onChange` 逐字改動正式資料）。
2. **多物件選取與群組屬性同步**：
   - 修改顏色或線寬時必須遞迴遍歷所有選取物件與群組內所有子圖元，建立新物件參考並遞增 `renderVersion`，確保畫布同幀立即重繪。
3. **縮放／位移／旋轉半透明幽靈預覽與 100% 烘焙（Bake）**：
   - 輸入變形數值期間僅更新 `transformPreview` 渲染半透明虛線預覽（`Esc` 取消並還原預設值）。
   - 於 `Enter` 或 `onBlur` 確認後，立即將變形矩陣烘焙寫入各圖元實際幾何座標與連接點（Snap Points），強制將 `scale` 歸 1、`rotation` 歸 0，重算包圍盒並寫入單次 Undo，使物件成為 **100% 全新獨立個體**；屬性面板 `縮放(%)` 輸入框永遠重設為 `100`。
4. **空白畫布雙擊全圖置中（Zoom Extents）**：
   - 主繪圖區（`DRAW`）與右側貼圖區畫布（`STAMP`）皆支援在畫布空白處以滑鼠左鍵雙擊或單指手指快點 2 下（間隔 `<= 300ms`、距離 `<= 20px`、無多指觸控與拖曳），自動依該畫布內物件聯集包圍盒扣除側邊欄／工具列遮擋區並預留 12% 邊距置中縮放（空畫布時分別重置為 100% / 72% 並置中於原點）。
   - 僅更新視角狀態（`zoom`、`panX`、`panY`），嚴禁修改圖元座標或寫入 Undo 紀錄，且不得干擾雙指 Undo、三指 Redo 與雙指捏合縮放。
5. **出圖區手機雙指中心點縮放（Pinch-to-Zoom around Midpoint）**：
   - 出圖區（`OutputWorkspace`）與主繪圖區（`CanvasViewport`）手機雙指縮放必須以兩指中心點（Midpoint）為基準進行縮放與同步平移補償（使兩指中點對應的世界／紙張座標緊跟目前兩指中點），且雙指發生明顯移動或縮放後放開手指嚴禁誤觸雙指輕點復原（Undo）。

---

## 四、PR 合併與 CI／部署自檢規範

1. **改完程式後直接開 PR、合併並自檢（全部完成後再回報）**：
   - `main` 分支受保護，所有程式碼與規範變更完成後，**直接建立獨立功能／修正分支、commit、push、透過 `gh pr create` 建立 Pull Request，並自行透過 `gh pr merge --merge --delete-branch` 合併至 `main`**（附帶 `.url.json` 連結方便使用者回顧），無須再中途詢問是否開 PR 或是否合併。
   - 合併後立即切回並同步最新 `main` 狀態（`git pull --ff-only origin main`），同時刪除本地已合併分支。
2. **本地與 GitHub Actions 自檢（Self-Check）**：
   - **本地自檢**：改完程式後提交／開 PR 前，必須執行自檢；若工作區已安裝 `node_modules`，執行 `npm run typecheck`（`tsc --noEmit`）與 `npm test` 確認零型別錯誤與全數測試通過；若環境未安裝 `node_modules` 或無法連線套件庫，則執行 `git diff` 與靜態未使用符號盤點（符合 `tsconfig.app.json` 之 `strict`、`noUnusedLocals`、`noUnusedParameters`）並誠實註記於 PR 說明。
   - **遠端 CI／部署自檢**：每次 PR 合併至 `main` 後，**必須主動透過 `gh run list`／`gh run watch --exit-status` 追蹤 `Deploy GasCAD App to GitHub Pages` 工作流狀態**，確認 `Run unit tests`、`Build production bundle`（`tsc -b && vite build`）與 `Deploy to GitHub Pages` 全數通過（`success`）才算交付完成，**都完成後再一次告知使用者**。
   - **失敗自動定位與修正**：若遠端建置或測試失敗，應主動透過 `gh run view --json jobs` 與 `gh api repos/<owner>/<repo>/check-runs/<job_id>/annotations` 取得精確錯誤行號與訊息，立即修正、重開 PR、合併並追蹤驗證至部署成功為止。

