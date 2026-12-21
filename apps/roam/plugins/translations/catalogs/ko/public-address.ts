// Korean catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "ko",
	messages: {
		kindTitle: "공개 주소",
		tickRead: "읽기",
		tickEdit: "편집",
		help: "이 Pi가 localhost 외에 응답하는 호스트 이름입니다. 리버스 프록시나 터널이 이 Pi로 전달하는 이름이 여기에 해당합니다.",
		hosts: "호스트 이름",
		none: "아직 없습니다.",
		add: "추가",
		current: "이 페이지",
		change: (host: string) => `${host} 변경`,
		remove: (host: string) => `${host} 제거`,
		removeTitle: (host: string) => `${host}을(를) 제거할까요?`,
		removeText: "제거한 후에는 이 이름으로 오는 요청이 거부됩니다.",
		removeHere:
			"이 페이지가 이 이름을 사용합니다. 제거하는 즉시 이 페이지가 작동하지 않습니다. 계속하려면 localhost나 다른 호스트 이름으로 Pi를 여세요.",
		removeAct: "제거",
		editTitle: "호스트 이름 변경",
		editText: "변경한 후에는 이전 이름으로 오는 요청이 거부됩니다.",
		editHere:
			"이 페이지가 이 이름을 사용합니다. 변경하는 즉시 이 페이지가 작동하지 않습니다. 계속하려면 새 이름으로 Pi를 여세요.",
		hostName: "호스트 이름",
		save: "저장",
		cancel: "취소",
		others: (hosts: string) => `다른 플러그인이 허용하는 호스트 이름: ${hosts}.`,
		onlyLocal: "다른 호스트 이름으로 오는 요청은 거부됩니다. localhost는 항상 작동합니다.",
		notHost:
			"호스트 이름이 아닙니다. 문자, 숫자, 점, 하이픈과 콜론 뒤의 포트(example.com:8443)만 사용할 수 있습니다.",
		already: "이미 목록에 있습니다.",
		tooMany: "호스트 이름은 최대 32개입니다.",
		signInElsewhere: "다른 기기에서 로그인",
		offerHost:
			"리버스 프록시나 터널이 이 Pi로 전달하는 호스트 이름을 여기에 추가하면 다른 기기에서 그 이름으로 이 Pi에 접속할 수 있습니다.",
		offerOpen: "호스트 이름 추가",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
