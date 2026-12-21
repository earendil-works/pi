// Simplified Chinese catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "zh-Hans",
	messages: {
		tickRead: "查看",
		tickUse: "使用",
		tickWork: "在此工作",
		machines: "机器",
		thisDevice: "本设备",
		notHere: "此机器在此处不可用。",
		noUse: "你没有在此处使用此机器的权限。",
		noWork: "此处的 Agent 无权在此机器上工作。",
		folderUnreachable: "目前无法连接到该机器，因此无法检查文件夹。",
		folderMissing: (path: string) => `此机器上没有文件夹 ${path}。`,
		notAFolder: (path: string) => `${path} 是文件，不是文件夹。`,
		folderUnreadable: (path: string, why: string) => `无法读取文件夹 ${path}：${why}`,
		scratchUnmade: (path: string, why: string) => `无法创建临时文件夹 ${path}：${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
