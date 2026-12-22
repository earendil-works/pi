# Traditional Chinese: style and glossary

How the Traditional Chinese catalogs (`zh-Hant`, written for readers in Taiwan) read, so every catalog reads as one
app: the first pass an agent writes, the texts an agent adds with a new key, and a translator's corrections all follow
it. Simplified Chinese (`zh-Hans`) is its own language with its own glossary: translate from the English, never
convert from the Simplified catalogs; Taiwan's software vocabulary differs (檔案, not 文件; 伺服器, not 服务器). A term
this glossary lacks: choose the most common term in Taiwan's software, use it everywhere, and add it here in the same
change. The README's "Translating" says how the work goes.

## Style

- **Register:** concise and polite. Sentences (notes, explanations, errors, confirmations) end with `。`; labels
  (buttons, menu items, column headings, tick labels, titles) are verbs or nouns without a full stop: `Save` → `儲存`,
  `Rename` → `重新命名`, `Delete session` → `刪除工作階段`.
- **Address:** leave the pronoun out where Chinese does; where one is needed, `您`.
- **Questions in confirmations:** `Delete "${name}"?` → `要刪除「${name}」嗎？`
- **Errors and refusals:** plain: `You may not read that meter.` → `您沒有讀取此儀表的權限。`
- **Punctuation:** full-width in Chinese text: `，` `。` `：` `；` `？` `！` `（）`, quotes `「」` (nested `『』`),
  ellipsis `…`. An English colon joining two clauses becomes `：`.
- **Spacing:** one half-width space between Chinese and Latin letters or digits (`Git 分支`, `3 個檔案`), none next
  to full-width punctuation. A parameter that may be either (a name, a place, a title) gets its space from the
  helpers in `spacing.ts` (`afterHan`, `beforeHan`, `spaced`), never a fixed one.
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, GitHub, npm, Node,
  AGENTS.md, JSON, URL, HTTP, API, OAuth, Token, Agent, Context; file names, commands, keys, anything in backticks;
  keyboard keys (Esc, Enter, ⌘K).
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where Chinese word order needs
  it. A sentence is one message with its values as parameters (a card's verb takes its object: `Opened by ${person}` →
  `由 ${person} 開啟`); where the code still builds a text from pieces in English order, phrase each piece to read whole
  and report it, never a dangling label.
- **Counts:** no plural: one text for every count, with a measure word: 個 (most things, files, plugins), 則
  (messages, comments), 項 (items, changes, settings), 台 (machines), 人 / 位 (people), 次 (times), 行 (lines), 處
  (places), 天 / 小時 / 分鐘 / 秒; a parameter the text no longer needs keeps its place as `_count`. Numbers through
  the same helper the English or German uses (`formatNumber(n)`).
- **Dates, times, money, bytes, percentages:** the same helpers and `Intl` options as the German catalog
  (`formatTime(at, OPTIONS)`, `formatNumber`, `formatBytes`): the page's language formats them. US dollars with
  `currencyDisplay: "narrowSymbol"` (`$12.40`, not `US$12.40`); short token counts and short dollars through an `en`
  compact formatter of the catalog's own (`200K`, `1M`, `$1.2K`), never zh-Hant's `20萬`. `toLocaleString("de")`
  in the German becomes `toLocaleString("zh-Hant")`. Relative words: 今天, 昨天, 剛剛, `${n} 分鐘前`.
