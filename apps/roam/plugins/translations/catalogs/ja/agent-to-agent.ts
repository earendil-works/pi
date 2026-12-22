// Japanese catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "ja",
	messages: {
		kindTitle: "エージェント間通信",
		tickRead: "どのエージェント間通信ツールがオンかを確認",
		tickUse: "他のセッションのエージェントへのメッセージ送信、回答の読み取り、作業の停止",
		tickEdit: "エージェント間通信ツールのオン/オフを切り替え",
		toolsNote:
			"セッションのエージェントは、エージェントネットワーク内の他のセッションのエージェントにメッセージを送り、その回答を読み取り、作業を停止できます。エージェントネットワークは、この設定が適用される場所の下位にあるセッションです。各セッションは、どのセッションからメッセージを受け取るかを選べます。",
		hiddenLine:
			"ここでは無効：ここと下位のエージェントは他のセッションにメッセージを送れず、他のセッションからも受け取れません。",
		toolSend: "他のセッションにメッセージを送信",
		toolSendLine: "メッセージ1件につき、相手のセッションは1回回答できます。",
		toolAnswer: "他のセッションの回答を読み取り",
		toolStop: "他のセッションの作業を停止",
		toolList: "メッセージを送るセッションを一覧表示",
		inbox: "他のセッションからのメッセージ",
		inboxOpen: "エージェントネットワーク内のすべてのセッションから",
		inboxReplies: "このセッションが送ったメッセージへの返信のみ",
		inboxDefault: "既定",
		inboxDefaultPrivate: "非公開セッションの既定",
		shareSession: (place: string) =>
			`ここにいるユーザーは、このセッションのエージェントを使って、${place}のエージェントネットワーク内の他のセッションにメッセージを送り、回答を読み取り、作業を停止できます。`,
		sharePlace: (place: string) =>
			`ここにいるユーザーは、ここにあるセッションのエージェントを使って、${place}のエージェントネットワーク内の他のセッションにメッセージを送り、回答を読み取り、作業を停止できます。`,
		cardSent: "他のセッションにメッセージを送信",
		cardSending: "他のセッションにメッセージを送信中",
		cardAnswers: "他のセッションの回答を読み取り",
		cardReadingAnswers: "他のセッションの回答を読み取り中",
		cardStopped: "他のセッションを停止",
		cardStopping: "他のセッションを停止中",
		cardListed: "メッセージを送れるセッションを一覧表示",
		cardListing: "メッセージを送れるセッションを一覧表示中",
		cardInboxRead: "セッションのメッセージ受信設定を読み取り",
		cardInboxReading: "セッションのメッセージ受信設定を読み取り中",
		cardInboxSet: "セッションのメッセージ受信設定を変更",
		cardInboxSetting: "セッションのメッセージ受信設定を変更中",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
