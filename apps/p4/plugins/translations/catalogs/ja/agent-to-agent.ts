// Japanese catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "ja",
	messages: {
		kindTitle: "エージェント間通信",
		tickRead: "どのエージェント間通信ツールがオンかを確認",
		tickUse: "他のセッションのエージェントへのメッセージ送信、回答の読み取り、停止",
		tickEdit: "エージェント間通信ツールのオン/オフを切り替え",
		toolsNote:
			"セッションのエージェントは、エージェントネットワーク内の他のセッション（この設定が適用される場所の下位にあるセッション）のエージェントにメッセージを送り、" +
			"その回答を読み取り、停止できます。他のセッションからメッセージを送れるのは、そのセッションが許可している場合だけです。",
		hiddenLine:
			"ここでは無効：ここと下位のエージェントは他のセッションにメッセージを送らず、他のセッションからも受け取りません。",
		toolSend: "他のセッションにメッセージを送信",
		toolSendLine: "メッセージ1件につき、相手のセッションは1回回答できます。",
		toolAnswer: "他のセッションの回答を読み取り",
		toolStop: "他のセッションの作業を停止",
		toolList: "メッセージを送れるセッションを一覧表示",
		inbox: "他のセッションからのメッセージ",
		inboxOpen: "エージェントネットワーク内のすべてのセッションから",
		inboxReplies: "自分のメッセージへの返信のみ",
		inboxDefault: "既定",
		inboxDefaultPrivate: "既定（非公開の間は返信のみ）",
		shareSession: (place: string) =>
			`ここにいるユーザーは、このセッションのエージェントを通じて、${place}のエージェントネットワーク内の他のセッションに` +
			"メッセージを送り、回答を読み取り、停止できます。",
		sharePlace: (place: string) =>
			`ここにいるユーザーは、ここにあるセッションのエージェントを通じて、${place}のエージェントネットワーク内の他のセッションに` +
			"メッセージを送り、回答を読み取り、停止できます。",
		cardSent: "他のセッションにメッセージを送信",
		cardSending: "他のセッションにメッセージを送信中",
		cardAnswers: "他のセッションの回答を読み取り",
		cardReadingAnswers: "他のセッションの回答を読み取り中",
		cardStopped: "他のセッションを停止",
		cardStopping: "他のセッションを停止中",
		cardListed: "メッセージを送れるセッションを一覧表示",
		cardListing: "メッセージを送れるセッションを一覧表示中",
		cardInboxRead: "セッションの受信トレイを読み取り",
		cardInboxReading: "セッションの受信トレイを読み取り中",
		cardInboxSet: "セッションの受信トレイを設定",
		cardInboxSetting: "セッションの受信トレイを設定中",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
