// Traditional Chinese catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";
import { spaced } from "./spacing.ts";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "zh-Hant",
	messages: {
		kindTitle: "模型工具",
		hiddenLine: "此處已停用：此處及下層的 Agent 不會取得模型工具。",
		tickRead: "查看哪些工具已開啟",
		tickUse: "使用已開啟的工具",
		tickEdit: "開啟或關閉工具",
		toolsNote: "Agent 會使用您的模型供應商所提供的圖片模型和分類器模型。",
		toolClassifiers: "分類文字和圖片",
		toolClassifiersLine: "傳回標籤、分數或是非答案。",
		toolImages: "產生圖片",
		toolImagesLine: "將產生的圖片儲存在工作階段的機器上。",
		cardClassifying: (model: string) => `正在使用${spaced(model)}分類`,
		cardClassifyingNothing: "正在分類",
		cardClassified: (model: string) => `已使用${spaced(model)}分類`,
		cardClassifiedNothing: "已分類",
		cardGenerating: (model: string) => `正在使用${spaced(model)}產生圖片`,
		cardGeneratingNothing: "正在產生圖片",
		cardGenerated: (model: string) => `已使用${spaced(model)}產生圖片`,
		cardGeneratedNothing: "已產生圖片",
		itemGenerated: "已產生",
		cardListingImage: "正在列出圖片模型",
		cardListingClassifier: "正在列出分類器模型",
		cardListingNothing: "正在列出模型",
		cardListedImage: "已列出圖片模型",
		cardListedClassifier: "已列出分類器模型",
		cardListedNothing: "已列出模型",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
