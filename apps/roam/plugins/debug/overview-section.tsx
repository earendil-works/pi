// The Session Info pane's overview: the session as its agent thing has it on the server (its conversations and their
// runs), the worker process, where the session is stored, Durable's scheduling, every model's usage and the run
// settings the plugins give.

import { Text } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback } from "react";
import styles from "./info.module.css";
import { type Debug, useLoad } from "./loads.ts";
import { messages } from "./messages.ts";
import type { WorkerOverview } from "./own.ts";
import { Block, Figures, Fold, Json, Pairs } from "./parts.tsx";

/** The overview of session `session`. */
export function OverviewSection({
	session,
	debug,
	tick,
}: {
	readonly session: SessionId;
	readonly debug: Debug;
	readonly tick: number;
}) {
	const { t } = useMessages(messages);
	// Cast: `overview` answers a `WorkerOverview`, `unknown` on the wire.
	const load = useCallback(async (d: Debug, ctx: Context) => (await d.overview({}, ctx)) as WorkerOverview, []);
	const { value, error } = useLoad(debug, load, tick);
	return (
		<>
			<SessionBlock session={session} />
			{value === undefined ? (
				error === undefined ? (
					<Text className={styles.faded}>{t("loading")}</Text>
				) : (
					<ErrorLine text={error} />
				)
			) : (
				<WorkerBlocks overview={value} />
			)}
		</>
	);
}

/** What the overview reads of the session's agent thing. */
const AGENT_READ = ["main", "model", "location", "conversations"] as const;

/** The session as the server has it: its ids, model, location and conversations with their runs. */
function SessionBlock({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, AGENT_READ);
	if (agent.kind !== "ready") return null;
	const { main, model, location, conversations } = agent.held.data;
	return (
		<Block title={t("session")}>
			<Pairs
				pairs={[
					[
						t("sessionId"),
						<span key="value" className={styles.mono}>
							{session}
						</span>,
					],
					[t("mainConversation"), main ?? t("none")],
					[t("model"), model === null ? t("none") : `${model.model} · ${model.thinking}`],
					[
						t("modelProvider"),
						model === null || model.provider === "" ? (
							t("none")
						) : (
							<span key="value" className={styles.mono}>
								{model.provider}
							</span>
						),
					],
					[
						t("location"),
						location === null ? (
							t("none")
						) : (
							<span key="value" className={styles.mono}>
								{location.folder}
							</span>
						),
					],
				]}
			/>
			<table className={styles.table}>
				<thead>
					<tr>
						<th>{t("conversation")}</th>
						<th>{t("model")}</th>
						<th>{t("runState")}</th>
						<th className={styles.number}>{t("lastActivity")}</th>
					</tr>
				</thead>
				<tbody>
					{conversations.rows.map((row) => (
						<tr data-debug-conversation-row={row.conversation} key={row.conversation}>
							<td>
								{row.conversation === main ? t("main") : row.name}{" "}
								<span className={styles.faded}>#{row.conversation}</span>
							</td>
							<td className={styles.mono}>{row.model === null ? t("none") : row.model.model}</td>
							<td className={row.run.kind === "failed" ? styles.error : undefined}>
								{row.run.kind === "failed" ? `${row.run.kind}: ${row.run.reason}` : row.run.kind}
							</td>
							<td className={styles.number}>
								{row.lastActivityAt === 0 ? t("none") : t("moment", row.lastActivityAt)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</Block>
	);
}

/** The worker's blocks: its process, the storage, Durable, usage and run settings. */
function WorkerBlocks({ overview }: { readonly overview: WorkerOverview }) {
	const { t } = useMessages(messages);
	const { process, storage, durable } = overview;
	const usage = usageRows(durable.usage);
	return (
		<>
			<Block title={t("storage")} note={t("storageNote")}>
				<Pairs
					pairs={[
						[
							t("folder"),
							<span key="value" className={styles.mono}>
								{storage.dir}
							</span>,
						],
					]}
				/>
				<table className={styles.table}>
					<tbody>
						{storage.files.map((file) => (
							<tr key={file.name}>
								<td className={styles.mono}>{file.name}</td>
								<td className={styles.number}>{t("bytes", file.bytes)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</Block>
			<Block title={t("durable")}>
				<Figures
					figures={[
						[t("scheduling"), durable.scheduling],
						[t("workToRun"), durable.active ? t("yes") : t("no")],
						[t("liveTasks"), t("count", durable.tasks)],
						[t("submissions"), t("count", durable.submissions)],
						[t("nextWake"), durable.wakeAt === null ? t("none") : t("clock", durable.wakeAt)],
					]}
				/>
			</Block>
			<Block title={t("usage")} note={t("usageNote")}>
				<table className={styles.table}>
					<thead>
						<tr>
							<th>{t("model")}</th>
							<th className={styles.number}>{t("input")}</th>
							<th className={styles.number}>{t("output")}</th>
							<th className={styles.number}>{t("cacheRead")}</th>
							<th className={styles.number}>{t("cacheWrite")}</th>
							<th className={styles.number}>{t("cost")}</th>
						</tr>
					</thead>
					<tbody>
						{usage.map((row) => (
							<tr key={row.name}>
								<td className={styles.mono}>{row.name}</td>
								<td className={styles.number}>{t("compact", row.input)}</td>
								<td className={styles.number}>{t("compact", row.output)}</td>
								<td className={styles.number}>{t("compact", row.cacheRead)}</td>
								<td className={styles.number}>{t("compact", row.cacheWrite)}</td>
								<td className={styles.number}>{t("dollars", row.cost)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</Block>
			<Block title={t("workerProcess")}>
				<Figures
					figures={[
						[t("pid"), String(process.pid)],
						[t("runtime"), `${process.node} · ${process.platform}/${process.arch}`],
						[t("uptime"), t("duration", process.uptimeMs)],
						[t("memory"), t("bytes", process.rss)],
						[t("heap"), t("heapOf", process.heapUsed, process.heapTotal)],
					]}
				/>
			</Block>
			<Fold title={t("runSettings")}>{() => <Json value={overview.runSettings} />}</Fold>
		</>
	);
}

/** One model's or tool's usage line. */
type UsageRow = {
	readonly name: string;
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly cost: number;
};

/** Durable's `UsageState` (`{ models, tools }`, each by name) as rows, the models' first. */
function usageRows(usage: unknown): UsageRow[] {
	// Cast: Durable's usage document, plain JSON from the worker.
	const state = usage as {
		readonly models?: Readonly<Record<string, RawUsage>>;
		readonly tools?: Readonly<Record<string, RawUsage>>;
	};
	return [...Object.entries(state.models ?? {}), ...Object.entries(state.tools ?? {})].map(([name, each]) => ({
		name,
		input: each.input,
		output: each.output,
		cacheRead: each.cacheRead,
		cacheWrite: each.cacheWrite,
		cost: each.cost.total,
	}));
}

/** pi-ai's usage as the worker sends it. */
type RawUsage = {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly cost: { readonly total: number };
};
