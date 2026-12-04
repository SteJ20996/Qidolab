# 開啟 Qidolab 帳號功能（跨裝置進度）

這份文件說明怎麼在 Cloudflare 上開啟選用的帳號功能。全部步驟都在 Cloudflare 後台和 GitHub 網頁上完成，不需要命令列。預計約 1 小時。

## 先了解這個功能

- **訪客模式完全不變。** 沒有登入的人，進度只存在自己的瀏覽器，不會傳送任何資料。
- **登入的人**：完成紀錄（原題、再走一步、皇冠、看過極限答案、數字不打烊各關、經典換個玩）會存到帳號，換裝置登入就能接著玩。進行到一半的步驟、玩家寫的筆記和偏好設定仍只留在各自的瀏覽器。
- **註冊年齡：14 歲以上**（`account-shared.mjs` 的 `AGE_MINIMUM`）。註冊時先問出生年月，不預設年齡，也不事先說明門檻；年齡不夠的人不會送出任何資料，同一個瀏覽器 30 天內再試也是同樣結果。出生年月不會儲存。選 14 歲的原因：美國 COPPA 的門檻是 13 歲，中國《個人信息保護法》把未滿 14 歲者的資料列為敏感個人資訊、需要監護人同意，而 Qidolab 有簡體中文介面。正式開放前，建議請熟悉這些法規的專業人士確認。
- **真人驗證**：註冊、登入、重設密碼都要通過 Cloudflare Turnstile。
- **密碼**：只儲存 PBKDF2 雜湊，任何人（包括管理員）都看不到密碼。
- **找回帳號**：玩家用註冊信箱寫信到 `account-config.mjs` 的 `supportEmail`（目前是 hello@quidence.com）。你在管理頁產生一次性連結，只回信到註冊信箱。不需要自動寄信服務。

在完成第 7 步之前，網站看起來和現在完全一樣：沒有登入按鈕，`/api/` 一律回應「暫時無法使用」。

## 費用：Workers Free 夠不夠

| 資源 | 免費額度（2026-12 官方文件） | 估計 |
|---|---|---|
| Worker 請求 | 每天 100,000 次 | 只有登入玩家同步時才用到；網頁和圖片是靜態檔案，不算在內。約可支撐每天 5,000 位以上的登入玩家 |
| D1 讀取／寫入 | 每天 500 萬列／10 萬列 | 同步只寫新增的完成紀錄；裝置已是最新時只讀 1–2 列 |
| D1 容量 | 單一資料庫 500 MB | 每個帳號最多約 300 筆紀錄，可容納數萬個帳號 |
| CPU | 每次請求 10 ms | **密碼雜湊每次約 15 ms**，註冊、登入、改密碼會超過 |
| Turnstile | 免費，不限次數 | 足夠 |

Cloudflare 會容許偶爾超過 10 ms，但持續超過就會中止請求（錯誤 1102），也就是玩家多了以後會有人登入失敗。**建議預留 Workers Paid（每月 5 美元）**；第 8 步有一個簡單的測試方法。不建議為了塞進 10 ms 而降低密碼雜湊的強度。

## 第 1 步：合併程式碼

合併帶有帳號功能的 PR。部署後網站不會改變，帳號功能仍是關閉的。

## 第 2 步：建立資料庫（D1）

1. Cloudflare 後台 → *Storage & Databases* → *D1 SQL Database* → *Create Database*。
2. 名稱：`qidolab-accounts`。
3. 位置（*Location*）：選離大部分玩家最近的區域。玩家主要在台灣、香港、東南亞或中國大陸，選 *Asia-Pacific*（`apac`）。*Jurisdiction* 留空；選了它，位置設定會被忽略。位置要在建立時選好，Cloudflare 文件只提供建立時設定的方式。然後按 *Create*。
4. 複製資料庫頁面上的 **Database ID**。
5. 在 GitHub 打開 `wrangler.jsonc` → 鉛筆圖示（*Edit this file*）。找到 `"d1_databases"` 那三行，**刪掉每行開頭的 `// `**，再把 `PASTE-DATABASE-ID` 換成剛才的 Database ID → *Commit changes* 到 `main`。

資料表會在第一次使用時自動建立（也可以在 D1 的 *Console* 貼上 `worker/migrations/0001_accounts.sql` 手動建立）。

## 第 3 步：建立真人驗證（Turnstile）

