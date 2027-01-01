// Korean catalog for pi.layout.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";

export const catalog = {
	namespace: "pi.layout",
	locale: "ko",
	messages: {
		resize: "크기 조정",
		close: (pane: string) => `${pane} 닫기`,
		closeTab: "닫기",
		closeOthers: "다른 탭 닫기",
		closeRight: "오른쪽 탭 닫기",
		closeAll: "모두 닫기",
		openTabs: (count: number) => `탭 · ${formatNumber(count)}`,
		unseen: "새로 열림",
		tabs: "탭",
		groupMenu: "탭 작업",
		tabMenu: (tab: string) => `${tab} 관련 작업`,
		backToTabs: "탭으로 돌아가기",
		focusLeft: "왼쪽 창으로 포커스 이동",
		focusRight: "오른쪽 창으로 포커스 이동",
		focusUp: "위쪽 창으로 포커스 이동",
		focusDown: "아래쪽 창으로 포커스 이동",
		moveLeft: "창을 왼쪽으로 이동",
		moveRight: "창을 오른쪽으로 이동",
		moveUp: "창을 위로 이동",
		moveDown: "창을 아래로 이동",
		splitRight: "창을 오른쪽으로 분할",
		splitDown: "창을 아래로 분할",
		closePane: "창 닫기",
		zoomPane: "창 최대화",
		previousTab: "이전 탭",
		nextTab: "다음 탭",
		goToTab: "탭으로 이동…",
		selectAll: "모두 선택",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
