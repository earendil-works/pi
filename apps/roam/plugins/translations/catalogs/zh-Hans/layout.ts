// Simplified Chinese catalog for pi.layout.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";
import { afterHan, beforeHan } from "./spacing.ts";

export const catalog = {
	namespace: "pi.layout",
	locale: "zh-Hans",
	messages: {
		resize: "调整大小",
		close: (pane: string) => `关闭${afterHan(pane)}`,
		closeTab: "关闭",
		closeOthers: "关闭其他",
		closeRight: "关闭右侧",
		closeAll: "全部关闭",
		openTabs: (count: number) => `标签页 · ${formatNumber(count)}`,
		unseen: "新",
		tabs: "标签页",
		groupMenu: "标签页操作",
		tabMenu: (tab: string) => `${beforeHan(tab)}的操作`,
		backToTabs: "返回标签页",
		focusLeft: "聚焦左侧窗格",
		focusRight: "聚焦右侧窗格",
		focusUp: "聚焦上方窗格",
		focusDown: "聚焦下方窗格",
		moveLeft: "将窗格左移",
		moveRight: "将窗格右移",
		moveUp: "将窗格上移",
		moveDown: "将窗格下移",
		splitRight: "向右拆分窗格",
		splitDown: "向下拆分窗格",
		closePane: "关闭窗格",
		zoomPane: "放大窗格",
		previousTab: "上一个标签页",
		nextTab: "下一个标签页",
		goToTab: "转到标签页…",
		selectAll: "全选",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
