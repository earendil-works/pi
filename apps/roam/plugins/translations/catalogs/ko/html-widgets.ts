// Korean catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "ko",
	messages: {
		kindTitle: "위젯",
		view: "위젯",
		tickRead: "읽기",
		tickWrite: "쓰기",
		tickSource: "소스 읽기",
		frameTitle: "위젯",
		version: (version: number) => `버전 ${version}`,
		newest: "최신",
		goToNewest: "최신 버전으로 이동",
		errors: (count: number) => `오류 ${formatNumber(count)}개`,
		makeHtml: "HTML",
		makeMissing: "위젯의 HTML을 붙여넣으세요.",
		noVersion: "이 버전의 위젯은 없습니다.",
		noSignIn: "이 위젯을 열려면 로그인하세요.",
		editNotFound: "바꿀 텍스트가 위젯에 없습니다.",
		editNotUnique: "바꿀 텍스트가 위젯에 두 번 이상 있습니다.",
		editEmpty: "변경하면 위젯이 비게 됩니다.",
		tooLarge: "위젯 크기가 2 MiB를 넘게 됩니다. HTML을 줄인 후 다시 시도하세요.",
		stateRefused: "위젯이 상태를 올바르지 않게 변경하려고 해서 아무것도 저장되지 않았습니다.",
		stateTooLarge: "위젯의 상태 크기가 1 MiB를 넘게 되어 아무것도 저장되지 않았습니다.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
