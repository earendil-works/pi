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
		newest: "最新",
		goToNewest: "前往最新版本",
		errors: (count: number) => `${count} 個錯誤`,
		makeHtml: "HTML",
		makeMissing: "請貼上小工具的 HTML。",
		noVersion: "此版本的小工具不存在。",
		noSignIn: "請登入後開啟此小工具。",
		editNotFound: "小工具中找不到要取代的文字。",
		editNotUnique: "要取代的文字在小工具中出現不只一次。",
		editEmpty: "這些變更會讓小工具變成空白。",
		tooLarge: "小工具將超過 2 MiB。請縮短其 HTML 後再試一次。",
		stateRefused: "小工具嘗試對其狀態進行無效的變更，因此未儲存任何內容。",
		stateTooLarge: "小工具的狀態將超過 1 MiB，因此未儲存任何內容。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
