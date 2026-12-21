// Korean catalog for pi.environments.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/environments";

export const catalog = {
	namespace: "pi.environments",
	locale: "ko",
	messages: {
		tickRead: "보기",
		tickUse: "사용",
		tickWork: "여기서 작업",
		machines: "머신",
		thisDevice: "이 기기",
		notHere: "이 머신은 여기서 사용할 수 없습니다.",
		noUse: "여기서 이 머신을 사용할 권한이 없습니다.",
		noWork: "여기서는 에이전트가 이 머신에서 작업할 수 없습니다.",
		folderUnreachable: "지금은 머신에 연결할 수 없어 폴더를 확인할 수 없습니다.",
		folderMissing: (path: string) => `이 머신에 ${path} 폴더가 없습니다.`,
		notAFolder: (path: string) => `${path}은(는) 폴더가 아니라 파일입니다.`,
		folderUnreadable: (path: string, why: string) => `${path} 폴더를 읽을 수 없습니다: ${why}`,
		scratchUnmade: (path: string, why: string) => `임시 폴더 ${path}을(를) 만들 수 없습니다: ${why}`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
