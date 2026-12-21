// Traditional Chinese catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";
import { afterHan, spaced } from "./spacing.ts";

export const catalog = {
	namespace: "pi.subagents",
	locale: "zh-Hant",
	messages: {
		kindTitle: "子代理",
		hiddenLine: "此處已停用：此處及下層的代理不會啟動子代理（已傳送的訊息仍會送達）。",
		tickRead: "查看哪些開關已開啟",
		tickUse: "啟動子代理並向其傳送訊息",
		tickEdit: "開啟或關閉開關",
		toolsNote: "代理會將任務的部分工作委派給子代理，並接收其報告。",
		switchLabel: "啟動子代理並向其傳送訊息",
		listTitle: "子代理",
		runningCount: (count: number) => `${formatNumber(count)} 個執行中`,
		failedCount: (count: number) => `${formatNumber(count)} 個失敗`,
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title}：${counts.join("，")}`,
		filter: "依名稱篩選",
		groupFailed: "失敗",
		groupRunning: "執行中",
		groupDone: "已完成",
		archiveDone: "全部封存",
		archived: "已封存",
		noArchived: "沒有已封存的子代理",
		forked: "從主要對話分支而來",
		working: "處理中",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} 秒`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`
					: `${Math.floor(seconds / 3600)} 小時 ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} 分`,
		archiveOne: (name: string) => `封存${afterHan(name)}`,
		tabTitle: "子代理",
		restoreOne: (name: string) => `還原${afterHan(name)}`,
		unavailable: "無法使用",
		openSubagent: "開啟子代理…",
		spawned: (name: string) => `已啟動子代理${afterHan(name)}`,
		spawnedUnnamed: "已啟動子代理",
		spawning: (name: string) => `正在啟動子代理${afterHan(name)}`,
		spawningUnnamed: "正在啟動子代理",
		itemStarted: "已啟動",
		calls: (count: number, _place: "first" | "later") =>
			count === 1 ? "已呼叫子代理" : `已呼叫子代理 ${formatNumber(count)} 次`,
		messaged: (name: string) => `已傳訊息給${afterHan(name)}`,
		messagedUnnamed: "已傳訊息給子代理",
		readAnswer: (name: string) => `已讀取${spaced(name)}的回覆`,
		readAnswerUnnamed: "已讀取子代理的回覆",
		updated: (name: string) => `已更新${afterHan(name)}`,
		updatedUnnamed: "已更新子代理",
		stoppedAgent: (name: string) => `已停止${afterHan(name)}`,
		stoppedUnnamed: "已停止子代理",
		archivedAgent: (name: string) => `已封存${afterHan(name)}`,
		archivedUnnamed: "已封存子代理",
		called: "子代理呼叫",
		listed: "已列出子代理",
		openAgent: (name: string) => `開啟${spaced(name)}的對話紀錄`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
