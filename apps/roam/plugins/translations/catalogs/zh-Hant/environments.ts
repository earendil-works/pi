// Traditional Chinese catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "zh-Hant",
	messages: {
		tickRead: "檢視",
		tickUse: "使用",
		tickWork: "在此工作",
		machines: "機器",
		thisDevice: "這部裝置",
		notHere: "此處無法使用這台機器。",
		noUse: "您沒有在此使用這台機器的權限。",
		noWork: "此處的 Agent 沒有在這台機器上工作的權限。",
		folderUnreachable: "目前無法連線到這台機器，因此無法檢查資料夾。",
		folderMissing: (path: string) => `這台機器上沒有資料夾 ${path}。`,
		notAFolder: (path: string) => `${path} 是檔案，不是資料夾。`,
		folderUnreadable: (path: string, why: string) => `無法讀取資料夾 ${path}：${why}`,
		scratchUnmade: (path: string, why: string) => `無法建立暫存資料夾 ${path}：${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
