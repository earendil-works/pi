// Japanese catalog for pi.search.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "ja",
	messages: {
		searchMessages: "メッセージを検索…",
		searchMessagesFor: (query: string) => `「${query}」でメッセージを検索`,
		messagePlaceholder: "語句を入力…",
		messageSearchIdle: "すべてのセッションのメッセージを検索",
		messageTooLong: (limit: number) => `${formatNumber(limit)}文字以内で入力してください。`,
		searching: "検索中…",
		messageSearchEmpty: "一致するメッセージはありません。",
		searchMatches: (count: number) => (count === 1 ? "1件の結果" : `${formatNumber(count)}件の結果を表示`),
		searchUnavailable: "メッセージ検索は利用できません。",
		searchRetry: "再試行",
		sessionName: "セッション",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
