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
		unsaved: "这些评论无法保存在本设备上。",
		comment: "评论",
		commentLabel: "你的评论",
		add: "添加",
		cancel: "取消",
		comments: (count: number) => `${formatNumber(count)} 条待发送评论`,
		deleted: "其所评论的文本已被删除。",
		send: "发送",
		clear: "全部清除",
		remove: "移除",
		tooLarge: "文档将超过 2 MiB。",
		noSession: "评论会发送给文档所在会话的 Agent：此文档不在任何会话中。",
		mayNotSend: "你没有向此会话的 Agent 发送消息的权限。",
		tooLong: "这些评论太长，无法一次发送：请减少发送的数量。",
		cannotAdd: "暂时无法添加此评论：待发送的评论已发生变化。请先发送或清除它们。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
