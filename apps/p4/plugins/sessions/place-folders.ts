// The session's folders source for what people with Read on a machine reach there (`PlaceFolders`,
// `@earendil-works/p4/v1/server/files`): where the session's main conversation works and where each subagent not
// archived works (a conversation's own location, else the session's), on one machine, live from the agent thing's
// rows. Files asks it for every place: a workspace that is no session has none (`SessionOf` names no agent thing for
// it). A subagent archived drops its folder; one moved takes its new one.

import type { FacetHost, FolderPath, P4Principal, SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { PLACE_FOLDERS_SOURCE } from "@earendil-works/p4/v1/server/files";
import type { ConversationSetting, LocationOrNull, SubagentRow } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SessionOf } from "./session-access.ts";
import { AgentStore, type DesiredRow } from "./store.ts";

/** A session's folders on a machine for people with Read there (see the file's head). Server only. */
export const SessionFolders = sessionsPlugin.local("place-folders", PLACE_FOLDERS_SOURCE);

/**
 * How many of a session's conversations' choices and of its subagents not archived are read. Past it the later
 * subagents' folders are left out (fewer folders: closed), and a conversation whose choice is not read follows the
 * session's location, which is among them already.
 */
const CONVERSATIONS_READ = 500;

/** Serves `SessionFolders` on `host`. */
export function serveSessionFolders(host: FacetHost<P4Principal>): void {
	host.serve(SessionFolders, ({ workspace, machine }, self) => {
		// Any place is asked, not only sessions: `SessionOf` names no agent thing for a workspace that is no session.
		const agentThing = self.get(SessionOf, { session: workspace as SessionId }).agentThing;
		const store = self.get(AgentStore, {});
		const one = self.derive([agentThing], ([id]) => ({ agentThing: id }));
		const live = self.derive([agentThing], ([id]) => ({ agentThing: id, archived: false }));
		const desired = self.liveQuery(store.desired.one, one, { first: 1 });
		const settings = self.liveQuery(store.settings.ofAgentThing, one, { first: CONVERSATIONS_READ });
		const subagents = self.liveQuery(store.subagents.of, live, { first: CONVERSATIONS_READ });
		let last: FolderPath[] = [];
		return {
			// A subagent's report re-reads its row (its activity): the same folders keep their value.
			folders: self.derive([desired, settings, subagents], ([session, choices, running]) => {
				const next = foldersOf(session.rows[0], choices.rows, running.rows, machine);
				if (next.length !== last.length || next.some((folder, at) => folder !== last[at])) last = next;
				return last;
			}),
		};
	});
}

/**
 * The folders on `machine` where the session of `row` works: its main conversation's location (its own choice, else
 * the session's) and each subagent's of `subagents` (its own, else the session's), each once, in that order.
 */
function foldersOf(
	row: DesiredRow | undefined,
	choices: readonly ConversationSetting[],
	subagents: readonly SubagentRow[],
	machine: MachineId,
): FolderPath[] {
	if (row === undefined) return [];
	// A conversation's own location, where it chose one (`null`: nowhere); one without follows the session's.
	const own = new Map<ConversationKey, LocationOrNull>();
	for (const choice of choices) if (choice.location !== undefined) own.set(choice.conversation, choice.location);
	const chosen = (conversation: ConversationKey, otherwise: LocationOrNull) =>
		own.has(conversation) ? (own.get(conversation) ?? null) : otherwise;
	const session = chosen(row.main, row.location);
	const located = [session, ...subagents.map((subagent) => chosen(subagent.conversation, session))];
	const folders = new Set<FolderPath>();
	for (const location of located) if (location !== null && location.machine === machine) folders.add(location.folder);
	return [...folders];
}
