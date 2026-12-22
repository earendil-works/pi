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
		unsaved: "이 브라우저에 댓글을 저장하지 못했습니다. 페이지를 닫으면 댓글이 사라집니다.",
		comment: "댓글",
		commentLabel: "내 댓글",
		add: "추가",
		cancel: "취소",
		comments: (count: number) => `보낼 댓글 ${formatNumber(count)}개`,
		deleted: "이 텍스트는 문서에서 삭제되었습니다.",
		send: "보내기",
		clear: "모두 지우기",
		remove: "제거",
		tooLarge: "문서 크기가 2 MiB를 넘게 됩니다. 줄인 후 다시 시도하세요.",
		noSession: "이 문서는 어떤 세션에도 속하지 않아 댓글을 보낼 에이전트가 없습니다.",
		mayNotSend: "이 세션의 에이전트에게 메시지를 보낼 권한이 없습니다.",
		tooLong: "댓글이 너무 길어 한 번에 보낼 수 없습니다. 한 번에 더 적게 보내세요.",
		cannotAdd: "그사이 보낼 댓글이 바뀌어 이 댓글을 추가할 수 없습니다. 먼저 보내거나 지우세요.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
