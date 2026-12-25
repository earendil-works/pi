// Japanese catalog for pi.docs.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/docs";

export const catalog = {
	namespace: "pi.docs",
	locale: "ja",
	messages: {
		kindTitle: "Pi Roamドキュメントツール",
		toolsNote: "エージェントはPi Roamとそのプラグインのドキュメントを参照できます。",
		toolsHidden: "ここでは無効：ここと下位のエージェントにはドキュメントツールが提供されません。",
		toolList: "ドキュメントと概要の一覧",
		toolRead: "ドキュメントとセクションの読み取り",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