1. *Application security* → *Turnstile* → *Add widget*。
2. Widget name：`Qidolab accounts`。Hostnames：`qidolab.com`。
3. Widget mode：**Managed**。Pre-clearance：**No**。按 *Create*。
4. 頁面保持開啟，第 4 步和第 7 步需要 **Site Key** 和 **Secret Key**。

## 第 4 步：加入 Turnstile 密鑰

*Workers & Pages* → `qidolab` → *Settings* → *Variables and Secrets* → *Add*：

| 類型 | 名稱 | 值 |
|---|---|---|
| **Secret** | `TURNSTILE_SECRET_KEY` | 第 3 步的 Secret Key |

儲存後重新部署一次（*Deployments* → 最新的部署 → *⋯* → *Retry deployment*，或推一個新 commit）。

不要把 Secret Key 寫進任何檔案；它只放在這裡。

## 第 5 步：保護管理頁（Cloudflare Access）

管理頁 `qidolab.com/admin/` 能查詢、停用和刪除帳號，必須放在 Cloudflare Access 後面：打開時先要求登入，只有名單上的信箱進得去。網站其他頁面不受影響。選單名稱依 2026-12 的 Cloudflare 文件；後台改版時名稱可能略有不同。

**5-1 開通 Zero Trust（只有第一次需要）**

1. Cloudflare 後台左側 → *Zero Trust* → *Get Started*。
2. Team name：例如 `qidolab`（被用走就換一個）。它會成為登入頁網址 `名稱.cloudflareaccess.com`，也就是 **team domain**。訪客看得到它，不要用私人資訊。
3. 方案選 **Zero Trust Free**。Cloudflare 文件說這一步即使選 Free 也要填付款資料，但不會收費。Free 方案的人數上限，2026-12 的官方文件沒有寫明；這裡只需要 1 個管理員。

**5-2 加入驗證碼登入（One-time PIN）**

新開通的組織不會自動加入 One-time PIN，預設只有「用 Cloudflare 帳號登入」。

*Zero Trust* → *Integrations* → *Identity providers* → *Add new identity provider* → **One-time PIN**。

**5-3 建立 Access 應用程式**

1. *Zero Trust* → *Access controls* → *Applications* → *Create new application* → **Self-hosted and private**。
2. Application name：`Qidolab admin`。
3. *Add public hostname*：Subdomain 留空，Domain 選 `qidolab.com`，Path 填 `admin`。
4. 再按一次 *Add public hostname*：Subdomain 留空，Domain 選 `qidolab.com`，Path 填 `api/admin`。
   - 兩個網址要放在**同一個**應用程式裡，才會共用一個 AUD Tag，管理頁登入一次就能呼叫 API。
   - Path 不要加 `/*`。依 Cloudflare 文件，`admin/*` 不包含 `/admin` 本身。
5. *Access policies* → 建立新的 policy：
   - Policy name：`Qidolab admins`
   - Action：**Allow**
   - Rules：*Include* → Selector 選 **Emails** → 填管理員信箱（可以填多個）。
   - 不要用 *Everyone*、*Emails ending in* 或 *Login Methods*：它們會放進名單以外的人。
   - *Save*，再回到應用程式選取這個 policy。
6. 登入方式和 *Session Duration* 保持預設即可。*Apply instant authentication* 不用開。
7. 按 **Create**。

**不要**在 *Workers & Pages* → `qidolab` 裡按 *Protect this Worker behind Access*，也不要在 *Protect all Workers* 選 *All traffic*。這兩個選項會把整個網站（包括 qidolab.com）都鎖在登入後面。

**5-4 複製兩個值**

- **Application Audience (AUD) Tag**：*Access controls* → *Applications* → `Qidolab admin` 的 *Edit*。文件說它在 *Additional settings*，有些版本放在概覽頁。它是一長串英文和數字。
- **Team domain**：`名稱.cloudflareaccess.com`。忘記的話，*Zero Trust* → *Settings* 可以看到 team name；打開 `qidolab.com/admin/` 時，跳轉後的登入頁網址也會顯示它。

**5-5 填進 `wrangler.jsonc`**

在 GitHub 編輯 `wrangler.jsonc` 的 `"vars"`：

- `"ACCESS_TEAM_DOMAIN"`：`名稱.cloudflareaccess.com`（不要加 `https://`）
- `"ACCESS_AUD"`：剛才的 AUD Tag
- `"ADMIN_EMAILS"`：policy 裡的管理員信箱，要完全相同；多個用逗號分隔

→ *Commit changes*。

不要改填在 Cloudflare 後台的 *Variables and Secrets*。每次部署，後台的一般變數都會被 `wrangler.jsonc` 的值覆蓋；只有 Secret 會保留。`wrangler.jsonc` 不會出現在網站上（`.assetsignore` 排除了它）。

