// A session's agents archiving their own session (target §9, "Archiving its own session"): the `archive` tool of the
// session kind and the work that archives once the run ends.
//
// An archive freezes the session's work at once (its worker ends; a restore resumes what was under way), so it never
// happens inside the tool's call: there the call itself would be cut off, and the run resumed at a restore would see
// it interrupted and might archive again. The tool only marks the calling conversation's run (`ArchiveMarkDoc`, the
// run's first entry); once that run answered, its `afterRun` hook asks for `ArchiveOwn`, which the run waits for, and
// which archives through `OwnAgent.archive` (the server's archive, their role in the session deciding). A run that
// fails or is stopped never archives: its mark names a run that never answers, and the next run is another one. A
// restore resumes `ArchiveOwn` with the run: a memo written before the archive makes it end without archiving again.
//
// Only a top-level conversation (the main agent) archives: a subagent's archive would end its owner's work. The tool
// checks the agents' Move in the session first, so a refusal comes at the call; the server checks it again at the
// archive.

import {
	agentTool,
	type Context,
	forbidden,
	invalid,
	lit,
	obj,
	reportError,
	type SessionId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	defineDoc,
	defineExtension,
	defineTask,
	type EntryId,
	type Extension,
	GenerationTask,
	hook,
	hookTask,
	LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	ROLE_FIX,
	type SessionObjects,
	topLevel,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionWorkspace } from "./contract.ts";
import { OwnAgent } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

/** The tool's name (`pi__sessions__session__archive`). */
export const ARCHIVE_OWN_TOOL = agentTool(SessionWorkspace.name, "archive");

/**
 * `archive`: marks the calling conversation's run so that the session is archived once the run answered (see the
 * file's head); `here` is the session's workspace, held as its worker.
 */
export function archiveOwnTool(here: SessionObjects["here"]) {
	return defineTool({
		name: ARCHIVE_OWN_TOOL,
		description:
			"Archives your own session once this run ends with your answer: write your last message as usual; then the " +
			"session goes out of the lists and its work stops until it is restored (a person's Restore, or an agent's " +
			"pi__things__workspace__restore with its id). A run that fails or is stopped archives nothing. Main agent " +
			"only; needs Move in your session (Editor). Only when you were asked to.",
		parameters: obj({}),
		structuredOutputSchema: obj({ archives: lit("when this run ends") }),
		// Marking the same run again writes the same mark.
		replay: "safe",
		execute: async (_args, api, context) => {
			if (!(await topLevel(api, context)))
				throw forbidden("sessions: a subagent can't archive the session; it is your owner's");
			if (withTicks(here, "move") === undefined)
				throw forbidden(`sessions: you may not archive this session: it needs Move (Editor) (${ROLE_FIX})`);
			await api.commit(async (tx) => {
				const run = (await tx.doc(LiveDoc, api.conversationId)).run;
				// Recorded for every run Durable starts now; only one started by an older version lacks it.
				if (run?.first === undefined) throw invalid("args", "sessions: this run can't be marked to archive");
				(await tx.doc(ArchiveMarkDoc, api.conversationId)).run = run.first;
			}, context);
			return answered({ archives: "when this run ends" as const });
		},
	});
}

/**
 * The run of a conversation that archives the session once it answered: its first entry (`LiveRun.first`, also the
 * `afterRun` hook's `first`); `null`: none. A fork starts with none: the mark is its run's.
 */
const ArchiveMarkDoc = defineDoc<{ run: EntryId | null }>({
	kind: sessionsPlugin.id("archive-mark"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ run: null }),
	checkpointWhen: () => true,
});

/**
 * The extension archiving session `session` once a marked run answered: its `afterRun` hook and `ArchiveOwn`, the task
 * the run waits for.
 */
export function archiveOwnExtension(session: SessionId): Extension {
	const ArchiveOwn = archiveOwnTask(session);
	return defineExtension({
		name: sessionsPlugin.id("archive-own"),
		tasks: [ArchiveOwn],
		hooks: [
			hook(GenerationTask, {
				afterRun: async (run, api, context) => {
					const mark = await api.snapshot(ArchiveMarkDoc, api.conversationId, context);
					return mark?.run === run.first ? { tasks: [hookTask(ArchiveOwn, null)] } : undefined;
				},
			}),
		],
	});
}

/** The memo `ArchiveOwn` writes before its archive: a run of it that finds it archives no more. */
const TRIED = "tried";

/**
 * Archives session `session` once, through `OwnAgent.archive`, then clears the conversation's mark. A refusal at the
 * archive (the agents' role changed since the call) is reported; the run has answered by then.
 */
function archiveOwnTask(session: SessionId) {
	return defineTask<null, { phase: "archive" }, null>({
		name: sessionsPlugin.id("archive-own"),
		version: 1,
		initial: () => ({ phase: "archive" }),
		phases: {
			archive: async (_task, runtime, context) => {
				// The archive ends this worker, maybe before this task's end is committed: the restored session runs it
				// again, and the memo, written first, keeps it from archiving twice.
				if ((await runtime.memo<boolean>(TRIED, context)) === undefined) {
					await runtime.memo(TRIED, true, context);
					await archive(session, context);
				}
				await runtime.commit(async (tx) => {
					(await tx.doc(ArchiveMarkDoc, runtime.conversationId)).run = null;
					return { status: "terminal", outcome: { status: "completed", result: null } };
				}, context);
			},
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});
}

/** Archives session `session` as its worker (`OwnAgent.archive`); a refusal is reported, a cancellation passes on. */
async function archive(session: SessionId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => (await ctx.get(OwnAgent, { session })).archive({}, ctx), context);
	} catch (error) {
		// The archive ending this worker cancels the call: nothing to report then.
		if (context.abortSignal?.aborted === true) throw error;
		reportError(`sessions: archiving session ${session}`, error, context);
	}
}
