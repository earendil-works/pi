// Japanese catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "ja",
	messages: {
		connectedApps: "接続済みのアプリ",
		intro: (days: number) =>
			`MCPクライアントをワークスペースに接続し、自分に代わって操作できるようにします。自分に許可されていない操作は、クライアントにもできません。トークンは${formatNumber(days)}日間使用しないと失効します。`,
		yourApps: "自分のアプリ",
		noApps: "接続済みのアプリはありません。",
		connectApp: "アプリを接続…",
		thisPi: "このPi",
		allowGuests: "ゲストにアプリの接続を許可",
		guestPolicy:
			"オフにすると、アプリを接続できるのはオーナーだけになります。ゲストがすでに接続したアプリは、再びオンにするまで一時停止します。",
		paused:
			"オーナーがゲストによるアプリの接続をオフにしました。接続済みのアプリは一時停止中ですが、アクセス権は引き続き取り消せます。",
		appLimit: (limit: number) =>
			`別のアプリを接続するには、先にいずれかのアプリのアクセス権を取り消してください。接続できるアプリは最大${formatNumber(limit)}個です。`,
		connectTitle: "アプリを接続",
		appName: "アプリ名",
		workspace: "ワークスペース",
		chooseWorkspace: "ワークスペースを選択…",
		searchWorkspaces: "ワークスペースを検索",
		noWorkspaces: "利用できるワークスペースはありません。",
		noMatches: "一致するものはありません。",
		role: "ロールの上限",
		viewer: "閲覧者",
		participant: "参加者",
		editor: "編集者",
		admin: "管理者",
		readOnly: "読み取り専用",
		readOnlyHint: "ロールに変更権限があっても、アプリは変更を加えられません。",
		descendants: "下位のワークスペースも含める",
		limit: "このアプリに必要な最小限のアクセス権を選んでください。トークンは一度しか表示されません。",
		connect: "接続",
		setup: (name: string) => `${name}を設定`,
		direct:
			"localhostまたは信頼できるHTTPS接続で、このPiに直接接続してください。リレー経由の接続には対応していません。",
		instructions:
			"MCPクライアントで「Streamable HTTP」を選択し、このサーバーURLを使用してください。Authorizationヘッダーの値には、Bearer、半角スペース、トークンの順に入力してください。",
		serverUrl: "サーバーURL",
		copyUrl: "サーバーURLをコピー",
		token: "アプリのトークン",
		copyToken: "トークンをコピー",
		copied: "コピーしました",
		copyFailed: "コピーできませんでした。テキストを選択して手動でコピーしてください。",
		once: "閉じる前に、アプリのシークレットストアにトークンを保存してください。再表示はできません。URLやチャットには絶対に入力しないでください。",
		done: "完了",
		below: (place: string) => `${place}と下位`,
		roleLimit: (role: string) => `${role}まで`,
		readLimit: (role: string) => `${role}まで · 読み取り専用`,
		neverUsed: "未使用",
		lastUsed: (at: number) => `最終使用：${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `${name}のアクセス権を取り消す`,
		revokeTitle: (name: string) => `「${name}」のアクセス権を取り消しますか？`,
		revokeHint: "このトークンは使えなくなります。過去のアクティビティは引き続きここに表示されます。",
		revoke: "取り消す",
		revoked: (name: string) => `${name}のアクセス権を取り消しました`,
		activity: "最近のアクティビティ",
		noActivity: "アプリのアクティビティはまだありません。",
		started: (at: number) => `開始 · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `完了 · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `失敗 · ${formatTime(at, WHEN)}`,
		loadMore: "さらに読み込む",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
