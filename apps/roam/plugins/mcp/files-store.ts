// The MCP files store (`pi.mcp.files-store`): each MCP files thing's switches, one document keyed by the thing's id,
// and the sign-ins of the servers its files name by URL, another (each server's key to its Secrets token and a revision
// new at every sign-in, the tokens replaced since that still wait to leave Secrets, and those put into Secrets but not
// selected yet). Never listed, sorted or
// searched, so documents, not tables. It checks no caller (the things layer admits) and touches no secret:
// `McpFileCredentials` is the sign-ins' one writer. A switch write passes the lock check in its commit (the files may
// lock Pi's switches).

import {
	arr,
	type FacetHost,
	keyed,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { checkLocks, policySnapshot } from "@earendil-works/pi-roam/v1/server";
import { McpServerKey } from "./contract.ts";
import { FIRST_SWITCHES, McpFilesId, McpFilesKind, McpFilesSwitches, SomeFilesSwitches } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** Every MCP files thing's switches, by the thing's id; absent until first written (`at`: `FIRST_SWITCHES`). */
const Switches = mcpPlugin.document("files", {
	schema: McpFilesSwitches,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => FIRST_SWITCHES,
	// Two booleans: each write stores the whole value as a new base, so only the latest is kept and a load replays
	// nothing.
	checkpointWhen: () => true,
});

/**
 * An MCP files thing's sign-ins: by server key, the Secrets token of its sign-in and its revision (new at every
 * sign-in: what tells a session's worker to connect again); the tokens replaced since (`retired`), and those a sign-in
 * put into Secrets but did not select yet (`pending`), each still in Secrets until removed.
 */
const FileSignIns = obj({
	signIns: map(obj({ token: str(), revision: str() })),
	retired: arr(str()),
	pending: arr(str()),
});

/** An MCP files thing's sign-ins (see `FileSignIns`). */
export type FileSignIns = Static<typeof FileSignIns>;

/** Every MCP files thing's sign-ins, by the thing's id; none until the first. */
const SignIns = mcpPlugin.document("file-sign-ins", {
	schema: FileSignIns,
	version: 1,
	keyed: true,
	persist: true,
	initial: (): FileSignIns => ({ signIns: {}, retired: [], pending: [] }),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The MCP files things' switches and sign-ins, and their writes. */
export const McpFilesStore = mcpPlugin.local("files-store", {
	// The switches and the sign-ins.
	version: 2,
	params: {},
	members: {
		/** MCP files thing `key`'s switches: `get` answers `undefined` until first written, `at` `FIRST_SWITCHES`. */
		switches: keyed(McpFilesSwitches),
		/**
		 * Sets the switches given of thing `thing`; the others stay. A write still under way when the thing is deleted can
		 * land after `clear` and leave its value behind; nothing reads it then.
		 */
		set: method(obj({ thing: McpFilesId, switches: SomeFilesSwitches })),
		/** MCP files thing `key`'s sign-ins: `at` none until the first. */
		signIns: keyed(FileSignIns),
		/** Every MCP files thing with sign-ins kept (a Pi's few: the sweep at activation reads them all). */
		withSignIns: method(obj({}), arr(McpFilesId)),
		/** Notes Secrets token `token` of thing `thing` as put but not selected yet. */
		addPending: method(obj({ thing: McpFilesId, token: str({ min: 1 }) })),
		/**
		 * Selects Secrets token `token` (no longer pending) as the sign-in of server `key` of thing `thing` at `revision`,
		 * replacing the last.
		 */
		setSignIn: method(obj({ thing: McpFilesId, key: McpServerKey, token: str({ min: 1 }), revision: str() })),
		/** Drops the sign-in of server `key` of thing `thing`. Safe to repeat. */
		dropSignIn: method(obj({ thing: McpFilesId, key: McpServerKey })),
		/** Takes `tokens` (gone from Secrets) off thing `thing`'s retired and pending ones. */
		forget: method(obj({ thing: McpFilesId, tokens: arr(str()) })),
		/** Removes thing `thing`'s switches and sign-ins. Safe to repeat. */
		clear: method(obj({ thing: McpFilesId })),
	},
});

/** The switches' names. */
const SWITCH_NAMES = ["machineFile", "projectFile"] as const;

/** Serves `McpFilesStore` on `host`. */
export function serveFilesStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(McpFilesStore, (_params, self) => {
		const switches = self.document(Switches);
		const signIns = self.document(SignIns);
		const policy = policySnapshot(self);
		return {
			switches,
			set: ({ thing, switches: given }, ctx) =>
				self.tx(async (tx) => {
					const draft = await tx.draft(switches, thing);
					const changes: { field: string; from: boolean; to: boolean }[] = [];
					for (const field of SWITCH_NAMES) {
						const to = given[field];
						if (to === undefined) continue;
						changes.push({ field, from: draft[field], to });
						draft[field] = to;
					}
					tx.check(() => checkLocks(policy, McpFilesKind.name, thing, changes, ctx));
					return null;
				}, ctx),
			signIns,
			withSignIns: async (_args, ctx) => {
				const things: McpFilesId[] = [];
				// The documents are keyed by their MCP files thing's id (`thing` of every write).
				for await (const key of signIns.keys(ctx)) things.push(key as McpFilesId);
				return things;
			},
			addPending: async ({ thing, token }, ctx) => {
				await signIns.change(
					thing,
					(draft) => {
						draft.pending.push(token);
					},
					ctx,
				);
				return null;
			},
			setSignIn: async ({ thing, key, token, revision }, ctx) => {
				await signIns.change(
					thing,
					(draft) => {
						draft.pending = draft.pending.filter((one) => one !== token);
						const old = draft.signIns[key];
						if (old !== undefined) draft.retired.push(old.token);
						draft.signIns[key] = { token, revision };
					},
					ctx,
				);
				return null;
			},
			dropSignIn: async ({ thing, key }, ctx) => {
				await signIns.change(
					thing,
					(draft) => {
						const old = draft.signIns[key];
						if (old === undefined) return;
						draft.retired.push(old.token);
						delete draft.signIns[key];
					},
					ctx,
				);
				return null;
			},
			forget: async ({ thing, tokens }, ctx) => {
				await signIns.change(
					thing,
					(draft) => {
						draft.retired = draft.retired.filter((token) => !tokens.includes(token));
						draft.pending = draft.pending.filter((token) => !tokens.includes(token));
					},
					ctx,
				);
				return null;
			},
			clear: async ({ thing }, ctx) => {
				// Its secrets go with the thing (Secrets retires a deleted thing's own).
				await switches.retire(thing, ctx);
				await signIns.retire(thing, ctx);
				return null;
			},
		};
	});
}
