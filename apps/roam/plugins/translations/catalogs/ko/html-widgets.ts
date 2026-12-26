// Korean catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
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
		makeHtml: "HTML",
		makeMissing: "위젯의 HTML을 붙여넣으세요.",
		noVersion: "이 버전의 위젯이 여기에 없습니다.",
		noSignIn: "위젯을 열려면 로그인해야 합니다.",
		editNotFound: "바꿀 텍스트가 위젯에 없습니다.",
		editNotUnique: "바꿀 텍스트가 위젯에 두 번 이상 있습니다.",
		editEmpty: "변경하면 위젯이 비게 됩니다.",
		tooLarge: "위젯 크기가 2 MiB를 넘게 됩니다.",
		stateRefused: "위젯의 상태 변경이 올바르지 않습니다.",
		stateTooLarge: "위젯의 상태 크기가 1 MiB를 넘게 됩니다.",
		toolsTitle: "위젯 도구",
		toolsNote: "에이전트가 차트, 양식, 작은 도구 같은 위젯을 만듭니다.",
		toolsHidden: "여기서 비활성화됨: 여기와 그 아래의 에이전트에게는 위젯 도구가 제공되지 않습니다.",
		toolRead: "위젯이 어떻게 만들어졌는지 읽기",
		toolWrite: "위젯 다시 쓰기",
		toolWriteLine: "위젯 전체를 새 버전으로 바꿉니다.",
		toolEdit: "위젯 편집",
		toolEditLine: "일부를 변경한 새 버전입니다.",
		toolState: "저장된 데이터 읽기",
		toolStateLine: "사용자가 위젯에 입력하거나 수행한 내용입니다.",
		toolChangeState: "저장된 데이터 변경",
		toolErrors: "위젯에서 생긴 문제 보기",
		toolFrames: "위젯을 연 사람 보기",
		toolRun: "열린 위젯에서 코드 실행",
		toolRunLine: "위젯을 열어 둔 사람의 화면에서 실행됩니다.",
		toolMake: "위젯 만들기",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
