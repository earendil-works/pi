# Japanese: style and glossary

How the Japanese catalogs read, so every catalog reads as one app: the first pass an agent writes, the texts an agent
adds with a new key, and a translator's corrections all follow it. A term it lacks: choose the most common Japanese
software term, use it everywhere, and add it here in the same change. The README's "Translating" says how the work
goes.

## Style

- **Register:** polite form (です・ます) for sentences: notes, explanations, errors, confirmations. Short labels
  (buttons, menu items, column headings, tick labels, titles) are nouns or noun phrases, no です/ます:
  `Save` → `保存`, `Rename` → `名前を変更`, `Sign out` → `サインアウト`, `Delete session` → `セッションを削除`.
- **Questions in confirmations:** `Delete "${name}"?` → `「${name}」を削除しますか？`
- **Errors and refusals:** polite and plain: `You may not read that meter.` → `このメーターを読み取る権限がありません。`
- **No pronouns** where Japanese leaves them out: no あなた. `your settings` → `設定` or `自分の設定` where the
  contrast matters.
- **Punctuation:** full-width in Japanese text: `、` `。` `「」` (quoting names and titles) `（）` `？` `！` `：`.
  An English colon joining two clauses becomes two sentences or `〜ため、`, never `：`; `：` stays only after a label
  or state that introduces a value (`読み取り元：`, `ロールの付与先：${name}`, `ここでは無効：…`). No sentence-final `。`
  on labels and titles; a full sentence ends with `。`. Ellipsis: `…`.
- **Spacing:** no space between Japanese and Latin letters or digits: `Gitブランチ`, `3件`, `${name}を削除`. A
  number and a Latin unit keep theirs: `${size} KB`.
- **already:** すでに, never 既に.
- **here and below:** ここと下位 (never この場所と下位). A "Disabled here" line whose agents get no tools:
  `ここでは無効：ここと下位のエージェントには…が提供されません。`
