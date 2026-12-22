// Simplified Chinese catalog for pi.markdown-documents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "zh-Hans",
	messages: {
		kindTitle: "文档",
		tickRead: "读取",
		tickWrite: "写入",
		view: "文档",
		edit: "编辑",
		done: "完成",
		source: "Markdown",
		empty: "此文档为空。",
		unsaved: "此浏览器无法保存这些评论，关闭页面后它们将丢失。",
		comment: "评论",
		commentLabel: "你的评论",
		add: "添加",
		cancel: "取消",
		comments: (count: number) => `${formatNumber(count)} 条待发送评论`,
		deleted: "此文本已从文档中删除。",
		send: "发送",
		clear: "全部清除",
		remove: "移除",
		tooLarge: "文档将超过 2 MiB。请缩短后重试。",
		noSession: "此文档不在任何会话中，因此没有可接收评论的 Agent。",
		mayNotSend: "你没有向此会话的 Agent 发送消息的权限。",
		tooLong: "这些评论太长，无法一次发送。请每次少发送一些。",
		cannotAdd: "待发送的评论在此期间已发生变化，因此无法添加此评论。请先发送或清除它们。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
