// Simplified Chinese catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "zh-Hans",
	messages: {
		kindTitle: "模型工具",
		hiddenLine: "此处已停用：此处及下级的 Agent 不会获得模型工具。",
		tickRead: "查看哪些工具已开启",
		tickUse: "使用已开启的工具",
		tickEdit: "开启或关闭工具",
		toolsNote: "Agent 使用你的模型提供商所提供的图像模型和分类模型。",
		toolClassifiers: "对文本和图片分类",
		toolClassifiersLine: "返回标签、分数或“是/否”回答。",
		toolImages: "生成图片",
		toolImagesLine: "将生成的图片保存在会话所在的机器上。",
		cardClassifying: (model: string) => `正在用 ${model} 分类`,
		cardClassifyingNothing: "正在分类",
		cardClassified: (model: string) => `已用 ${model} 分类`,
		cardClassifiedNothing: "已分类",
		cardGenerating: (model: string) => `正在用 ${model} 生成图片`,
		cardGeneratingNothing: "正在生成图片",
		cardGenerated: (model: string) => `已用 ${model} 生成图片`,
		cardGeneratedNothing: "已生成图片",
		itemGenerated: "已生成",
		cardListingImage: "正在列出图像模型",
		cardListingClassifier: "正在列出分类模型",
		cardListingNothing: "正在列出模型",
		cardListedImage: "已列出图像模型",
		cardListedClassifier: "已列出分类模型",
		cardListedNothing: "已列出模型",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
