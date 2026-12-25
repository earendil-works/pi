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
		unsaved: "這些意見無法儲存在這部裝置上。",
		comment: "提出意見",
		commentLabel: "您的意見",
		add: "新增",
		cancel: "取消",
		comments: (count: number) => `${count} 則待傳送的意見`,
		deleted: "意見所指的文字已刪除。",
		send: "傳送",
		clear: "全部清除",
		remove: "移除",
		tooLarge: "文件將超過 2 MiB。",
		noSession: "意見會傳送給文件所在工作階段的 Agent：此文件不在任何工作階段中。",
		mayNotSend: "您沒有權限傳送訊息給此工作階段的 Agent。",
		tooLong: "這些意見太長，無法一次傳送：請減少一次傳送的數量。",
		cannotAdd: "目前無法新增此意見：待傳送的意見已有變更。請先傳送或清除。",
		toolsTitle: "文件工具",
		toolsNote: "Agent 會與您一起撰寫文件：計畫、報告、筆記。",
		toolsHidden: "此處已停用：此處及下層的 Agent 不會取得文件工具。",
		toolRead: "讀取文件",
		toolWrite: "重寫文件",
		toolWriteLine: "一次取代全部文字。",
		toolEdit: "編輯文件",
		toolEditLine: "變更部分文字。",
		toolMake: "建立文件",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
