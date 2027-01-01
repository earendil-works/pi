// Traditional Chinese catalog for pi.layout.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/web/layout";
import { afterHan, beforeHan } from "./spacing.ts";

export const catalog = {
	namespace: "pi.layout",
	locale: "zh-Hant",
	messages: {
		resize: "調整大小",
		close: (pane: string) => `關閉${afterHan(pane)}`,
		closeTab: "關閉",
		closeOthers: "關閉其他分頁",
		closeRight: "關閉右側分頁",
		closeAll: "全部關閉",
		openTabs: (count: number) => `分頁 · ${count}`,
		unseen: "新",
		tabs: "分頁",
		groupMenu: "分頁動作",
		tabMenu: (tab: string) => `${beforeHan(tab)}的動作`,
		backToTabs: "返回分頁",
		focusLeft: "聚焦左側窗格",
		focusRight: "聚焦右側窗格",
		focusUp: "聚焦上方窗格",
		focusDown: "聚焦下方窗格",
		moveLeft: "將窗格向左移",
		moveRight: "將窗格向右移",
		moveUp: "將窗格向上移",
		moveDown: "將窗格向下移",
		splitRight: "向右分割窗格",
		splitDown: "向下分割窗格",
		closePane: "關閉窗格",
		zoomPane: "放大窗格",
		previousTab: "上一個分頁",
		nextTab: "下一個分頁",
		goToTab: "前往分頁…",
		selectAll: "全選",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
