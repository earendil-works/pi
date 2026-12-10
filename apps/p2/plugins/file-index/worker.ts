// `@` file completion through the environment's pi-env daemon (`openFileSearch`): one search per conversation
// location, whose walk runs in the daemon while queries rank what it found so far; Tab's directory listings through the
// workspace.
import type { ConversationId } from "@earendil-works/pi-durable";
import type { FileSearch } from "@earendil-works/pi-durable/env";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	canSend,
	defineFacet,
	FileIndex,
	FileIndexCache,
	forbidden,
} from "@p2/app/v1";
import { conversationEnvironment, harnessOf, workerOf } from "@p2/app/v1/worker";
import { WorkspaceBackend, workspacePath } from "../workspace/contract.ts";

/** Prefixes outside the session directory: completion is cwd-relative (section 8.2). */
export const outOfScope = (query: string): boolean => /^(?:\/|~|\.\.(?:\/|$))/.test(query);

/**
 * After files changed, a search is opened again once it is this many times as old as its walk took: a repository
 * (walked in a fraction of a second) follows changes within about a second, a home folder (walked in many seconds)
 * is not walked over and over while files in it keep changing.
 */
const REOPEN_FACTOR = 5;
const REOPEN_MIN_MS = 1000;

/**
 * Directories listed but searched only once the query names them (`@node_modules/`): dependencies, caches, trash and
 * macOS bundles, which hold most of a home folder's entries and are rarely what a mention means.
 */
const DEFER = [
	"node_modules",
	".cache",
	"Caches",
	".npm",
	".pnpm-store",
	".yarn",
	".cargo",
	".rustup",
	".gradle",
	".m2",
	".venv",
	"__pycache__",
	".Trash",
	"*.app",
	"*.bundle",
	"*.framework",
	"*.photoslibrary",
	"*.xcassets",
];

/** A search of the conversation's location at one version, and what tells when it is due to be opened again. */
type Open = {
	readonly version: number;
	readonly changes: number;
	readonly opened: number;
	readonly search: Promise<FileSearch>;
	/** How long the walk took, once a query found it complete. */
	walked?: number;
};

export default defineFacet((host) => {
	host.serve(
		FileIndexCache,
		({ conversation }, self) => {
			// The workspace's environment, confinement and watch (its `changes` counter).
			const backend = self.get(WorkspaceBackend, { conversation });
			const harness = harnessOf(self);
			const worker = workerOf(self);
			const state = self.open(
				async () => {
					let open: Open | undefined;
					/** Closes a search no query uses any more, apart from any query's cancellation. */
					const close = (stale: Open, context: Context = BACKGROUND_CONTEXT): void => {
						void stale.search.then(
							(search) => search.close(context),
							// A search that failed to open has nothing to close; its query reported the failure.
							() => undefined,
						);
					};
					/**
					 * The search of the conversation's location now: a move makes the old one older at once; changed files
					 * make it due once it is `REOPEN_FACTOR` times as old as its walk took (never while it still walks).
					 */
					const current = (context: Ctx): Promise<FileSearch> => {
						const version = worker().location.version;
						const changes = backend.changes.value ?? 0;
						if (open?.version === version) {
							const due =
								open.changes !== changes &&
								open.walked !== undefined &&
								Date.now() - open.opened >= Math.max(REOPEN_MIN_MS, REOPEN_FACTOR * open.walked);
							if (!due) return open.search;
						}
						if (open) close(open);
						const search = start(context);
						open = { version, changes, opened: Date.now(), search };
						// A failed open is not kept: the next query tries again.
						search.catch(() => {
							if (open?.search === search) open = undefined;
						});
						return search;
					};
					/** Opens a search at the conversation's location (canonical root, as the workspace confines it). */
					const start = (context: Ctx): Promise<FileSearch> =>
						worker().liveness.call(async () => {
							const handle = await harness().durable.conversation(conversation as ConversationId, context);
							if (!handle) throw new Error("The conversation is gone");
							const { env } = await conversationEnvironment(harness().environments, handle.id, context);
							// This device runs `NodeExecutionEnv` when no daemon is found: in a source checkout, build it
							// (`npm --prefix packages/env run build:daemon`, apps/p2/DEV.md).
							if (env.openFileSearch === undefined)
								throw new Error(
									"File search needs the pi-env daemon; in a source checkout build it with npm run build:daemon",
								);
							const root = await env.canonicalPath(env.cwd, context);
							if (!root.ok) throw root.error;
							const opened = await env.openFileSearch(root.value, { defer: DEFER }, context);
							if (!opened.ok) throw opened.error;
							return opened.value;
						});
					return {
						query: async (text: string, limit: number, context: Ctx) => {
							const used = current(context);
							const at = open;
							const result = await (await used).query(text, { limit }, context);
							if (!result.ok) {
								// A lost connection ends the search: the next query opens a new one.
								if (open === at && at) {
									close(at);
									open = undefined;
								}
								throw result.error;
							}
							if (result.value.complete && at && at.walked === undefined) at.walked = Date.now() - at.opened;
							return result.value;
						},
						close: (context: Context) => {
							if (open) close(open, context);
							open = undefined;
						},
					};
				},
				(value, _reason, context) => value.close(context),
			);
			return {
				changes: backend.changes,
				complete: async ({ query, limit }, ctx) => {
					if (outOfScope(query)) return { items: [], truncated: false, complete: true };
					const { matches, truncated, complete } = await state.value.query(query, limit ?? 20, ctx);
					return { items: matches, truncated, complete };
				},
				list: async ({ path }, ctx) => {
					const relative = path.replace(/\/+$/, "");
					if (relative && workspacePath(relative) === undefined) throw new Error("Invalid path");
					const result = await backend.query({ kind: "list", path: relative }, ctx);
					if (result.kind !== "list") throw new Error("Unexpected workspace result");
					return {
						entries: result.entries.map((entry) => ({ name: entry.name, dir: entry.kind === "directory" })),
						truncated: result.truncated,
					};
				},
			};
		},
		// Typing pauses keep the search; switching back to a conversation soon reuses it.
		{ linger: 60_000 },
	);

	host.serve(FileIndex, ({ session, conversation }, principal, self) => {
		// Participants only, as the workspace (canSend): view-only guests get no file names.
		if (!canSend(principal, session)) throw forbidden("participants only");
		const cache = self.get(FileIndexCache, { conversation });
		return {
			changes: cache.changes,
			complete: (args, ctx) => cache.complete(args, ctx),
			list: (args, ctx) => cache.list(args, ctx),
		};
	});
});
