// `SessionInbox { session }` on the server: a session's inbox as its Settings shows it, live, for whoever is present
// there (a workspace of another kind has none: denied as an unknown id or a session the caller isn't in is), and its
// setting for people at Editor there and agents at Admin. Admitted from the caller's answer at the session as the World
// follows it (present: the inbox; Rename, Editor's: Edit for a person; Share, Admin's alone: Edit for a session's
// agents), so a role taken away takes the tick at once. The value follows the store's row and the session's Private as
// the caller's own hold of it says it.

import {
	type Admission,
	type Admit,
	allow,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { inboxSet } from "./inbox.ts";
import { A2AStore } from "./own.server.ts";
import { SessionInbox } from "./own.ts";
import { inboxState } from "./rules.ts";

/** Serves `SessionInbox` on `host` (see the file's head). */
export function serveSessionInbox(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionInbox,
		({ session }, _principal, _admitted, self) => {
			const rows = self.liveQuery(self.get(A2AStore, {}).inboxes.ofSession, { session }, { first: 1 });
			// Held as the caller (the object's references act as its principal): present, so its info says Private.
			const place = self.get(Workspace, { workspace: session });
			const isPrivate = self.derive([place.info], ([info]) => info.present && info.private);
			return {
				inbox: self.derive([rows, isPrivate], ([{ rows: found }, closed]) => inboxState(found[0], closed)),
				setInbox: ({ inbox }, ctx) => inboxSet(session, inbox, isPrivate.value, ctx),
			};
		},
		{ admit: admitAtSession },
	);
}

const READ = allow({});
const EDIT = allow({ granted: ["edit"] });
const NOT_HERE: Admission<never> = deny("agent-to-agent: no session of yours there");

/** `SessionInbox`'s admission (see the file's head): one constant per answer, so an unchanged one re-admits nobody. */
const admitAtSession: Admit<typeof SessionInbox, PiRoamPrincipal> = ({ session }, principal, self) => {
	const caller = callerOfPrincipal(principal);
	// The tick a caller's party kind edits an inbox with: Rename (Editor's) for a person, Share (Admin's) for agents.
	const edits = caller.kind === "person" ? "rename" : "share";
	const kind = self.get(WorkspaceKindOf, { workspace: session }).kind;
	return self.derive([kind, givesTo(self, session, caller)], ([of, answers]) => {
		// Any workspace's id fits the params; `session` is the caller's text (an inherited property of the answers object
		// is no row). A place's id, an unknown one and a session they aren't in are denied alike: no existence oracle.
		if (of !== SessionWorkspace.name || !Object.hasOwn(answers, session)) return NOT_HERE;
		return answers[session]!.ticks.includes(edits) ? EDIT : READ;
	});
};
