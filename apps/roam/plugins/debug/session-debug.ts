// `SessionDebug` served on a session's worker: reads of the open harness's Durable for the debug view, each opening
// the harness for its call (a worker just started: the call waits for it as long as its caller's context lets it).
// The task graph is followed once per worker however many people read it, across the harnesses the worker opens.

import { readdir, stat } from "node:fs/promises";
// machine-paths: this worker's own data folder, on the server's machine (never a machine's path).
import { join } from "node:path";
import {
	type Context,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	unknown,
	until,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	admitBySessionAccess,
	type Conversation,
	type EntryId,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings, type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { conversationDetail } from "./conversation-detail.ts";
import { SessionDebug, type StepsPage, type WorkerOverview } from "./own.ts";
import { debugPlugin } from "./plugin.ts";
import { rawJson } from "./raw-json.ts";
import { stepOf } from "./steps.ts";

/** Durable's task graph, followed once for every reader of it. */
const FollowedTasks = debugPlugin.local("followed-tasks", {
	version: 1,
	params: {},
	members: { graph: unknown() },
});

/** Serves `SessionDebug` on `host`, and the one follow of the task graph behind it. */
export function serveSessionDebug(host: FacetHost<PiRoamPrincipal>): void {
	// No linger: a follower left after its last reader would keep the worker from its idle stop.
	host.serve(FollowedTasks, (_params, self) => {
		const harness = self.registry(SessionHarness);
		self.retryOn(harness);
		const graph = self.follow(harness, (open: OpenHarness, observer, ctx) =>
			open.durable.observeTaskGraph(observer, ctx),
		);
		return { graph };
	});
	host.serve(
		SessionDebug,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const runtime = self.registry(WorkerRuntime);
			const settings = self.registry(HarnessSettings);
			// Defined: `until` answers the first value its test passes.
			const opened = async (ctx: Context): Promise<OpenHarness> =>
				(await until(harness, (found) => found !== undefined, ctx))!;
			const open = async (
				key: ConversationKey,
				ctx: Context,
			): Promise<{ harness: OpenHarness; conversation: Conversation }> => {
				const value = await opened(ctx);
				const found = await value.durable.conversation(conversationId(key), ctx);
				if (found === undefined) throw invalid("args", `debug: no conversation ${key} here`);
				return { harness: value, conversation: found };
			};
			const followed = self.get(FollowedTasks, {});
			return {
				tasks: () => followed.graph,
				overview: async (_args, ctx) => {
					const value = await opened(ctx);
					return overviewOf(value, runtime.value.dir, settings.value, ctx);
				},
				conversation: async ({ conversation }, ctx) => {
					const { harness: value, conversation: found } = await open(conversation, ctx);
					return conversationDetail(value.durable, found, ctx);
				},
				steps: async ({ conversation, before, limit }, ctx): Promise<StepsPage> => {
					const { conversation: found } = await open(conversation, ctx);
					const page = await found.entries(
						// Cast: an entry id is Durable's branded number; the wire gives a plain one, checked by the schema.
						{ ...(before === undefined ? {} : { maxEntryId: (before - 1) as EntryId }), order: "descending" },
						limit,
						undefined,
						ctx,
					);
					return { steps: page.items.map(stepOf).reverse(), more: page.next !== undefined };
				},
				entry: async ({ conversation, entry }, ctx) => {
					const { conversation: found } = await open(conversation, ctx);
					// Cast: an entry id is Durable's branded number; the wire gives a plain one, checked by the schema.
					const id = entry as EntryId;
					const page = await found.entries({ minEntryId: id, maxEntryId: id }, 1, undefined, ctx);
					const record = page.items[0];
					if (record === undefined)
						throw invalid("args", `debug: no entry ${entry} in conversation ${conversation}`);
					return rawJson(record);
				},
				inspect: async (_args, ctx) => rawJson(await (await opened(ctx)).durable.inspect(ctx)),
			};
		},
		{ admit: admitBySessionAccess(SessionDebug) },
	);
}

/** The worker's process, the session's storage at `dir` and Durable's state (see `WorkerOverview`). */
async function overviewOf(
	open: OpenHarness,
	dir: string,
	settings: unknown,
	context: Context,
): Promise<WorkerOverview> {
	const inspection = await open.durable.inspect(context);
	const memory = process.memoryUsage();
	return {
		process: {
			pid: process.pid,
			node: process.version,
			platform: process.platform,
			arch: process.arch,
			uptimeMs: Math.round(process.uptime() * 1000),
			rss: memory.rss,
			heapUsed: memory.heapUsed,
			heapTotal: memory.heapTotal,
			external: memory.external,
		},
		storage: { dir, files: await filesIn(dir) },
		durable: {
			scheduling: inspection.scheduling,
			closing: open.closing,
			active: open.active.value,
			wakeAt: open.deadline.value.wakeAt ?? null,
			tasks: inspection.tasks.length,
			submissions: inspection.submissions.length,
			usage: rawJson(await open.durable.usage(context)),
		},
		runSettings: rawJson(settings),
	};
}

/** The files right in `dir` with their sizes, by name (the store and its journal). */
async function filesIn(dir: string): Promise<{ name: string; bytes: number }[]> {
	const names = (await readdir(dir)).sort();
	const files: { name: string; bytes: number }[] = [];
	for (const name of names) {
		const found = await stat(join(dir, name));
		if (found.isFile()) files.push({ name, bytes: found.size });
	}
	return files;
}
