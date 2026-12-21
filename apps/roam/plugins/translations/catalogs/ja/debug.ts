// Japanese catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 4 };

/** A span of milliseconds the way the trace shows it: 840ミリ秒, 2.4秒, 3分12秒. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))}ミリ秒`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)}秒`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)}分${formatNumber(Math.round((ms % 60_000) / 1000))}秒`;
}

export const catalog = {
	namespace: "pi.debug",
	locale: "ja",
	messages: {
		title: "セッション情報",
		loading: "読み込み中…",
		refresh: "更新",
		noAccess:
			"セッション情報を見るには、このセッションの編集者ロールが必要です。エージェントのプロンプトとセッションのすべてのストアを表示するためです。",
		conversation: "会話",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "メイン",
		copy: "コピー",
		copied: "コピーしました",
		none: "なし",
		yes: "はい",
		no: "いいえ",
		tabOverview: "概要",
		tabTrace: "トレース",
		tabPrompt: "プロンプト",
		tabContext: "コンテキスト",
		tabTasks: "タスク",
		tabData: "データ",
		tabs: "セッション情報のセクション",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => formatNumber(n, COMPACT),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `約${formatNumber(n, COMPACT)}トークン`,
		chars: (n: number) => `${formatNumber(n)}文字`,
		entry: (n: number) => `エントリー${formatNumber(n)}`,

		// Overview
		session: "セッション",
		sessionId: "セッションID",
		mainConversation: "メインの会話",
		model: "モデル",
		modelProvider: "モデルプロバイダー",
		thinking: "思考",
		location: "作業場所",
		conversations: "会話",
		runState: "実行",
		lastActivity: "最終アクティビティ",
		workerProcess: "ワーカープロセス",
		pid: "プロセスID",
		runtime: "ランタイム",
		uptime: "稼働時間",
		memory: "メモリ（RSS）",
		heap: "JavaScriptヒープ",
		heapOf: (used: number, total: number) => `${formatBytes(used)} / ${formatBytes(total)}`,
		storage: "ストレージ",
		folder: "フォルダー",
		storageNote:
			"ワーカー専用のフォルダーです。そのストアにはDurableの会話、エントリー、ドキュメント、タスクが保存されます。",
		durable: "Durable",
		scheduling: "スケジューリング",
		workToRun: "実行待ちの作業",
		nextWake: "次回のウェイクアップ",
		liveTasks: "アクティブなタスク",
		submissions: "キュー済み・配置済みの入力",
		usage: "使用量",
		usageNote: "すべての会話のモデル呼び出しです。失敗したもの、中止されたものも含みます。",
		input: "入力",
		output: "出力",
		cacheRead: "キャッシュ読み取り",
		cacheWrite: "キャッシュ書き込み",
		cost: "コスト",
		runSettings: "実行の設定",

		// Trace
		runs: "実行",
		modelCalls: "モデル呼び出し",
		toolCalls: "ツール呼び出し",
		errors: "エラー",
		cacheHit: "キャッシュヒット",
		contextPerRequest: "リクエストごとのコンテキスト",
		contextPerRequestNote:
			"各モデル呼び出しの入力トークンです。濃い部分はプロバイダーのキャッシュから読み取られました。",
		contextBar: (n: number, cached: number) =>
			`${formatNumber(n, COMPACT)}トークン、うち${formatNumber(cached, COMPACT)}トークンはキャッシュから`,
		earlierRun: "読み込んだエントリーより前に開始",
		loadEarlier: "以前のエントリーを読み込む",
		noEntries: "まだ何もありません。",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `${set.join("・")}を設定` : undefined,
				removed.length > 0 ? `${removed.join("・")}を削除` : undefined,
				toolsAdded > 0 ? `ツールを${formatNumber(toolsAdded)}個追加` : undefined,
				toolsRemoved > 0 ? `ツールを${formatNumber(toolsRemoved)}個削除` : undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "プロンプトを変更" : `プロンプトを変更：${parts.join("、")}`;
		},
		compacted: "コンテキストを圧縮",
		reset: "コンテキストをリセット",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "スクリプトが行った呼び出しです。所要時間を順番に並べています。",
		started: "開始",
		took: "所要時間",
		stopReason: "停止理由",
		respondedAs: "応答モデル",
		api: "API",
		reasoning: "推論",
		text: "テキスト",
		thinkingChars: "思考",
		calls: "呼び出し",
		call: "呼び出し",
		outcome: "結果",
		ok: "OK",
		failed: "失敗",
		unfinished: "未完了",
		arguments: "引数",
		role: "ロール",
		called: "呼び出し日時",
		noResultYet: "結果待ち",
		noResultYetNote: "まだ結果がありません。実行中か、応答する前に実行が停止しました",
		images: "画像",
		error: "エラー",
		showEntry: "エントリーを表示",
		hideEntry: "エントリーを非表示",
		task: "タスク",

		// Prompt
		promptInEffect: "有効なシステムプロンプト",
		promptNote:
			"コンテキスト内のpi.systemエントリーから再構成したものです。モデルに送られた内容そのものを、送られた順に表示します。",
		sectionCount: (n: number) => `${formatNumber(n)}セクション`,
		copyPrompt: "プロンプトをコピー",
		toolsInEffect: "有効なツール",
		toolCount: (n: number) => `ツール${formatNumber(n)}個`,
		renderedNothing: "エージェントが描画するセクションのうち、現在何も表示しないもの",
		agent: "エージェント",
		workingFolder: "作業フォルダー",
		turnLimit: "ターン上限",
		instructions: "指示",
		compaction: "圧縮",
		extensions: "拡張機能",
		offered: "モデルに提供",
		callable: "スクリプトから呼び出し可能",
		hooks: "フック",
		systemEntries: "システムエントリー",

		// Context
		nextRequest: "次のリクエストのコンテキスト",
		contextNote:
			"サイズは文字数から推定しています（1トークンあたり約4文字）。最後のリクエストのトークン数はプロバイダーの値です。",
		startsAt: "開始位置",
		start: "会話の先頭",
		lastRequest: "最後のリクエスト",
		messages: "メッセージ",
		roleSystem: "システム",
		roleUser: "ユーザー",
		roleAssistant: "アシスタント",
		roleToolResult: "ツールの結果",
		tool: "ツール",
		size: "サイズ",

		// Tasks
		tasksNote:
			"Durableのアクティブなタスクを、変化に合わせて表示します。各実行の生成、ツール呼び出し、圧縮、サブエージェントです。",
		noTasks: "アクティブなタスクはありません。実行中や待機中の処理もありません。",
		state: "状態",
		background: "バックグラウンド",
		aborting: "中止処理中",
		scheduler: "スケジューラー",
		blocked: (reason: string) => `ブロック中：${reason}`,
		waitingOn: (tasks: readonly string[]) => `${tasks.join("、")}を待機中`,
		sleepingUntil: (at: number) => `${formatTime(at, CLOCK)}までスリープ中`,

		// Data
		documents: "ドキュメント",
		record: "会話の記録",
		agentThing: "エージェントのアイテム（サーバーの行）",
		entries: "エントリー",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
