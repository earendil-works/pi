// Korean catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "ko",
	messages: {
		kindTitle: "컨텍스트 도구",
		hiddenLine: "여기서 비활성화됨: 여기와 그 아래의 에이전트에게는 컨텍스트 도구가 제공되지 않습니다.",
		tickRead: "켜진 컨텍스트 도구 보기",
		tickUse: "켜진 컨텍스트 도구 사용",
		tickEdit: "컨텍스트 도구 켜고 끄기 및 값 변경",
		toolsNote: "에이전트는 압축이나 인계 후에도 자신의 대화에서 이전 메시지를 검색하고 읽을 수 있습니다.",
		toolSearch: "이전 메시지 검색",
		toolRead: "이전 메시지 읽기",
		toolHandoff: "새 컨텍스트로 인계",
		toolHandoffLine: "사용자가 요청한 경우에만 사용합니다.",
		searchLimit: "기본 검색 한도",
		searchLimitLine: "에이전트는 검색마다 다른 한도를 요청할 수 있습니다.",
		hits: (count: number) => `결과 ${formatNumber(count)}개`,
		cardSearched: "대화 기록 검색 완료",
		cardSearching: "대화 기록 검색 중",
		cardRead: "대화 기록 읽기 완료",
		cardReading: "대화 기록 읽는 중",
		cardHandoff: "컨텍스트 인계 완료",
		cardHandingOff: "컨텍스트 인계 중",
		cardHandoffTimes: (count: number) =>
			count === 1 ? "컨텍스트 인계 완료" : `컨텍스트 인계 ${formatNumber(count)}번 완료`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
