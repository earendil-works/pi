// Traditional Chinese catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "zh-Hant",
	messages: {
		kindTitle: "小工具",
		view: "小工具",
		tickRead: "讀取",
		tickWrite: "寫入",
		tickSource: "讀取原始碼",
		frameTitle: "小工具",
		version: (version: number) => `版本 ${version}`,
		makeHtml: "HTML",
		makeMissing: "請貼上小工具的 HTML。",
		noVersion: "此版本的小工具不存在。",
		noSignIn: "開啟小工具需要登入。",
		editNotFound: "小工具中找不到要取代的文字。",
		editNotUnique: "要取代的文字在小工具中出現不只一次。",
		editEmpty: "這些變更會讓小工具變成空白。",
		tooLarge: "小工具將超過 2 MiB。",
		stateRefused: "小工具對其狀態所做的變更無效。",
		stateTooLarge: "小工具的狀態將超過 1 MiB。",
		toolsTitle: "小工具的工具",
		toolsNote: "Agent 會為使用者建立小工具：圖表、表單、簡易應用。",
		toolsHidden: "此處已停用：此處及下層的 Agent 不會取得小工具的工具。",
		toolRead: "讀取小工具的構成",
		toolWrite: "重寫小工具",
		toolWriteLine: "以新版本取代整個小工具。",
		toolEdit: "編輯小工具",
		toolEditLine: "變更部分內容的新版本。",
		toolState: "讀取已儲存的資料",
		toolStateLine: "使用者在小工具中輸入的內容或執行的操作。",
		toolChangeState: "變更已儲存的資料",
		toolErrors: "查看小工具中出現的問題",
		toolFrames: "查看誰開啟了小工具",
		toolRun: "在開啟的小工具中執行程式碼",
		toolRunLine: "在開啟該小工具之人的畫面上執行。",
		toolMake: "建立小工具",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
