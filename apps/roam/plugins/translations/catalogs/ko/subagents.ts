// Korean catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";

export const catalog = {
	namespace: "pi.subagents",
	locale: "ko",
	messages: {
		kindTitle: "하위 에이전트 도구",
		hiddenLine:
			"여기서 비활성화됨: 여기와 그 아래의 에이전트는 하위 에이전트를 시작할 수 없습니다(이미 보낸 메시지는 그대로 전달됩니다).",
		tickRead: "켜진 스위치 보기",
		tickUse: "하위 에이전트 시작 및 메시지 보내기",
		tickEdit: "스위치 켜고 끄기",
		toolsNote: "에이전트는 작업의 일부를 하위 에이전트에게 맡기고 그 보고를 받습니다.",
		switchLabel: "하위 에이전트 시작 및 메시지 보내기",
		listTitle: "하위 에이전트",
		runningCount: (count: number) => `${formatNumber(count)}개 실행 중`,
		failedCount: (count: number) => `${formatNumber(count)}개 실패`,
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title}: ${counts.join(", ")}`,
		filter: "이름으로 필터",
		groupFailed: "실패",
		failedOther: "답변 없이 종료됨",
		groupRunning: "실행 중",
		groupDone: "완료",
		archiveDone: "모두 보관",
		archived: "보관됨",
		noArchived: "보관된 하위 에이전트 없음",
		forked: "메인 대화에서 분기됨",
		working: "작업 중",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds}초`
				: seconds < 3600
					? `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, "0")}초`
					: `${Math.floor(seconds / 3600)}시간 ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}분`,
		archiveOne: (name: string) => `${name} 보관`,
		tabTitle: "하위 에이전트",
		restoreOne: (name: string) => `${name} 복원`,
		unavailable: "사용할 수 없음",
		openSubagent: "하위 에이전트 열기…",
		spawned: (name: string) => `하위 에이전트 '${name}' 시작 완료`,
		spawnedUnnamed: "하위 에이전트 시작 완료",
		spawning: (name: string) => `하위 에이전트 '${name}' 시작 중`,
		spawningUnnamed: "하위 에이전트 시작 중",
		itemStarted: "시작됨",
		calls: (count: number) => `하위 에이전트 호출 ${formatNumber(count)}번 완료`,
		messaged: (name: string) => `'${name}'에게 메시지 전송 완료`,
		messagedUnnamed: "하위 에이전트에게 메시지 전송 완료",
		readAnswer: (name: string) => `'${name}'의 답변 읽기 완료`,
		readAnswerUnnamed: "하위 에이전트의 답변 읽기 완료",
		updated: (name: string) => `'${name}' 업데이트 완료`,
		updatedUnnamed: "하위 에이전트 업데이트 완료",
		stoppedAgent: (name: string) => `'${name}' 중지 완료`,
		stoppedUnnamed: "하위 에이전트 중지 완료",
		archivedAgent: (name: string) => `'${name}' 보관 완료`,
		archivedUnnamed: "하위 에이전트 보관 완료",
		called: "하위 에이전트 호출",
		listed: "하위 에이전트 목록 조회 완료",
		openAgent: (name: string) => `${name}의 대화 기록 열기`,
		listNames: (names: readonly string[]) =>
			new Intl.ListFormat("ko", { style: "long", type: "conjunction" }).format(names),
		groupWorking: (names: string) => `${names} 작업 중`,
		groupFinished: (names: string) => `${names} 완료`,
		startedWorking: (name: string) => `${name} 작업 시작`,
		finishedAgent: (name: string) => `${name} 완료`,
		failedAgent: (name: string) => `${name} 실패`,
		agentStopped: (name: string) => `${name} 중지`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
