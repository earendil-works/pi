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
		unsaved: "このブラウザーにコメントを保存できなかったため、ページを閉じるとコメントは失われます。",
		comment: "コメント",
		commentLabel: "コメント",
		add: "追加",
		cancel: "キャンセル",
		comments: (count: number) => `送信するコメント：${formatNumber(count)}件`,
		deleted: "このテキストはドキュメントから削除されました。",
		send: "送信",
		clear: "すべてクリア",
		remove: "削除",
		tooLarge: "ドキュメントが2 MiBを超えてしまいます。短くしてから、もう一度お試しください。",
		noSession: "このドキュメントはどのセッションにもないため、コメントを送るエージェントがありません。",
		mayNotSend: "このセッションのエージェントにメッセージを送信する権限がありません。",
		tooLong: "コメントが長すぎるため、一度に送信できません。一度に送る数を減らしてください。",
		cannotAdd:
			"送信するコメントが途中で変わったため、このコメントは追加できません。先に送信するかクリアしてください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
