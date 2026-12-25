// Korean catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "ko",
	messages: {
		kindTitle: "에이전트 간 통신 도구",
		tickRead: "켜진 에이전트 간 통신 도구 보기",
		tickUse: "다른 세션의 에이전트에게 메시지 보내기, 답변 읽기, 중지",
		tickEdit: "에이전트 간 통신 도구 켜고 끄기",
		toolsNote:
			"세션의 에이전트는 에이전트 네트워크에 속한 다른 세션(이 설정이 적용되는 위치 아래의 세션)의 에이전트에게 " +
			"메시지를 보내고, 답변을 읽고, 작업을 중지합니다. 다른 세션은 해당 세션이 허용하는 경우에만 메시지를 보낼 수 있습니다.",
		hiddenLine:
			"여기서 비활성화됨: 여기와 그 아래의 에이전트는 다른 세션에 메시지를 보낼 수 없고, 다른 세션도 이들에게 메시지를 보낼 수 없습니다.",
		toolSend: "다른 세션에 메시지 보내기",
		toolSendLine: "메시지마다 세션이 한 번 답변할 수 있습니다.",
		toolAnswer: "다른 세션의 답변 읽기",
		toolStop: "다른 세션의 작업 중지",
		toolList: "메시지를 보낼 수 있는 세션 목록 보기",
		inbox: "다른 세션의 메시지",
		inboxOpen: "에이전트 네트워크의 모든 세션에서 받기",
		inboxReplies: "자신이 보낸 메시지에 대한 답장만 받기",
		inboxDefault: "기본값",
		inboxDefaultPrivate: "기본값 (비공개인 동안: 답장만)",
		shareSession: (place: string) =>
			`여기 있는 사용자는 이 세션의 에이전트를 통해 ${place}의 에이전트 네트워크에 있는 다른 세션에 ` +
			"메시지를 보내고, 답변을 읽고, 작업을 중지할 수 있습니다.",
		sharePlace: (place: string) =>
			`여기 있는 사용자는 여기 있는 세션의 에이전트를 통해 ${place}의 에이전트 네트워크에 있는 다른 세션에 ` +
			"메시지를 보내고, 답변을 읽고, 작업을 중지할 수 있습니다.",
		cardSent: "다른 세션에 메시지 전송 완료",
		cardSending: "다른 세션에 메시지 보내는 중",
		cardAnswers: "다른 세션의 답변 읽기 완료",
		cardReadingAnswers: "다른 세션의 답변 읽는 중",
		cardStopped: "다른 세션 중지 완료",
		cardStopping: "다른 세션 중지 중",
		cardListed: "메시지를 보낼 세션 목록 조회 완료",
		cardListing: "메시지를 보낼 세션 목록 조회 중",
		cardInboxRead: "세션의 메시지 수신 설정 읽기 완료",
		cardInboxReading: "세션의 메시지 수신 설정 읽는 중",
		cardInboxSet: "세션의 메시지 수신 설정 변경 완료",
		cardInboxSetting: "세션의 메시지 수신 설정 변경 중",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
