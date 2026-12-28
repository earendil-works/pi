// Simplified Chinese catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";
import { afterHan, spaced } from "./spacing.ts";

export const catalog = {
	namespace: "pi.subagents",
	locale: "zh-Hans",
	messages: {
		kindTitle: "子 Agent 工具",
		hiddenLine: "此处已停用：此处及下级的 Agent 不会启动子 Agent（已发送的消息仍会送达）。",
		tickRead: "查看哪些开关已开启",
		tickUse: "启动子 Agent 并向其发送消息",
		tickEdit: "开启或关闭各项开关",
		toolsNote: "Agent 将任务的一部分委派给子 Agent，并接收它们的报告。",
		switchLabel: "启动子 Agent 并向其发送消息",
		listTitle: "子 Agent",
		runningCount: (count: number) => `${formatNumber(count)} 个正在运行`,
		failedCount: (count: number) => `${formatNumber(count)} 个失败`,
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title}：${counts.join("，")}`,
		filter: "按名称筛选",
		groupFailed: "失败",
		failedOther: "已结束，未给出回答",
		groupRunning: "运行中",
		groupDone: "已完成",
		archiveDone: "全部归档",
		archived: "已归档",
		noArchived: "没有已归档的子 Agent",
		forked: "从主对话派生",
		working: "工作中",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} 秒`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`
					: `${Math.floor(seconds / 3600)} 小时 ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} 分`,
		archiveOne: (name: string) => `归档${afterHan(name)}`,
		tabTitle: "子 Agent",
		restoreOne: (name: string) => `恢复${afterHan(name)}`,
		unavailable: "不可用",
		openSubagent: "打开子 Agent…",
		spawned: (name: string) => `已启动子 Agent ${name}`,
		spawnedUnnamed: "已启动子 Agent",
		spawning: (name: string) => `正在启动子 Agent ${name}`,
		spawningUnnamed: "正在启动子 Agent",
		itemStarted: "已启动",
		calls: (count: number) => (count === 1 ? "已调用子 Agent" : `已调用子 Agent ${formatNumber(count)} 次`),
		messaged: (name: string) => `已向${spaced(name)}发送消息`,
		messagedUnnamed: "已向子 Agent 发送消息",
		readAnswer: (name: string) => `已读取${spaced(name)}的回答`,
		readAnswerUnnamed: "已读取子 Agent 的回答",
		updated: (name: string) => `已更新${afterHan(name)}`,
		updatedUnnamed: "已更新子 Agent",
		stoppedAgent: (name: string) => `已停止${afterHan(name)}`,
		stoppedUnnamed: "已停止子 Agent",
		archivedAgent: (name: string) => `已归档${afterHan(name)}`,
		archivedUnnamed: "已归档子 Agent",
		called: "子 Agent 调用",
		listed: "已列出子 Agent",
		openAgent: (name: string) => `打开${spaced(name)}的对话记录`,
		listNames: (names: readonly string[]) =>
			new Intl.ListFormat("zh-Hans", { style: "long", type: "conjunction" }).format(names),
		groupWorking: (names: string) => `${names} 正在工作`,
		groupFinished: (names: string) => `${names} 已完成`,
		startedWorking: (name: string) => `${name} 开始工作`,
		finishedAgent: (name: string) => `${name} 已完成`,
		failedAgent: (name: string) => `${name} 失败`,
		agentStopped: (name: string) => `${name} 已停止`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
