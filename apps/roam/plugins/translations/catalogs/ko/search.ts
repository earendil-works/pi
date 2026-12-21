// Korean catalog for pi.search.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "ko",
	messages: {
		searchMessages: "메시지 검색…",
		searchMessagesFor: (query: string) => `메시지에서 '${query}' 검색`,
		messagePlaceholder: "단어나 문구를 입력하세요…",
		messageSearchIdle: "모든 세션에서 메시지 검색",
		messageTooLong: (limit: number) => `${formatNumber(limit)}자 이하로 입력하세요.`,
		searching: "검색 중…",
		messageSearchEmpty: "일치하는 메시지가 없습니다.",
		searchMatches: (count: number) => `결과 ${formatNumber(count)}개 표시됨`,
		searchUnavailable: "메시지 검색을 사용할 수 없습니다.",
		searchRetry: "다시 시도",
		sessionName: "세션",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
