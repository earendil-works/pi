# Simplified Chinese: style and glossary

How the Simplified Chinese catalogs (`zh-Hans`, written for readers in mainland China) read, so every catalog reads as
one app: the first pass an agent writes, the texts an agent adds with a new key, and a translator's corrections all
follow it. Traditional Chinese (`zh-Hant`) is its own language with its own glossary, translated from the English,
never converted from this one: its vocabulary differs (文件 here is 檔案 there). A term this glossary lacks: choose the
most common mainland software term, use it everywhere, and add it here in the same change. The README's "Translating"
says how the work goes.

## Style

- **Register:** concise and neutral. Sentences (notes, explanations, errors, confirmations) end with `。`; labels
  (buttons, menu items, column headings, tick labels, titles) are verbs or nouns without a full stop: `Save` → `保存`,
  `Rename` → `重命名`, `Delete session` → `删除会话`.
- **Address:** leave the pronoun out where Chinese does; where one is needed, `你` (not `您`).
- **Questions in confirmations:** `Delete "${name}"?` → `删除“${name}”？`
- **Errors and refusals:** plain: `You may not read that meter.` → `你没有读取此仪表的权限。`
- **Punctuation:** full-width in Chinese text: `，` `。` `：` `；` `？` `！` `（）`, quotes `“”` (nested `‘’`),
  ellipsis `…`. An English colon joining two clauses becomes `：`.
- **Spacing:** one half-width space between Chinese and Latin letters or digits (`Git 分支`, `3 个文件`,
  `删除 ${name}` where `${name}` is always Latin), none next to full-width punctuation. A value that may be Chinese
  takes the helpers of `spacing.ts` instead (glossary below).
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, GitHub, npm, Node,
  AGENTS.md, JSON, URL, HTTP, API, OAuth, Token, Agent; file names, commands, keys, anything in backticks; keyboard keys
  (Esc, Enter, ⌘K).
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where Chinese word order needs
  it. A sentence is one message with its values as parameters (a card's verb takes its object: `Opened by ${person}` →
  `由 ${person} 打开`); where the code still builds a text from pieces in English order, phrase each piece to read whole
  and report it, never a dangling label.
- **Counts:** no plural: one text for every count, with a measure word: 个 (most things, files, plugins), 条
  (messages, comments, records), 项 (items, changes, settings), 台 (machines), 人 / 位 (people), 次 (times), 行
  (lines), 处 (places), 天 / 小时 / 分钟 / 秒; a parameter the text no longer needs keeps its place as `_count`.
  Numbers through the same helper the English or German uses (`formatNumber(n)`).
- **Dates, times, money, bytes, percentages:** the same helpers and `Intl` options as the German catalog
  (`formatTime(at, OPTIONS)`, `formatNumber`, `formatBytes`): the page's language formats them. `toLocaleString("de")`
  in the German becomes `toLocaleString("zh-Hans")`. Relative words: 今天, 昨天, 刚刚, `${n} 分钟前`.
