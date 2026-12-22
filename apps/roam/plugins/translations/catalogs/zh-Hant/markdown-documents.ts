// Traditional Chinese catalog for pi.markdown-documents.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "zh-Hant",
	messages: {
		kindTitle: "文件",
		tickRead: "讀取",
		tickWrite: "寫入",
		view: "文件",
		edit: "編輯",
		done: "完成",
		source: "Markdown",
		empty: "此文件是空的。",
		unsaved: "這個瀏覽器無法儲存這些意見，關閉頁面後就會遺失。",
		comment: "提出意見",
		commentLabel: "您的意見",
		add: "新增",
		cancel: "取消",
		comments: (count: number) => `${count} 則待傳送的意見`,
		deleted: "此段文字已從文件中刪除。",
		send: "傳送",
		clear: "全部清除",
		remove: "移除",
		tooLarge: "文件將超過 2 MiB。請縮短後再試一次。",
		noSession: "此文件不在任何工作階段中，因此沒有可接收意見的 Agent。",
		mayNotSend: "您沒有權限傳送訊息給此工作階段的 Agent。",
		tooLong: "這些意見太長，無法一次傳送。請每次少傳送一些。",
		cannotAdd: "待傳送的意見在此期間已有變更，因此無法新增此意見。請先傳送或清除。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
