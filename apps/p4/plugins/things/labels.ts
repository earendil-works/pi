// A party's label as the things layer's lists show it (target §14; the people lists, the picker, Who may's lines), read
// by key from the World's caches (no names are kept: the cached rows hold them), under the hidden-names rule: a
// session's agent is named by its session only for a reader present in that session, else it has no label (`""`,
// `unnamed`: the page says "an agent" in its own words). The World routes a change of a label to the sources showing
// it by the party's key (`world.ts`): a person's, a group's or a session's row; and since whom an agent is named for
// is a presence question, a commit that changes presence anywhere re-rows every shown agent, by key, and a session
// made, gone or back its agent in every list of parties (nothing records which presence a label read).

import type { AccessRules, Who } from "./access-rules.ts";
import type { Caches } from "./caches.ts";
import type { Party } from "./contract.ts";

/** A party's label: its text, whether it is unnamed (an agent the reader may not name), its folded text. */
export type Label = { readonly label: string; readonly unnamed: boolean; readonly sort: string };

/**
 * Party `party`'s label for reader `who` (see the file's head): a person's or a group's name, a session's agent by the
 * session's name for a reader present in that session (a keyed presence check), else unnamed; `undefined` for a party
 * that is gone (and for Everyone here and the Agents, which have none).
 */
export function labelOf(
	r: { readonly rules: AccessRules; readonly c: Caches },
	party: Party,
	who: Who,
): Label | undefined {
	switch (party.kind) {
		case "person":
			return labelled(r.c.persons.get({ person: party.person }));
		case "group":
			return labelled(r.c.groups.get({ group: party.group }));
		case "agent": {
			const line = r.c.workspaces.get({ workspace: party.session });
			if (line === undefined) return undefined;
			return r.rules.presentAt(party.session, who) ? labelled(line) : UNNAMED;
		}
		default:
			return undefined;
	}
}

const UNNAMED: Label = { label: "", unnamed: true, sort: "" };

/** A named record's label (a person's, a group's, a session's line): its name and its folded name. */
export function labelled(row: { readonly name: string; readonly sort: string } | undefined): Label | undefined {
	return row === undefined ? undefined : { label: row.name, unnamed: false, sort: row.sort };
}