- **Cards** (a tool call's line): done and under way as `已…` / `正在…` (`已创建白板` / `正在创建白板`).
- **Status lines under way** (`Connecting…`, `Searching…`, `Being applied`): `正在…` (`正在连接…`, `正在搜索…`,
  `正在应用`); only `Loading…` is `加载中…`, and an agent's own state reads `工作中…` / `思考中…` / `运行中…`.

## Glossary

| English | Simplified Chinese | Notes |
| --- | --- | --- |
| Pi (one installation) | Pi | never translated |
| Global (the top place) | 全局 | |
| workspace | 工作区 | |
| place (a workspace or Global) | 位置 | |
| location (a machine and a folder) | 工作位置 | |
| project | 项目 | |
| session | 会话 | |
| thing | 条目 | anything kept in a place: a document, a login, a setting |
| kind (of thing) | 类型 | |
| configuration (a kind someone sets up) | 配置 | |
| agent; main agent; subagent | Agent; 主 Agent; 子 Agent | kept English, as AGENTS.md (a native reviewer: 智能体 reads as marketing copy); never 智能体 |
| agent network; Agent to agent | Agent 网络; Agent 间通信 | |
| person, people | 用户 | |
| member | 成员 | |
| owner | 所有者 | |
| group | 群组 | |
| role | 角色 | |
| Viewer / Participant / Editor / Admin | 查看者 / 参与者 / 编辑者 / 管理员 | |
| None (no role) | 无 | |
| tick (one right) | 权限 | |
| Read / Write / Use / Edit (ticks) | 读取 / 写入 / 使用 / 编辑 | |
| Make / Move / Rename / Share (ticks) | 创建 / 移动 / 重命名 / 共享 | |
| Disable (the Hide tick's label) | 停用 | as in 在此停用 |
| Present (workspace tick: being let in and seen there) | 可进入 | not 在场 (reads as an attendance check) |
| Request (tick); a request; Inbox | 请求; 请求; 收件箱 | 收件箱 only for the requests' Inbox |
| inbox (a session's: who may message it) | 消息接收范围 | its label reads 来自其他会话的消息 (`已设置会话的消息接收范围`); never 收件箱 |
| elevation (Admin for a while, given by a person) | 权限提升 | ask for Admin: 申请管理员权限 |
| Take back (an elevation) | 收回 | |
| Private | 私有 | |
| Override here / Disable here / Enable here | 在此覆盖 / 在此停用 / 在此启用 | |
| Disabled here: … (a state line) | 此处已停用：… | |
| from above, below (places) | 来自上级 / 下级 | |
| Settings; preferences | 设置; 偏好设置 | |
| Defaults; Session defaults | 默认值; 会话默认值 | |
| Instructions; Skills; Prompt templates | 指令; 技能; 提示词模板 | |
| tool; Coding tools; code mode | 工具; 编程工具; 代码模式 | |
| model; provider; compatible endpoint | 模型; 提供商; 兼容端点 | |
| key (API key); SSH key | 密钥; 密钥 | |
| plugin; Apply; Restart | 插件; 应用; 重启 | |
| sign in; sign out; a sign-in; invite | 登录; 退出登录; 登录; 邀请 | |
| account; password | 账号; 密码 | |
| machine; This device; server | 机器; 本设备; 服务器 | |
| folder; file; path; scratch folder | 文件夹; 文件; 路径; 临时文件夹 | |
| terminal; port forward | 终端; 端口转发 | |
| network; address (web); link | 网络; 网址; 链接 | |
| conversation; transcript | 对话; 对话记录 | |
| message; input; mention | 消息; 输入; 提及 | |
| run; turn | 运行; 轮次 | |
| context; compaction; handoff | 上下文; 压缩; 交接 | |
| cost | 费用 | |
| document; Markdown documents; widget; board | 文档; Markdown 文档; 小组件; 白板 | |
| board items | 元素 | 条目 stays for things |
| backup; recovery key | 备份; 恢复密钥 | |
| secret; vault | 机密; 保险库 | |
| archive; restore; pin | 归档; 恢复; 置顶 | |
| search; filter | 搜索; 筛选 | |
| repository; branch; commit; diff; review comment | 仓库; 分支; 提交; 差异; 评审意见 | |
| app; view; pane; tab; title bar | 应用; 视图; 窗格; 标签页; 标题栏 | |
| theme: System / Light / Dark; Browser language | 跟随系统 / 浅色 / 深色; 浏览器语言 | |
| home | 主页 | |
| policy; device policy | 策略; 设备策略 | |
| upload; download | 上传; 下载 | |
| New / Add / Remove / Delete | 新建 / 添加 / 移除 / 删除 | |
| Cancel / Close / Back / Done / Retry | 取消 / 关闭 / 返回 / 完成 / 重试 | |
| Copy / Copied; Loading…; Show more | 复制 / 已复制; 加载中…; 显示更多 | |
| online / offline; default | 在线 / 离线; 默认 | |
| You (an author, a presence name) | 你 | `${name}（你）` |
| inherit, inherited; Inherit things | 继承; 继承条目 | |
| kept by a file or policy | 由 … 管理 | |
| this machine's administrator | 系统管理员 | 管理员 is the Admin role |
| Radius agent (pi-env, a program) | Radius 代理程序 | Agent only for AI agents |
| entry (a stored record) | 记录 | 条目 stays for things |
| Conversation record (debug) | 对话数据记录 | 对话记录 is the transcript |
| host; port; proxy; daemon | 主机; 端口; 代理; 守护进程 | |
| home folder (`~`) | 主目录 | 主页 is the app's home |
| keyboard key; shortcut | 按键; 快捷键 | 密钥 only for keys that unlock |
| Steer / Queue; Queued (steer) | 插话 / 排队; 待插话 | 引导 reads as an onboarding tutorial |
| thinking level; detail level | 思考级别; 详细程度 | |
| comment; thread; resolve | 评论; 讨论; 解决 | review comment stays 评审意见 |
| revoke; approve / decline; expired | 撤销; 批准 / 拒绝; 已过期 | |
| turn plugins on / off | 启用 / 停用 | also a plugin's states (`已启用` / `已停用`, `正在启用…`); remote access, backups, tool switches, code mode, Inherit things, chat mode: 开启 / 关闭 |
| QR code | 二维码 | |
| durations | 毫秒 / 秒 / 分钟; combined `3 分 05 秒` | |
| Details (a label; "the details say") | 详细信息 | |
| reach (a machine, host or server) | 连接到 | `目前无法连接到该机器。`; reach this Pi (open it): 访问 |
| login (stored credentials) | 登录凭据 | a sign-in stays 登录 |
| computer | 电脑 | machine stays 机器 |
| address of a host (IP or name) | 地址 | a web address, a provider's or server's URL: 网址 |
| Home (a home folder, also on an SSH host) | 主目录 | |
| someone; a session (unnamed) | 某人; 某个会话 | |
| Here now (presence) | 当前在场 | |
| inherited (a state) | 已继承 | |
| here and below | 此处及下级 | |
| set by (a policy, a person); kept by | 由 … 设置; 由 … 管理 | set in a file: 在 … 中设置 |
| until (a date) | 有效期至 | until taken back: 直到被收回 |
| change (verb, cards included) | 更改 | Change model, Change session: 更换模型, 更换会话 |
| Edit as JSON | 以 JSON 格式编辑 | |
| sign-in code; enrollment code (Radius) | 验证码; 注册码 | |
| source (a plugin's); source text | 来源; 源码 | |
| pinned (a plugin source's version) | 已固定 | pinned sessions: 已置顶 |
| Clear (a board); clear (a choice) | 清空; 清除 | |
| Kill (a terminal); abort | 终止; 中止 | |
| a list joined in a sentence | 、 | |
| a value that may be Latin or Chinese next to Chinese text (a person, a place, a session, an app, a kind or plugin title, a file name) | the spacing helpers of `spacing.ts`: `afterHan` (Chinese before it), `beforeHan` (Chinese after it), `spaced` (both) | the space only beside Latin letters and digits; none before full-width punctuation (`停用${afterHan(title)}？`); a value always Latin (a path, a model, a port, a provider) keeps the fixed space; a slot (`/v1/web`'s `slot(index)`, a part of the page in the sentence) is a mark the helpers can't read: the page spaces it, not the catalog |
| backup target ("where backups go") | 备份目标 | 位置 is kept for places |
| status code; exit code; header (HTTP); login shell | 状态码; 退出码; 请求头; 登录 Shell | |
| diff layouts Unified / Split; Detached; revision | 统一 / 分栏; 分离头指针; 修订 | |
| "Leave it empty to …" | 留空则… | not 留空：… |
| Ink; a step in a board summary | 墨色; 次 (`3 次白板操作`) | |
| answer (an agent's); reply to a message | 回答; 回复 | |
| here; this machine; that machine; this computer | 此处; 此机器; 该机器; 这台电脑 | never 这里/那台; 此电脑 reads as Windows' This PC |
| switch X on and off | 开启或关闭 X | never 开关 as a verb |
| Thought; Note (a step's text) | 已思考; 说明 | 备注 reads as a memo |
| attach; attachment | 附加; 附件 | |
| a place's name in a sentence | “${place}” in full-width quotes | in a label or a row's line (`来自 ${place}`, `在 ${place} 中`): the spacing helper |
| Public address; shadowed (a plugin copy); set here | 公开网址; 被取代; 设于此处 | 覆盖 is Override here |
| Used up (a link); Being checked | 已用完; 正在检查 | |
| a path through the page in a sentence | in quotes: `请在“全局 → Radius 连接”中开启` | |
| give (a role) | 授予 | never 分配 (`授予角色`) |
| More for X (a row's ⋯ menu) | X 的更多操作 | not 更多结果 |
| request (an agent passing a value: a limit) | 指定 | 申请 only for asking a person |
| Name (a person's, in the profile) | 名字 | 名称 for things |
| sign out (someone or a sign-in) | 让 … 退出登录 | |
| a value typed as is, in a sentence | straight quotes, half-width spaces: `请写成 "<kind>:<key>"` | curly quotes invite typing them |
| CH (cache hit rate, a figure); follow-up (queued) | 命中; 后续消息 | |
| Dismiss (an upload's row) | 关闭 … 的上传提示 | |
| Doesn't work? | 遇到问题？ | |
| Sign in with X (a provider, Radius) | 登录 X | 使用 X 登录 reads as a third-party sign-in ("Sign in with Google") |
| Inference; Roaming (Radius's points); Reasoning (a model's) | 模型推理; 远程漫游; 支持推理 | bare 推理 / 漫游 are ambiguous (漫游: mobile roaming) |
| mode (a file's, in a diff) | 文件权限 | |
| Watching only (a terminal) | 仅查看 | 观看 reads as a livestream |
| Toggling plugins (a card without the plugins' names) | 更改插件状态 | 切换 reads as swapping one for another |
| turning on / off (a change waiting for Apply) | 待启用 / 待停用 | 正在… only for what runs now |
| what an invite link added (revoking it) | 权限 | not 内容 (reads as what the person made) |
| token counts (figures) | 200K, 1M (English compact form) | not 20万; dollars with "$", not "US$" (`currencyDisplay: "narrowSymbol"`) |
