// Japanese catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "ja",
	messages: {
		kindTitle: "コンテキストツール",
		hiddenLine: "ここでは無効：ここと下位のエージェントにはコンテキストツールが提供されません。",
		tickRead: "どのコンテキストツールがオンかを確認",
		tickUse: "オンのコンテキストツールを使用",
		tickEdit: "コンテキストツールのオン/オフと値の変更",
		toolsNote: "エージェントは自分の会話の以前のメッセージを、圧縮や引き継ぎの後でも検索して読み取れます。",
		toolSearch: "以前のメッセージを検索",
		toolRead: "以前のメッセージを読み取り",
		toolHandoff: "新しいコンテキストに引き継ぎ",
		toolHandoffLine: "ユーザーが求めた場合のみ。",
		searchLimit: "既定の検索上限",
		searchLimitLine: "エージェントは検索ごとに別の上限をリクエストできます。",
		hits: (count: number) => `${formatNumber(count)}件の結果`,
		cardSearched: "会話履歴を検索",
		cardSearching: "会話履歴を検索中",
		cardRead: "会話履歴を読み取り",
		cardReading: "会話履歴を読み取り中",
		cardHandoff: "コンテキストの引き継ぎ",
		cardHandingOff: "コンテキストを引き継ぎ中",
		cardHandoffTimes: (count: number) => `コンテキストを${formatNumber(count)}回引き継ぎ`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