**5-6 確認**

1. 用無痕視窗打開 `qidolab.com/admin/`。應該先跳到 Cloudflare Access 的登入頁。
2. 輸入管理員信箱 → *Send login code* → 輸入信裡的驗證碼 → *Sign in*。驗證碼 10 分鐘內有效，只能用一次。寄件者是 `noreply@notify.cloudflare.com`；收不到時先看垃圾郵件。
3. 登入後，管理頁應顯示帳號統計。如果出現錯誤訊息：
   - 「管理頁還沒設定完成」：5-5 的修改還沒部署完成。
   - 「沒有權限」：policy 的信箱和 `ADMIN_EMAILS` 不一致，或 AUD Tag、team domain 填錯。
4. 首頁和遊戲頁仍然不需要登入。

Worker 會自己再驗證一次 Access 的簽章，所以就算有人從 `workers.dev` 網址或預覽網址繞過來，或 Access 設定漏了某個路徑，管理 API 也不會回應。

## 第 6 步：確認預覽部署不會碰到帳號資料

`wrangler.jsonc` 的 `"ACCOUNT_HOST": "qidolab.com"` 讓帳號 API 只在正式網址回應；預覽網址和 `workers.dev` 一律回應「暫時無法使用」。所以預覽部署可以繼續開著，不會讀寫真實帳號。如果正式網址不是 `qidolab.com`，請一起修改這個值。

## 第 7 步：開啟帳號功能

在 GitHub 編輯 `account-config.mjs`，把 `enabled: false` 改成 `enabled: true` → *Commit changes*。`turnstileSiteKey` 必須已經是第 3 步的 Site Key。

```js
enabled: true,
```

部署完成後，首頁和各遊戲頁的語言選單旁會出現「登入」按鈕。

## 第 8 步：上線前檢查

- [ ] 用一台裝置建立帳號（出生年月 → Email → 密碼 → 真人驗證），玩完一關。
- [ ] 用另一台裝置（或無痕視窗）登入同一個帳號，剛才那關顯示為完成。
- [ ] 出生年份選今年：顯示無法建立帳號，而且沒有送出 Email。
- [ ] 打開 `qidolab.com/admin/`：先出現 Cloudflare Access 的驗證碼登入，之後能查到剛才的帳號。
- [ ] 在管理頁產生重設連結，在無痕視窗打開、設定新密碼，再用新密碼登入。
- [ ] 刪除測試帳號（帳號視窗的「刪除帳號」，或管理頁）。
- [ ] **免費方案 CPU 測試**：登出、登入 5 次。若出現錯誤 1102 或「帳號功能暫時無法使用」，請升級 Workers Paid（*Workers & Pages* → *Plans* → *Workers Paid*，不需要改程式），再試一次。

## 日常維運

**有人寫信要找回帳號：**

1. 確認寄件地址就是帳號的註冊 Email。
2. 在管理頁查詢這個 Email → *產生重設密碼連結*。
3. 用管理頁提供的範本，**只回信到註冊 Email**。連結 24 小時內有效，只能用一次。
4. 對方要求改用別的 Email，或說原信箱已無法使用時，不要協助轉移帳號，請對方重新註冊。這是最常見的盜取帳號手法。

**有人要求刪除資料：** 在管理頁查詢後刪除，或請對方自己在帳號視窗刪除。

**保護好兩把鑰匙：** 支援信箱和 Cloudflare 帳號都要開兩步驟驗證，因為它們是找回所有帳號的關鍵。

**備份：** D1 可以把資料庫還原到過去 7 天內的任一時間點（Workers Paid 為 30 天）。刪除的資料最多會在這段時間內留在備份裡，隱私頁已經寫明。

## 關閉帳號功能

把 `account-config.mjs` 的 `enabled` 改回 `false`：登入按鈕消失，玩家改回純訪客模式，本機進度不受影響。帳號資料仍保留在 D1；如果要徹底刪除，刪掉 `qidolab-accounts` 資料庫即可。

## 修改規則時

- 年齡門檻、密碼長度：`account-shared.mjs`。修改後請同步更新隱私頁四種語言的說明。
- 會同步哪些紀錄：`account-shared.mjs` 的完成紀錄清單。新增遊戲時，若要讓它的完成狀態跨裝置，請加進這份清單，並在 `tests/account-shared.test.mjs` 確認它能通過該遊戲自己的讀檔檢查。
