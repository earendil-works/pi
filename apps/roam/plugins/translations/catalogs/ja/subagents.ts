// Japanese catalog for pi.subagents.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/subagents";

export const catalog = {
	namespace: "pi.subagents",
	locale: "ja",
	messages: {
		kindTitle: "サブエージェントツール",
		hiddenLine:
			"ここでは無効：ここと下位のエージェントはサブエージェントを開始できません（送信済みのメッセージは引き続き届きます）。",
		tickRead: "どのスイッチがオンかを確認",
		tickUse: "サブエージェントの開始とメッセージ送信",
		tickEdit: "スイッチのオン/オフを切り替え",
		toolsNote: "エージェントはタスクの一部をサブエージェントに任せ、その報告を受け取ります。",
		switchLabel: "サブエージェントの開始とメッセージ送信",
		listTitle: "サブエージェント",
		runningCount: (count: number) => `${formatNumber(count)}件実行中`,
		failedCount: (count: number) => `${formatNumber(count)}件失敗`,
		allCount: (count: number) => formatNumber(count),
		summaryLabel: (title: string, counts: readonly string[]) => `${title}：${counts.join("、")}`,
		filter: "名前で絞り込み",
		groupFailed: "失敗",
		failedOther: "回答なしで終了しました",
		groupRunning: "実行中",
		groupDone: "完了",
		archiveDone: "すべてアーカイブ",
		archived: "アーカイブ済み",
		noArchived: "アーカイブ済みのサブエージェントはありません",
		forked: "メインの会話から分岐",
		working: "作業中",
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds}秒`
				: seconds < 3600
					? `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, "0")}秒`
					: `${Math.floor(seconds / 3600)}時間${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}分`,
		archiveOne: (name: string) => `${name}をアーカイブ`,
		tabTitle: "サブエージェント",
		restoreOne: (name: string) => `${name}を復元`,
		unavailable: "利用できません",
		openSubagent: "サブエージェントを開く…",
		spawned: (name: string) => `サブエージェント「${name}」を開始`,
		spawnedUnnamed: "サブエージェントを開始",
		spawning: (name: string) => `サブエージェント「${name}」を開始中`,
		spawningUnnamed: "サブエージェントを開始中",
		itemStarted: "開始",
		calls: (count: number) =>
			count === 1 ? "サブエージェントを呼び出し" : `サブエージェントを${formatNumber(count)}回呼び出し`,
		messaged: (name: string) => `「${name}」にメッセージを送信`,
		messagedUnnamed: "サブエージェントにメッセージを送信",
		readAnswer: (name: string) => `「${name}」の回答を読み取り`,
		readAnswerUnnamed: "サブエージェントの回答を読み取り",
		updated: (name: string) => `「${name}」を更新`,
		updatedUnnamed: "サブエージェントを更新",
		stoppedAgent: (name: string) => `「${name}」を停止`,
		stoppedUnnamed: "サブエージェントを停止",
		archivedAgent: (name: string) => `「${name}」をアーカイブ`,
		archivedUnnamed: "サブエージェントをアーカイブ",
		called: "サブエージェント呼び出し",
		listed: "サブエージェントを一覧表示",
		openAgent: (name: string) => `${name}のトランスクリプトを開く`,
		listNames: (names: readonly string[]) =>
			new Intl.ListFormat("ja", { style: "long", type: "conjunction" }).format(names),
		groupWorking: (names: string) => `${names} が作業中`,
		groupFinished: (names: string) => `${names} が完了`,
		startedWorking: (name: string) => `${name} が作業を開始`,
		finishedAgent: (name: string) => `${name} が完了`,
		failedAgent: (name: string) => `${name} が失敗`,
		agentStopped: (name: string) => `${name} が停止`,
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
