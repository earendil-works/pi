// Japanese catalog for pi.layout.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";

export const catalog = {
	namespace: "pi.layout",
	locale: "ja",
	messages: {
		resize: "サイズを変更",
		close: (pane: string) => `${pane}を閉じる`,
		closeTab: "閉じる",
		closeOthers: "他のタブを閉じる",
		closeRight: "右側のタブを閉じる",
		closeAll: "すべて閉じる",
		openTabs: (count: number) => `タブ · ${formatNumber(count)}`,
		unseen: "新着",
		tabs: "タブ",
		groupMenu: "タブの操作",
		tabMenu: (tab: string) => `${tab}の操作`,
		backToTabs: "タブに戻る",
		focusLeft: "左のペインにフォーカス",
		focusRight: "右のペインにフォーカス",
		focusUp: "上のペインにフォーカス",
		focusDown: "下のペインにフォーカス",
		moveLeft: "ペインを左へ移動",
		moveRight: "ペインを右へ移動",
		moveUp: "ペインを上へ移動",
		moveDown: "ペインを下へ移動",
		splitRight: "ペインを右に分割",
		splitDown: "ペインを下に分割",
		closePane: "ペインを閉じる",
		zoomPane: "ペインを最大化",
		previousTab: "前のタブ",
		nextTab: "次のタブ",
		goToTab: "タブへ移動…",
		selectAll: "すべて選択",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