- **Cards** (a tool call's line): no ます; done and under way as `…済み` / `…中`, or a plain phrase and `…中`
  (`ボードを作成` / `ボードを作成中`).
- **Katakana:** long vowel mark kept: ユーザー, フォルダー, サーバー, プロバイダー, ブラウザー, メンバー, パラメーター,
  コンピューター, エディター.
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, GitHub, npm, Node,
  AGENTS.md, JSON, URL, HTTP, API, OAuth; file names, commands, keys, anything in backticks; keyboard keys (Esc,
  Enter, ⌘K).
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where Japanese grammar needs
  it. A sentence is one message with its values as parameters (a card's verb takes its object: `Opened by ${person}` →
  `${person}が開始`); where the code still builds a text from pieces in English order, phrase each piece to read whole and
  report it, never a dangling label.
- **Counts:** Japanese has no plural: one text for every count, with a counter: 件 (items, results, messages,
  changes, commits, comments, errors), 個 (things in general, files, plugins, models), 台 (machines), 人 (people), 回
  (times), 行 (lines), 文字 (characters), か所 (places), 日/時間/分/秒; a parameter the text no longer needs keeps
  its place as `_count`. Numbers
  through the same helper the English or German uses (`formatNumber(n)`), so they get the reader's separators.
- **Dates and times:** the same helpers and `Intl` options as the German catalog (`formatTime(at, OPTIONS)`): the
  page's language formats them in Japanese. Relative words: 今日, 昨日, たった今, `${n}分前`.
- **Money, bytes, percentages:** the same `Intl` options and helpers as the German catalog.

## Glossary

| English | Japanese | Notes |
| --- | --- | --- |
| Pi (one installation) | Pi | never translated |
| Global (the top place) | グローバル | |
| workspace | ワークスペース | |
| place (a workspace or Global) | 場所 | |
| project | プロジェクト | |
| session | セッション | |
| thing | アイテム | anything kept in a place: a document, a login, a setting |
| kind (of thing) | 種類 | |
| configuration (a kind someone sets up) | 構成 | |
| agent; main agent; subagent | エージェント; メインエージェント; サブエージェント | |
| agent network | エージェントネットワーク | |
| Agent to agent (the plugin, its tools) | エージェント間通信 | |
| person, people | ユーザー | |
| member | メンバー | |
| owner | オーナー | |
| group | グループ | |
| role | ロール | |
| Viewer / Participant / Editor / Admin (rungs) | 閲覧者 / 参加者 / 編集者 / 管理者 | |
| None (no role) | なし | |
| tick (one right) | 権限 | |
| Read / Write / Use / Edit (tick labels) | 読み取り / 書き込み / 使用 / 編集 | |
| Make / Move / Rename / Share (ticks) | 作成 / 移動 / 名前の変更 / 共有 | |
| Present (workspace tick: being let in and seen there) | 参加 | |
| Request (tick); a request; Inbox | リクエスト; リクエスト; 受信トレイ | |
| elevation (Admin for a while, given by a person) | 権限昇格 | ask for Admin: 管理者権限をリクエスト |
| Take back (an elevation) | 取り消す | |
| Private (a place rows from above stop at) | 非公開 | |
| Override here / Disable here / Enable here | ここで上書き / ここで無効化 / ここで有効化 | |
| from above, below (places) | 上位から / 下位 | |
| Settings | 設定 | |
| preference(s) | 環境設定 | the person's own settings |
| Defaults; Session defaults | 既定値; セッションの既定値 | |
| Instructions | 指示 | |
| Skills; Prompt templates | スキル; プロンプトテンプレート | |
| AGENTS.md files | AGENTS.mdファイル | |
| tool; Coding tools | ツール; コーディングツール | |
| code mode | コードモード | |
| model; provider; model provider | モデル; プロバイダー; モデルプロバイダー | |
| compatible endpoint | 互換エンドポイント | |
| key (API key) | キー | APIキー where English says API key |
| plugin; Plugins page | プラグイン; プラグインページ | |
| Apply; Restart | 適用; 再起動 | |
| sign in; sign out; a sign-in (one signed-in browser) | サインイン; サインアウト; サインイン | |
| invite; invite link | 招待; 招待リンク | |
| machine; This device | マシン; このデバイス | |
| folder; file | フォルダー; ファイル | |
| terminal | ターミナル | |
| port forward | ポート転送 | |
| conversation; transcript | 会話; トランスクリプト | |
| message; input | メッセージ; 入力 | |
| mention | メンション | |
| run (agent's work for one input); turn | 実行; ターン | |
| context; compaction; handoff | コンテキスト; 圧縮; 引き継ぎ | |
| token; cost | トークン; コスト | |
| document; Markdown documents | ドキュメント; Markdownドキュメント | |
| widget; board | ウィジェット; ボード | |
| backup; recovery key | バックアップ; 回復キー | |
| secret; vault | シークレット; 保管庫 | |
| archive; restore | アーカイブ; 復元 | |
| pin; unpin | ピン留め; ピン留めを外す | |
| search | 検索 | |
| branch; commit; diff; review comment | ブランチ; コミット; 差分; レビューコメント | |
| app; view; pane; tab | アプリ; ビュー; ペイン; タブ | |
| title bar | タイトルバー | |
| theme: System / Light / Dark | システム / ライト / ダーク | |
| Browser language | ブラウザーの言語 | |
| home | ホーム | |
| New, + New | 新規, ＋ 新規 | keep the English symbol `+` |
| Add / Remove / Delete | 追加 / 削除 / 削除 | Remove from a list: 外す where nothing is deleted |
| Cancel / Close / Back / Done / OK | キャンセル / 閉じる / 戻る / 完了 / OK | |
| Copy / Copied | コピー / コピーしました | |
| Loading… | 読み込み中… | |
| Show more | さらに表示 | |
| connected / disconnected / offline | 接続済み / 切断 / オフライン | |
| --- | --- | --- |
| Disabled here: … (a state line) | ここでは無効：… | |
| Disable (the Hide tick's label) | 無効化 | as in ここで無効化 |
| done / under way (cards) | …済み / …中; phrases plain / …中 | no ます on cards |
| You (author, presence) | 自分, `${name}（自分）` | |
| SSH key, public key, host key | 鍵, 公開鍵, ホスト鍵 | キー stays for API keys |
| location (machine and folder) | 作業場所 | 場所 is a place |
| scratch folder | 作業用フォルダー | |
| policy, device policy | ポリシー, デバイスポリシー | |
| repository, path, upload | リポジトリ, パス, アップロード | |
| Retry, Filter, Reset | 再試行, 絞り込み, リセット | |
| board items | 要素 | アイテム stays for things |
| thinking level | 思考レベル | |
| Steer / Queue | 割り込み / キューに追加 | |
| counters | 個 (files, plugins, models), 件 (changes, commits, comments, errors), 台 (machines), 人, 回, か所 | |
| Show / Hide (a toggle; hide a list, an entry) | 表示 / 非表示 | never 隠す; Hide hidden files: 隠しファイルを非表示 |
| Clear (a setting, a search, comments) | クリア | |
| Clear (a board: erase its items) | 消去 | |
| More (the next page of a list) | さらに表示 | Load more: さらに読み込む |
| More (a menu of further actions) | その他 | |
| Open Plugins (the Plugins page) | プラグインページを開く | |
| Start app (the app everyone lands on) | スタートアプリ | start screen: スタート画面 |
| New (unseen, a badge) | 新着 | 新規 is for making something |
| archived (state); Nothing archived. | アーカイブ済み; アーカイブ済みのものはありません。 | |
| Replace (a button) | 置き換え | |
| request states: Waiting / Answered / Resolved / Declined / Expired / Withdrawn / Closed | 回答待ち / 回答済み / 解決済み / 拒否済み / 期限切れ / 取り下げ済み / 終了 | a port forward's Closed: 終了 too |
| answer, response (to a request, by a person) | 回答 | a program, server or provider answering: 応答 |
| revoke (an invite link, access) | 取り消す | cards: 招待リンクを取り消し, …取り消し中 |
| See (tick label) | 閲覧 | as Look; Read stays 読み取り |
| See which … are on (tick label) | どの…がオンかを確認; オンの…を確認 | |
| Use the tools switched on (tick label) | オンのツールを使用 | |
| on / off (a switch, a tool switched on) | オン / オフ; オン/オフを切り替え | written オン/オフ, never オン・オフ; Enable / Enabled (a plugin, an inherited thing): 有効化 / 有効 |
| Configure (tick label) | 設定の変更 | |
| Reading… (files being read) | 読み取り中… | Loading… stays 読み込み中… |
| entry (a conversation's, Durable's) | エントリー | an entry in models.json: 項目 |
| Copied (a file's Git status) | コピー | the toast after copying: コピーしました |
| login (a stored credential) | ログイン情報 | sign in stays サインイン |
| someone / a session (name unknown) | 不明なユーザー / 不明なセッション | |
| works on (a machine or folder) | 作業する | 動作 is for programs and servers |
| meanwhile (a change during an action) | 途中で / 操作中に / 編集中に | never a bare その間に |
| Load more (with a noun) | ＜noun＞をさらに表示 | |
| live task (Durable's); Rendered (Markdown) | アクティブなタスク; レンダリング表示 | |
| no longer here (a machine, an account) | ここにはもうない… | never 存在しなくなった |
| Switch … and change … (tick label); See which … run | …のオン/オフと…の変更; …を確認 | |
| the agent's answer | 回答 | never 返答 |
| counts in card summaries | object + を + count + verb (`ロールを3件変更`) | never `3件のロールを変更` |
| Kill (a terminal); Show less | 強制終了; 折りたたむ | |
| Settled; You already answered | 解決済み; 自分が回答済み | |
| Try again (sign-in); Retry | もう一度試す; 再試行 | |
| Ends (an elevation); When I take it back | 終了時期; 自分で取り消したとき | |
| roster group | 同期されたグループ | |
| lock states: Held closed; Not in force | 利用不可のまま; 未適用 | |
| a colon joining two clauses in an explanation | two sentences or `〜ため、` | not `：` |
| a session's inbox (agent to agent: who may message a session) | メッセージ受信設定; its Settings heading: 他のセッションからのメッセージ | never 受信トレイ, the requests' Inbox; cards: セッションのメッセージ受信設定を読み取り / 変更 |
| its own messages (a session's) | このセッションが送ったメッセージ | 自分 is the reader |
| Remove (a card, done): a role; a member from a group | ロールを解除; メンバーを除外 | 外す reads as a command on a card |
| can't be removed or moved (a fixed thing) | 外したり移動したりはできません | nothing would be deleted |
| a run summary's part where the English drops the count at 1 ("Ran a command", "Used read") | no count at 1: `コマンドを実行`, `readを使用`; else `コマンドを${n}件実行` | "once" and "one" in the English keep `1回` / `1件` |
| `${role}` access (a request's title) | `${role}ロール` | |
| privacy (a heading) | 非公開設定 | |
| Pending (no result yet) | 結果待ち | 保留中 means put on hold |
| file states (Git): Renamed / Type changed | 名前変更 / 種類変更 | nouns, not the button form 名前を変更 |
| not removed everywhere yet (a plugin turned off) | まだ一部で停止していません | not 削除: no files go |
