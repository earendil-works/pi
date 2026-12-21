// Japanese catalog for pi.transcript.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/transcript";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const TOKENS: Intl.NumberFormatOptions = {
	notation: "compact",
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
};
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 0 };
const KILODOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	notation: "compact",
	maximumFractionDigits: 1,
};
const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const FRACTION: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumSignificantDigits: 2 };
const PERCENT: Intl.NumberFormatOptions = { style: "percent" };
/** An amount as exact as it is worth reading: "$12.40", "$0.031", "$0.00". */
function exactDollars(amount: number): string {
	return formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);
}

/** `why` ending as a sentence does: a reason given as words gets its full stop, one given as a sentence keeps its own. */
function sentence(why: string): string {
	return /[。！？.!?]$/.test(why) ? why : `${why}。`;
}

export const catalog = {
	namespace: "pi.transcript",
	locale: "ja",
	messages: {
		sessionView: "会話",
		denied: "この会話を読み取る権限がありません。",
		missing: "この会話はここにありません。",
		messageUnavailable: "このメッセージは利用できません。",
		composerUnavailable: "ここからこの会話には送信できません。",
		loading: "読み込み中…",
		loadingConversation: "会話を読み込み中…",
		earlier: "以前のメッセージ",
		loadingEarlier: "以前のメッセージを読み込み中…",
		start: "会話の始まり",
		gap: "さらに読み込む",
		conversationFailed: "会話を読み込めませんでした。",
		revealFailed: "このメッセージを読み込めませんでした。",
		findingMessage: "メッセージを検索中…",
		earlierFailed: "以前のメッセージを読み込めませんでした。",
		gapFailed: "これらのメッセージを読み込めませんでした。",
		toEnd: "末尾へスクロール",
		copyAnswer: "回答をコピー",
		copied: "コピーしました",
		thought: "思考",
		note: "メモ",
		compacted: "コンテキストを圧縮済み",
		handoff: "コンテキストを引き継ぎ済み",
		viewSummaryLabel: "コンテキストを圧縮済み、要約を表示",
		viewNoteLabel: "コンテキストを引き継ぎ済み、メモを表示",
		compactionSummary: "圧縮の要約",
		handoffNote: "引き継ぎメモ",
		summaryTab: (entry: number) => `要約 #${entry}`,
		handoffTab: (entry: number) => `引き継ぎ #${entry}`,
		reset: "新しいコンテキスト",
		compacting: "コンテキストを圧縮中…",
		cancelCompaction: "キャンセル",
		cancelCompactionLabel: "圧縮をキャンセル",
		stopped: "停止",
		answerFailed: "回答に失敗しました",
		runFailed: "実行は回答なしで終了しました",
		pickModel: "モデルを選択",
		used: (tool: string, count: number) => (count === 1 ? `${tool}を使用` : `${tool}を${formatNumber(count)}回使用`),
		failures: (count: number) => `${formatNumber(count)}件失敗`,
		working: "作業中…",
		thinking: "思考中…",
		steps: (count: number) => `${formatNumber(count)}ステップ`,
		stepTime: (ms: number) =>
			ms < 1000
				? `${Math.round(ms)}ミリ秒`
				: ms < 10_000
					? `${(Math.floor(ms / 100) / 10).toFixed(1)}秒`
					: ms < 60_000
						? `${Math.floor(ms / 1000)}秒`
						: `${Math.floor(ms / 60_000)}分${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}秒`,
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds}秒` : `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, "0")}秒`,
		joined: (parts: readonly string[]) => parts.join("、"),
		running: (tool: string) => `${tool}を実行中`,
		statusParked: "待機中",
		statusError: "失敗",
		statusInterrupted: "中断",
		statusCancelled: "キャンセル済み",
		ranScript: "スクリプトを実行",
		runningScript: "スクリプトを実行中",
		questionAsked: "エージェントが質問",
		questionAsking: "質問中",
		elevationAsked: "エージェントが管理者権限をリクエスト",
		elevationAsking: "管理者権限をリクエスト中",
		elevationDropped: "エージェントが管理者権限を放棄",
		elevationDropping: "管理者権限を放棄中",
		elevationEndedPlain: "エージェントの管理者権限が終了しました",
		elevationExpired: (place: string) => `${place}でのエージェントの管理者権限が期限切れで終了しました`,
		elevationTakenBack: (place: string) => `${place}でのエージェントの管理者権限が取り消されました`,
		elevationTakenBackBy: (place: string, by: string) =>
			`${by}が${place}でのエージェントの管理者権限を取り消しました`,
		elevationRemoved: (place: string) => `場所が削除されたため、${place}でのエージェントの管理者権限が終了しました`,
		thingRequested: "エージェントがアイテムをリクエスト",
		thingRequesting: "アイテムをリクエスト中",
		questionReply: "質問への回答",
		questionResolved: "質問に回答済み",
		questionDeclined: "質問は拒否済み",
		questionExpired: "質問は期限切れ",
		questionClosed: "質問は終了",
		requestReply: "リクエストの更新",
		requestStatusResolved: "リクエストは解決済み",
		requestStatusDeclined: "拒否済み",
		requestStatusExpired: "期限切れ",
		requestStatusClosed: "終了",
		answerYes: "はい",
		answerNo: "いいえ",
		answerAllow: "許可",
		settledAnswered: "回答済み",
		ranScripts: (count: number) => (count === 1 ? "スクリプトを実行" : `スクリプトを${formatNumber(count)}回実行`),
		scriptCalls: (count: number, failed: number) =>
			`呼び出し${formatNumber(count)}回${failed === 0 ? "" : `、${formatNumber(failed)}件失敗`}`,
		script: "スクリプト",
		output: "出力",
		stepsTitle: "ステップ",
		stepsEmpty: "トランスクリプトでエージェントの実行を選択すると、そのステップが表示されます。",
		runFurther: "この実行は会話のさらに前にあります。",
		loadEarlier: "以前のメッセージを読み込む",
		runGone: "この実行はこの会話にありません。",
		input: "入力",
		error: "エラー",
		images: (_count: number) => "画像",
		noOutput: "出力はありません。",
		outputNotKept: "この呼び出しの出力は、終了後は保持されません。",
		runningNow: "実行中…",
		copy: "コピー",
		detailGroup: "トランスクリプト",
		detail: "詳細レベル",
		detailHint: "各ターンをトランスクリプトにどこまで表示するか",
		detailLevel: (level: number): string =>
			level === 1 ? "回答のみ" : level === 2 ? "標準" : level === 3 ? "思考を含む" : "すべてのステップ",
		message: "メッセージ",
		placeholder: "Piにメッセージ…",
		placeholderTo: (name: string) => `${name}にメッセージ…`,
		placeholderChat: "ここにいるユーザーにメッセージ… @PiでPiに質問",
		chatMode: "チャットモード",
		chatModeOn:
			"チャットモードオン：メッセージはここにいるユーザーに送られます。@PiとメンションするとPiに質問できます。",
		chatModeOff: "チャットモードオフ：メッセージはPiに送られます。",
		chatMessage: "チャット",
		noModelChosen: "モデルが選択されていません",
		chooseModel: "モデルを選択",
		restoresSubagent: "送信するとこのサブエージェントが復元されます",
		send: "送信",
		steer: "割り込み",
		queue: "キューに追加",
		sendToPi: "Piに送信",
		sendToPeople: "ユーザーに送信",
		stop: "停止",
		sendCommand: "メッセージを送信",
		queueCommand: "メッセージをキューに追加",
		sendOtherCommand: "チャットモードではPiに、それ以外ではユーザーに送信",
		chatModeCommand: "チャットモードのオン/オフを切り替え",
		stopCommand: "エージェントを停止",
		stopRun: "実行を停止",
		detailCommand: "詳細レベル…",
		compactCommand: "コンテキストを圧縮…",
		compactTitle: "要約へのカスタム指示（任意）",
		compactNow: "今すぐ圧縮",
		compactWith: (instructions: string) => `次の指示で圧縮：${instructions}`,
		commandsTitle: "コマンド",
		compactHint: "[指示] · セッションのコンテキストを手動で圧縮",
		close: "閉じる",
		draftNotSaved:
			"この下書きはこのデバイスに保存できません。ブラウザーのストレージがいっぱいか、無効になっています。",
		suggestions: "候補",
		nothingFound: "見つかりません",
		searching: "検索中…",
		goInto: "このフォルダーを開く",
		more: "その他",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}、${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}、${what}：${warning}`,
		mentionOpensAfter: (what: string) => `、${what}`,
		mentionOpensAfterWarned: (what: string, warning: string) => `、${what}：${warning}`,
		unavailable: "Piはこれを読み取れません",
		notRead: "Piはこれを読み取れませんでした",
		pasted: "貼り付け",
		pastedText: "貼り付けたテキスト",
		lines: (count: number) => `${formatNumber(count)}行`,
		quoted: "引用した回答：",
		quotedShort: "引用：",
		quotedResponse: "引用した回答",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}、${description}、選択済み。${key}キーで外せます`,
		chipRemoved: (name: string) => `${name}を外しました`,
		quote: "引用",
		upload: "アップロード",
		uploadedFile: "ファイル",
		attach: "ファイルを添付",
		uploading: (name: string) => `${name}をアップロード中`,
		uploadFailedTip: (why: string) => `アップロードに失敗しました：${why}`,
		fileSize: (bytes: number) => formatBytes(bytes),
		uploadsAtSend: "送信時にアップロード",
		sendingOnce: (files: number) => `ファイル${formatNumber(files)}個のアップロード完了後に送信`,
		attachNothing: "ここではファイルを受け付けていません",
		handedUploading: "ファイルをアップロード中…",
		handedSending: "送信中…",
		handedNotSent: "セッションは作成されましたが、このメッセージを送信できませんでした。",
		didntUpload: (failed: readonly { readonly name: string; readonly why: string }[]) =>
			failed.length === 1
				? `${failed[0]?.name}をアップロードできませんでした：${sentence(failed[0]?.why ?? "")}`
				: `ファイル${formatNumber(failed.length)}個をアップロードできませんでした：${failed.map(({ name, why }) => `${name}（${why}）`).join("、")}。`,
		retry: "再試行",
		retryGone: "アップロード先がここでは利用できなくなりました。もう一度添付してください",
		uploadStranded: (names: readonly string[]) =>
			names.length === 1
				? `未送信：${names[0]}のアップロードは更新前に始まりました。アップロードが完了してから送信するか、外してください。`
				: `未送信：${names.join("、")}のアップロードは更新前に始まりました。アップロードが完了してから送信するか、外してください。`,
		uploadUnheld: (names: readonly string[]) =>
			names.length === 1
				? `未送信：${names[0]}は更新前に添付されました。もう一度添付するか、外してください。`
				: `未送信：${names.join("、")}は更新前に添付されました。もう一度添付するか、外してください。`,
		leftOut: (names: readonly string[], limit: string) =>
			`ファイル${formatNumber(names.length)}個を添付できませんでした：${names
				.map((name) => `${name}は${limit}を超えています`)
				.join("、")}。`,
		dropFiles: "ドロップしてファイルを添付",
		dropMentions: "ドロップしてメンション",
		modelRefused: (name: string, reason: string) => `${name}を選択できませんでした：${reason}`,
		levelRefused: (level: string, reason: string) => `思考レベル${level}を設定できませんでした：${reason}`,
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `昨日 ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)} ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)} ${formatTime(at, CLOCK)}`,
		you: "自分",
		messageRole: "メッセージ",
		someone: "不明なユーザー",
		anAgent: "エージェント",
		subagentFailed: (name: string) => `${name} · 失敗`,
		openSubagent: (name: string) => `${name}を開く`,
		subagentStopped: (name: string) => `${name} · 停止`,
		showMore: "さらに表示",
		showLess: "折りたたむ",
		imageOf: (index: number, count: number) => `画像${formatNumber(index)}/${formatNumber(count)}`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		pictureFailed: "画像を読み込めませんでした。",
		pictureCount: (index: number, count: number) => `${formatNumber(index)}/${formatNumber(count)}`,
		pictureActions: "操作",
		pictureDownload: "ダウンロード",
		pictureOpen: "タブで開く",
		pathChoose: "どれを開きますか？",
		pathNotFound: (path: string, folder: string) => `${folder}以下に${path}という名前のものはありません。`,
		pathNotThere: (path: string) => `${path}は存在しません。`,
		pathPartial: "フォルダーが大きいため、検索で見つからなかったものがある可能性があります。",
		itemOpen: (name: string) => `${name}を開く`,
		itemNotAvailable: "利用できません",
		pictureClose: "閉じる",
		picturePrevious: "前の画像",
		pictureNext: "次の画像",
		queuedSteer: "待機中（割り込み）",
		queuedFollowUp: "待機中（フォローアップ）",
		editQueued: "編集",
		cancelQueued: "キャンセル",
		queuedGone: "そのメッセージはすでにキューにありません。",
		contextSize: (size: number | null) => `/${size === null ? "–" : formatNumber(size, TOKENS)}`,
		contextFigureName: (used: number, size: number | null) =>
			size === null
				? `コンテキスト：${formatNumber(used)}トークン`
				: `コンテキスト：${formatNumber(size)}トークン中${formatNumber(used)}トークン使用`,
		contextName: "コンテキスト",
		contextUnknownName: "コンテキスト：以前のメッセージが読み込まれるまで不明",
		contextShare: (share: number) => `${formatNumber(share, PERCENT)}使用`,
		contextUsed: "使用済み",
		contextFree: "空き",
		contextOf: (size: number) => `/ ${formatNumber(size, TOKENS)}`,
		tokenCount: (count: number) => formatNumber(count, TOKENS),
		cacheFigure: (rate: number | null) => `CH ${rate === null ? "–" : formatNumber(rate, PERCENT)}`,
		cacheFigureName: (rate: number | null) =>
			rate === null
				? "キャッシュヒット率：まだリクエストがありません"
				: `キャッシュヒット率：${formatNumber(rate, PERCENT)}`,
		cacheName: "キャッシュヒット率",
		cacheTitle: "キャッシュヒット率（最新のリクエスト）",
		cacheRead: "キャッシュから読み取り",
		cacheWritten: "キャッシュに書き込み",
		cacheMissed: "キャッシュなし",
		cacheConversation: "この会話",
		share: (share: number) => formatNumber(share, PERCENT),
		costLessThan: (amount: number) => `<${formatNumber(amount, CENTS)}`,
		costCents: (amount: number) => formatNumber(amount, CENTS),
		costDollars: (amount: number) => formatNumber(amount, DOLLARS),
		costCompact: (amount: number) => formatNumber(amount, KILODOLLARS),
		costFigureName: (amount: number) => `この会話のコスト：${exactDollars(amount)}`,
		costName: "コスト",
		costTitle: "コスト（この会話）",
		costInput: "入力",
		costOutput: "出力",
		costCacheRead: "キャッシュ読み取り",
		costCacheWrite: "キャッシュ書き込み",
		costLast: "直前の回答",
		money: (amount: number) => exactDollars(amount),
		noFigure: "–",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
