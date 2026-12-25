// Japanese catalog for pi.markdown-documents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "ja",
	messages: {
		kindTitle: "ドキュメント",
		tickRead: "読み取り",
		tickWrite: "書き込み",
		view: "ドキュメント",
		edit: "編集",
		done: "完了",
		source: "Markdown",
		empty: "このドキュメントは空です。",
		unsaved: "これらのコメントはこのデバイスに保存できません。",
		comment: "コメント",
		commentLabel: "コメント",
		add: "追加",
		cancel: "キャンセル",
		comments: (count: number) => `送信するコメント：${formatNumber(count)}件`,
		deleted: "コメント対象のテキストは削除されました。",
		send: "送信",
		clear: "すべてクリア",
		remove: "削除",
		tooLarge: "ドキュメントが2 MiBを超えてしまいます。",
		noSession:
			"コメントは、ドキュメントがあるセッションのエージェントに送られます。このドキュメントはどのセッションにもありません。",
		mayNotSend: "このセッションのエージェントにメッセージを送信する権限がありません。",
		tooLong: "コメントが長すぎるため、一度に送信できません。数を減らして送信してください。",
		cannotAdd: "送信するコメントが変わったため、このコメントは今は追加できません。先に送信するかクリアしてください。",
		toolsTitle: "ドキュメントツール",
		toolsNote: "エージェントは、計画、レポート、メモなどのドキュメントをあなたと一緒に書きます。",
		toolsHidden: "ここでは無効：ここと下位のエージェントにはドキュメントツールが提供されません。",
		toolRead: "ドキュメントの読み取り",
		toolWrite: "ドキュメントの書き直し",
		toolWriteLine: "テキスト全体を一度に置き換えます。",
		toolEdit: "ドキュメントの編集",
		toolEditLine: "テキストの一部を変更します。",
		toolMake: "ドキュメントの作成",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
