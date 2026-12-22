// Korean catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "ko",
	messages: {
		failed: (words: string) => `Git 실패: ${words}`,
		badRevision: "이 범위의 리비전이 더 이상 저장소에 없습니다. 새로 고침하여 현재 리비전을 확인하세요.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
