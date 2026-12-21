// Simplified Chinese catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/subagents";

export const catalog = {
	namespace: "pi.subagents",
	locale: "zh-Hans",
	messages: {
		kindTitle: "子智能体",
		hiddenLine: "此处已停用：此处及下级的智能体不会启动子智能体（已发送的消息仍会送达）。",
		tickRead: "查看哪些开关已开启",
		tickUse: "启动子智能体并向其发送消息",
		tickEdit: "开启和关闭开关",
		toolsNote: "智能体将任务的一部分委派给子智能体，并接收它们的报告。",
		switchLabel: "启动子智能体并向其发送消息",
		listTitle: "子智能体",
		runningCount: (count: number) => `${formatNumber(count)} 个运行中`,
		failedCount: (count: number) => `${formatNumber(count)} 个失败`,
		summaryLabel: (title: string, counts: string) => `${title}：${counts}`,
		filter: "按名称筛选",
		groupFailed: "失败",
		groupRunning: "运行中",
		groupDone: "已完成",
		archiveDone: "全部归档",
		archived: "已归档",
		noArchived: "没有已归档的子智能体",
		forked: "从主对话派生",
		working: "工作中",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds} 秒`
				: seconds < 3600
					? `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`
					: `${Math.floor(seconds / 3600)} 小时 ${String(Math.floor(seconds / 60) % 60).padStart(2, "0")} 分`,
		archiveOne: (name: string) => `归档 ${name}`,
		tabTitle: "子智能体",
		restoreOne: (name: string) => `恢复 ${name}`,
		unavailable: "不可用",
		openSubagent: "打开子智能体…",
		spawned: (name: string) => `已启动子智能体 ${name}`,
		spawnedUnnamed: "已启动子智能体",
		spawning: (name: string) => `正在启动子智能体 ${name}`,
		spawningUnnamed: "正在启动子智能体",
		itemStarted: "已启动",
		calls: (count: number) => (count === 1 ? "已调用子智能体" : `已调用子智能体 ${formatNumber(count)} 次`),
		messaged: (name: string) => `已向 ${name} 发送消息`,
		messagedUnnamed: "已向子智能体发送消息",
		readAnswer: (name: string) => `已读取 ${name} 的回答`,
		readAnswerUnnamed: "已读取子智能体的回答",
		updated: (name: string) => `已更新 ${name}`,
		updatedUnnamed: "已更新子智能体",
		stoppedAgent: (name: string) => `已停止 ${name}`,
		stoppedUnnamed: "已停止子智能体",
		archivedAgent: (name: string) => `已归档 ${name}`,
		archivedUnnamed: "已归档子智能体",
		called: "子智能体调用",
		listed: "已列出子智能体",
		openAgent: (name: string) => `打开 ${name} 的对话记录`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