- **Cards** (a tool call's line): done and under way as `已…` / `正在…` (`已建立白板` / `正在建立白板`).
- **States:** a one-word state label as `…中` (`Loading…` → `載入中…`, `Retrying` → `重試中`, `Connecting…` →
  `連線中…`); with an object, and on cards, `正在…` (`Loading models…` → `正在載入模型…`).
- **Two sentences stay two:** `Couldn't save. Try again.` → `無法儲存。請再試一次。`, not joined with `，`. `Try again
  later` / `in a moment` → `請稍後再試。`; `This can't be undone.` → `此動作無法復原。`
- **This:** `this machine` → `這台機器`, `this device` → `這部裝置`, `this browser` → `這個瀏覽器`; otherwise `此`
  (`此 Pi`, `此工作階段`, `此資料夾`). `here and below` → `此處及下層`.
- **Names of pages and apps** inside a sentence take `「」` (`在「設定」中`, `「全域 → Radius」`); a place's name from a
  parameter does not (`在 ${place} 由 ${by} 設定`).

## Glossary

| English | Traditional Chinese (Taiwan) | Notes |
| --- | --- | --- |
| Pi (one installation) | Pi | never translated |
| Global (the top place) | 全域 | |
| workspace | 工作區 | |
| place (a workspace or Global) | 位置 | |
| location (a machine and a folder) | 工作位置 | |
| project | 專案 | |
| session | 工作階段 | |
| thing | 項目 | anything kept in a place: a document, a login, a setting |
| kind (of thing) | 類型 | |
| configuration (a kind someone sets up) | 設定項 | a form's Configuration section, the configuration read: 設定 |
| agent; main agent; subagent | Agent; 主 Agent; 子 Agent | kept English, as Token: 代理 reads as a proxy or a deputy; a half-width space next to Chinese (`子 Agent`, `某個 Agent`), none next to full-width punctuation |
| agent network; Agent to agent | Agent 網路; Agent 間通訊 | |
| person, people | 使用者 | |
| member | 成員 | |
| owner | 擁有者 | |
| group | 群組 | |
| role | 角色 | |
| Viewer / Participant / Editor / Admin | 檢視者 / 參與者 / 編輯者 / 管理員 | |
| None (no role) | 無 | |
| No access (a role of none that keeps someone out) | 無存取權 | not 已排除 (reads as an issue resolved) |
| tick (one right) | 權限 | |
| Read / Write / Use / Edit (ticks) | 讀取 / 寫入 / 使用 / 編輯 | |
| Make / Move / Rename / Share (ticks) | 建立 / 移動 / 重新命名 / 共用 | |
| Disable (the Hide tick's label) | 停用 | as in 在此停用 |
| Present (workspace tick: being let in and seen there) | 進入此處 | not 在場 (reads as an attendance check) |
| Request (tick); a request; Inbox | 請求; 請求; 收件匣 | 收件匣 is the requests' Inbox only |
| a session's inbox (who may message it; label "Messages from other sessions") | 訊息接收設定 (label: 來自其他工作階段的訊息) | never 收件匣; Set a session's inbox → 已變更工作階段的訊息接收設定 |
| elevation (Admin for a while, given by a person) | 權限提升 | ask for Admin: 申請管理員權限 |
| Take back (an elevation) | 收回 | |
| Private | 私人 | |
| Override here / Disable here / Enable here | 在此覆寫 / 在此停用 / 在此啟用 | |
| Disabled here: … (a state line) | 此處已停用：… | |
| from above, below (places) | 來自上層 / 下層 | |
| Settings; preferences | 設定; 偏好設定 | |
| Defaults; Session defaults | 預設值; 工作階段預設值 | |
| Instructions; Skills; Prompt templates | 指示; 技能; 提示詞範本 | |
| tool; Coding tools; code mode | 工具; 程式設計工具; 程式碼模式 | |
| model; provider; compatible endpoint | 模型; 供應商; 相容端點 | |
| key (API key); SSH key | 金鑰; 金鑰 | |
| plugin; Apply; Restart | 外掛程式; 套用; 重新啟動 | |
| sign in; sign out; a sign-in; invite | 登入; 登出; 登入; 邀請 | |
| logins (stored credentials) | 登入資訊 | |
| account; password | 帳號; 密碼 | |
| machine; This device; server | 機器; 這部裝置; 伺服器 | |
| folder; file; path; scratch folder | 資料夾; 檔案; 路徑; 暫存資料夾 | |
| terminal; port forward | 終端機; 連接埠轉送 | |
| network; address (web); link | 網路; 網址; 連結 | an SSH host's address (host name or IP): 位址 |
| conversation; transcript | 對話; 對話紀錄 | |
| message; input; mention | 訊息; 輸入; 提及 | |
| run; turn | 執行; 回合 | |
| context (the model's); compaction; handoff | Context; 壓縮; 交接 | Context kept English, as Token and Agent (not 上下文, mainland usage): `Context 視窗`, `Context 工具` |
| cost | 費用 | |
| document; Markdown documents; widget; board | 文件; Markdown 文件; 小工具; 白板 | |
| board items | 元素 | 項目 stays for things |
| backup; recovery key | 備份; 復原金鑰 | |
| secret; vault | 機密; 保險庫 | |
| archive; restore; pin | 封存; 還原; 釘選 | a plugin source pinned to its version: 已固定 |
| search; filter | 搜尋; 篩選 | |
| repository; branch; commit; diff; review comment | 存放庫; 分支; 提交; 差異; 審查意見 | |
| app; view; pane; tab; title bar | 應用程式; 檢視; 窗格; 分頁; 標題列 | |
| theme: System / Light / Dark; Browser language | 系統 / 淺色 / 深色; 瀏覽器語言 | |
| home | 首頁 | |
| policy; device policy | 原則; 裝置原則 | |
| upload; download | 上傳; 下載 | |
| New / Add / Remove / Delete | 新增 / 新增 / 移除 / 刪除 | New as an unseen badge: 新; New here (make a thing here): 在此新增 |
| Cancel / Close / Back / Done / Retry | 取消 / 關閉 / 返回 / 完成 / 重試 | Done as a state (a group of finished subagents): 已完成 |
| Copy / Copied; Loading…; Show more | 複製 / 已複製; 載入中…; 顯示更多 | |
| online / offline; default | 線上 / 離線; 預設 | |
| On / Off (a plugin's state); Off (remote access) | 已啟用 / 已停用; 關閉 | |
| reach; can't be reached | 連線到; 無法連線到 | not 連上, 連線至 |
| access (noun); access rights | 存取權 | |
| a record, history (noun); to log (verb) | 紀錄 (歷程紀錄, 變更紀錄); 記錄 | |
| Check again; Open in tab | 重新檢查; 在新分頁中開啟 | |
| Yours (a group or source) | 您的 | |
| Source (a plugin's); Source (a file's text view) | 來源; 原始碼 | |
| Started (a time); started (a state) | 開始時間; 已啟動 | |
| Up (a terminal key); Up (a folder) | 上; 上一層 | |
| Context compacted | Context 已壓縮 | |
| You (an author, a presence name) | 您 | `${name}（您）` |
| inherit, inherited; Inherit things | 繼承; 繼承項目 | |
| kept by a file or policy | 由…管理 | |
| this machine's administrator | 系統管理員 | 管理員 is the Admin role |
| Radius agent (pi-env, a program) | Radius 代理程式 | the AI agent is Agent |
| entry (a stored record) | 條目 | 項目 stays for things |
| Conversation record (debug) | 對話資料 | 對話紀錄 is the transcript |
| host; port; proxy; daemon | 主機; 連接埠; Proxy; 常駐程式 | proxy stays Latin, apart from 代理程式: reverse proxy 反向 Proxy |
| home folder (`~`), Home | 家目錄 | not 主資料夾 |
| command; script; argument | 指令; 指令碼; 引數 | |
| Steer / Queue; Queued (steer) | 插話 / 排入佇列; 待插話 | not 引導 (reads as an onboarding guide) |
| thinking level; detail level | 思考等級; 詳細程度 | |
| comment; thread; resolve | 意見; 討論串; 標示為已解決 | as in 審查意見 |
| revoke; approve / decline; expired | 撤銷; 核准 / 拒絕; 已過期 | |
| turn plugins on / off | 啟用 / 停用 | pending in the To apply list: 待啟用 / 待停用; Switch plugins (a card): 變更外掛程式狀態 (切換 reads as swapping one for another) |
| theme; Docs | 佈景主題; 說明文件 | 文件 stays for documents |
| QR code; orange | QR 碼; 橘色 | |
| durations | 毫秒 / 秒 / 分 | |
| a list joined in a sentence | 、 | |
| a value that may be Latin or Chinese next to Chinese text (a name, a place, a title, a kind, an app, a session, a file) | the shared spacing helpers in `spacing.ts`: `afterHan` (after Chinese), `beforeHan` (before), `spaced` (between) | the space unless the value's edge is Chinese or full-width punctuation; a fixed space only beside values always Latin or digits (numbers, paths, commands, versions, keys); a slot (`/v1/web`'s `slot(index)`, a part of the page in the sentence) is a mark the helpers can't read: the page spaces it, not the catalog |
| Work here (machine tick) | 在此工作 | in a sentence: 「在此工作」權限 |
| someone (unknown author) | 某人 | not 某位使用者 |
| Session info (pane); composer | 工作階段資訊; 輸入框 | |
| status code | 狀態碼 | |
| code: an OAuth authorization code; a device or sign-in code; Radius' enrollment code; exit code | 授權碼; 驗證碼; 註冊碼; 結束代碼 | never a bare 代碼 for a sign-in code |
| gateway (a Radius) | 閘道 | `其他 Radius 閘道（${gateway}）` |
| sandbox | 沙盒 | not 沙箱 |
| publish | 發布 | not 發佈 |
| store, keep (data) | 存放 (a store holds); 保留 (kept to show again); 儲存 (saved) | not 保存 |
| file mode | 檔案權限 | |
| Sign in with (a service: Radius, OpenRouter) | 登入 Radius | not 使用 … 登入 (reads as single sign-on) |
| nobody, no one (people and agents) | 沒有任何使用者或 Agent | never 對象 (reads as a partner) |
| works on no machine / folder | 沒有使用任何機器 / 沒有工作資料夾 | not 未在任何…上運作 |
| The details say what went wrong | 詳細資料會說明錯誤原因 | |
| Try signing in again; timed out; meanwhile | 請重新登入。; 逾時; 在此期間 | |
| base (Pi Roam's code) | 基礎程式碼 | |
| switch tools on / off | 開啟 / 關閉 | never 開關 as a verb; plugins keep 啟用 / 停用 |
| See … (a tick's sentence) | 查看 | 檢視 as the one-word label |
| Kill (a terminal) | 強制結束 | |
| Note (a run's step); Handoff note; a board's note | 附註; 交接附註; 備註 | |
| SSH: public / private key; passphrase; fingerprint; identity file; jump host | 公開金鑰 / 私密金鑰; 密碼片語; 指紋; 身分檔案; 跳板主機 | |
| Chat mode; Cache hit rate | 聊天模式; 快取命中率 | |
| a value shown as a pill in a sentence (coding start screen) | no `spaced()` | the page trims the words around the pill |
| key binding (a command's keys) | 快速鍵 | `N commands changed by you` → `您已變更 N 個指令的快速鍵` |
| lock (a policy's); held closed | 鎖定; 維持鎖定 | not 封鎖 |
| Requested (a version range) | 要求版本 | `要求版本 ${wanted}，目前執行 ${running}` |
| return address (OAuth redirect) | 回呼網址 | |
| Dismiss (an upload's row) | 清除 | 關閉 reads as stopping it |
| a nearer setting (of a place below) | 較近層級的…設定 | |
| people counted without a noun | 人 | `N 人有存取權`, `+ N 人`; 另外 N 位 for "N more" after names |
| comes with this place (fixed) | 此位置內建 | `固定：此位置內建` |
| a run summary's part | starts with 已… as the other parts | `已在白板上執行 N 個步驟` |
