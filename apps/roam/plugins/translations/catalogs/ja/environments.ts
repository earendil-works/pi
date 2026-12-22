// Japanese catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "ja",
	messages: {
		tickRead: "閲覧",
		tickUse: "使用",
		tickWork: "ここで作業",
		machines: "マシン",
		thisDevice: "このデバイス",
		notHere: "このマシンはここでは利用できません。",
		noUse: "ここではこのマシンを使用する権限がありません。",
		noWork: "ここではエージェントがこのマシンで作業することは許可されていません。",
		folderUnreachable: "現在マシンに接続できないため、フォルダーを確認できません。",
		folderMissing: (path: string) => `このマシンにフォルダー${path}はありません。`,
		notAFolder: (path: string) => `${path}はフォルダーではなくファイルです。`,
		folderUnreadable: (path: string, why: string) => `フォルダー${path}を読み取れません：${why}`,
		scratchUnmade: (path: string, why: string) => `作業用フォルダー${path}を作成できませんでした：${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
