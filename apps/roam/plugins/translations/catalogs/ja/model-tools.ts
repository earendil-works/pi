// Japanese catalog for pi.model-tools.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/model-tools";

export const catalog = {
	namespace: "pi.model-tools",
	locale: "ja",
	messages: {
		kindTitle: "モデルツール",
		hiddenLine: "ここでは無効：ここと下位のエージェントにはモデルツールが提供されません。",
		tickRead: "どのツールがオンかを確認",
		tickUse: "オンのツールを使用",
		tickEdit: "ツールのオン/オフを切り替え",
		toolsNote: "エージェントは、モデルプロバイダーから利用できる画像モデルと分類モデルを使います。",
		toolClassifiers: "テキストと画像を分類",
		toolClassifiersLine: "ラベル、スコア、またははい/いいえの回答を返します。",
		toolImages: "画像を生成",
		toolImagesLine: "生成した画像をセッションのマシンに保存します。",
		cardClassifying: (model: string) => `${model}で分類中`,
		cardClassifyingNothing: "分類中",
		cardClassified: (model: string) => `${model}で分類`,
		cardClassifiedNothing: "分類済み",
		cardGenerating: (model: string) => `${model}で画像を生成中`,
		cardGeneratingNothing: "画像を生成中",
		cardGenerated: (model: string) => `${model}で画像を生成`,
		cardGeneratedNothing: "画像を生成",
		itemGenerated: "生成済み",
		cardListingImage: "画像モデルを一覧表示中",
		cardListingClassifier: "分類モデルを一覧表示中",
		cardListingNothing: "モデルを一覧表示中",
		cardListedImage: "画像モデルを一覧表示",
		cardListedClassifier: "分類モデルを一覧表示",
		cardListedNothing: "モデルを一覧表示",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
