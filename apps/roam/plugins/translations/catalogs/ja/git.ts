// Japanese catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "ja",
	messages: {
		failed: (words: string) => `Gitの実行に失敗しました：${words}`,
		badRevision: "この範囲のリビジョンはリポジトリにもうありません。再読み込みして最新の状態を表示してください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
