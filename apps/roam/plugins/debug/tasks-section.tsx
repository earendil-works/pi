// The Session Info pane's tasks: Durable's live task graph as a tree (a conversation's tasks, the tasks they own), live
// as it changes, and the scheduler's inspection (each task's record, why one is blocked, the queued and placed
// inputs), loaded again at each tick.

import type { TaskGraph, TaskGraphNode } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import styles from "./info.module.css";
import { type Debug, useLoad } from "./loads.ts";
import { type DebugWords, messages } from "./messages.ts";
import { Block, Fold, Json } from "./parts.tsx";

/** The tasks of the session's worker: `tasks` the live graph. */
export function TasksSection({
	debug,
	tasks,
	tick,
}: {
	readonly debug: Debug;
	readonly tasks: unknown;
	readonly tick: number;
}) {
	const { t } = useMessages(messages);
	const load = useCallback((d: Debug, ctx: Context) => d.inspect({}, ctx), []);
	const inspection = useLoad(debug, load, tick);
	const graph = taskGraphOf(tasks);
	const rows = graph === null ? [] : treeRows(Object.values(graph.tasks));
	return (
		<>
			<Block note={t("tasksNote")} title={t("liveTasks")}>
				{rows.length === 0 ? (
					<p className={styles.note}>{t("noTasks")}</p>
				) : (
					<table className={styles.table} data-debug-tasks="">
						<thead>
							<tr>
								<th>{t("task")}</th>
								<th>{t("state")}</th>
								<th className={styles.number}>{t("conversation")}</th>
							</tr>
						</thead>
						<tbody>
							{rows.map(({ node, depth }) => (
								<tr key={node.id}>
									<td style={{ paddingInlineStart: `${depth * 1.25 + 0.5}rem` }}>
										<span className={styles.mono}>
											#{node.id} {node.kind}
										</span>
										{node.background ? <span className={styles.faded}> · {t("background")}</span> : null}
										{node.abortRequested ? <span className={styles.error}> · {t("aborting")}</span> : null}
									</td>
									<td className={node.blocked === undefined ? undefined : styles.error}>
										{stateText(node, t)}
									</td>
									<td className={styles.number}>{node.conversationId}</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</Block>
			<Fold title={t("scheduler")}>{() => <Json value={inspection.value ?? null} />}</Fold>
		</>
	);
}

/** Whether conversation `conversation` has a live task in `tasks` (the followed graph): something of it runs or waits. */
export function conversationIsLive(tasks: unknown, conversation: ConversationKey): boolean {
	const graph = taskGraphOf(tasks);
	if (graph === null) return false;
	return Object.values(graph.tasks).some((task) => String(task.conversationId) === conversation);
}

/** The followed graph as Durable's `TaskGraph` (`null` before the harness opened). */
function taskGraphOf(tasks: unknown): TaskGraph | null {
	// Cast: the followed graph is Durable's `TaskGraph`, `unknown` on the wire.
	return tasks as TaskGraph | null;
}

/** A task as a row of the tree: the node and how deep it sits. */
type TreeRow = { readonly node: TaskGraphNode; readonly depth: number };

/** `nodes` as the tree's rows: each conversation-owned task by id, the tasks it owns right below it. */
function treeRows(nodes: readonly TaskGraphNode[]): TreeRow[] {
	const owned = new Map<number, TaskGraphNode[]>();
	const roots: TaskGraphNode[] = [];
	const ids = new Set(nodes.map((node) => node.id));
	for (const node of [...nodes].sort((a, b) => a.id - b.id)) {
		// An owner no longer live: the task shows as a root (Durable lists live tasks only).
		if (node.owner === undefined || !ids.has(node.owner)) roots.push(node);
		else owned.set(node.owner, [...(owned.get(node.owner) ?? []), node]);
	}
	const rows: TreeRow[] = [];
	const add = (node: TaskGraphNode, depth: number) => {
		rows.push({ node, depth });
		for (const child of owned.get(node.id) ?? []) add(child, depth + 1);
	};
	for (const root of roots) add(root, 0);
	return rows;
}

/** A task's state in words: its status and phase, what it waits on, why it is blocked. */
function stateText(node: TaskGraphNode, t: DebugWords): string {
	if (node.blocked !== undefined) return t("blocked", node.blocked);
	const { state } = node;
	switch (state.status) {
		case "pending":
		case "running":
			return `${state.status} · ${state.phase}`;
		case "waiting": {
			const tasks = state.on.map((id) => `#${id}`);
			return `${t("waitingOn", tasks)} · ${state.phase}`;
		}
		case "sleeping":
			return state.until === undefined
				? `${state.status} · ${state.phase}`
				: `${t("sleepingUntil", state.until)} · ${state.phase}`;
		case "completing":
			return `${state.status} · ${state.outcome}`;
	}
}
