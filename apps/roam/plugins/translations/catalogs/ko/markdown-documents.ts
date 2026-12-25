// Korean catalog for pi.markdown-documents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/markdown-documents";

export const catalog = {
	namespace: "pi.markdown-documents",
	locale: "ko",
	messages: {
		kindTitle: "문서",
		tickRead: "읽기",
		tickWrite: "쓰기",
		view: "문서",
		edit: "편집",
		done: "완료",
		source: "Markdown",
		empty: "이 문서는 비어 있습니다.",
		unsaved: "이 댓글은 이 기기에 보관할 수 없습니다.",
		comment: "댓글",
		commentLabel: "내 댓글",
		add: "추가",
		cancel: "취소",
		comments: (count: number) => `보낼 댓글 ${formatNumber(count)}개`,
		deleted: "댓글을 단 텍스트가 삭제되었습니다.",
		send: "보내기",
		clear: "모두 지우기",
		remove: "제거",
		tooLarge: "문서 크기가 2 MiB를 넘게 됩니다.",
		noSession: "댓글은 문서가 속한 세션의 에이전트에게 갑니다. 이 문서는 어떤 세션에도 속하지 않습니다.",
		mayNotSend: "이 세션의 에이전트에게 메시지를 보낼 권한이 없습니다.",
		tooLong: "댓글이 너무 길어 한 번에 보낼 수 없습니다. 몇 개씩 나눠 보내세요.",
		cannotAdd: "지금은 이 댓글을 추가할 수 없습니다. 보낼 댓글이 바뀌었습니다. 먼저 보내거나 지우세요.",
		toolsTitle: "문서 도구",
		toolsNote: "에이전트가 계획, 보고서, 메모 같은 문서를 함께 작성합니다.",
		toolsHidden: "여기서 비활성화됨: 여기와 그 아래의 에이전트에게는 문서 도구가 제공되지 않습니다.",
		toolRead: "문서 읽기",
		toolWrite: "문서 다시 쓰기",
		toolWriteLine: "전체 텍스트를 한 번에 바꿉니다.",
		toolEdit: "문서 편집",
		toolEditLine: "텍스트의 일부를 변경합니다.",
		toolMake: "문서 만들기",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
