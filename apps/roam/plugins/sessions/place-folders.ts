// The session's folders source for what people with Read on a machine reach there (`PlaceFolders`,
// `@earendil-works/pi-roam/v1/server/files`): where the session's main conversation and each subagent not archived work, on
// one machine, live from the agent thing's rows: the main conversation's own location, else the session's; a
// subagent's own, else the main conversation's (its own, else the session's). Files asks it for every place: a
// workspace that is no session has none (`SessionOf` names no agent thing for it). It reads the session's location,
// every conversation's own choices and the archived subagents' keys, each whole (a capped read could lose a
// conversation's own folder and put another in its place), and nothing of the conversations' activity: a subagent's
// report changes none of what it reads. Its folders are a set, sorted, the same array while it is the same.

import type { FacetHost, FolderPath, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PLACE_FOLDERS_SOURCE, sameFolders } from "@earendil-works/pi-roam/v1/server/files";
import type { ConversationSetting, LocationOrNull } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";
import { SessionOf } from "./session-access.ts";
import { AgentStore, type DesiredRow } from "./store.ts";

/** A session's folders on a machine for people with Read there (see the file's head). Server only. */
export const SessionFolders = sessionsPlugin.local("place-folders", PLACE_FOLDERS_SOURCE);

/** Serves `SessionFolders` on `host`. */
export function serveSessionFolders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SessionFolders, ({ workspace, machine }, self) => {
		// Any place is asked, not only sessions: `SessionOf` names no agent thing for a workspace that is no session.
		const agentThing = self.get(SessionOf, { session: workspace as SessionId }).agentThing;
		const store = self.get(AgentStore, {});
		const one = self.derive([agentThing], ([id]) => ({ agentThing: id }));
		// The key: one row.
		const desired = self.liveQuery(store.desired.one, one, { first: 1 });
		const choices = self.list("choices", [[store.settings.ofAgentThing, one]]).value;
		const archived = self.list("archived", [[store.archivedKeys.of, one]]).value;
		let last: FolderPath[] = NONE;
		return {
			folders: self.derive([desired, choices, archived], ([session, chosen, gone]) => {
				const next = foldersOf(session.rows[0], chosen.rows, gone.rows, machine);
				if (!sameFolders(last, next)) last = next;
				return last;
			}),
		};
	});
}

/** No folders: one value. */
const NONE: FolderPath[] = [];

/**
 * The folders on `machine` where the session of `row` works: its main conversation's location (its own choice, else
 * the session's) and each subagent's that `archived` doesn't name (its own, else the main conversation's), each once,
 * sorted. A subagent is a conversation whose choices name it (the registry, `name`).
 */
function foldersOf(
	row: DesiredRow | undefined,
	choices: readonly ConversationSetting[],
	archived: readonly ConversationKey[],
	machine: MachineId,
): FolderPath[] {
	if (row === undefined) return NONE;
	const gone = new Set(archived);
	// A conversation's own location, where it chose one (`null`: nowhere); one without follows the session's.
	const own = new Map<ConversationKey, LocationOrNull>();
	for (const choice of choices) if (choice.location !== undefined) own.set(choice.conversation, choice.location);
	const chosen = (conversation: ConversationKey, otherwise: LocationOrNull) =>
		own.has(conversation) ? (own.get(conversation) ?? null) : otherwise;
	const session = chosen(row.main, row.location);
	const located: LocationOrNull[] = [session];
	for (const choice of choices) {
		if (choice.name !== undefined && choice.conversation !== row.main && !gone.has(choice.conversation))
			located.push(chosen(choice.conversation, session));
	}
	const folders = new Set<FolderPath>();
	for (const location of located) if (location !== null && location.machine === machine) folders.add(location.folder);
	return folders.size === 0 ? NONE : [...folders].sort();
}
