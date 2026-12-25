// What the tests of people's Selections select (test code: `test/things/selection-people.test.ts`,
// `selection-oracle.test.ts`, `selection-stress.test.ts`): thing kinds letting people in at different rungs (a page at
// Viewer, a draft at Editor, a lent one at Admin or by a plugin role, a policed one at Participant that device policy may
// hold back, a tool that lets in agents alone), places to put them in, a mark, and the Selections over them.

import { admin, bool, editor, obj, participant, type Rung, viewer } from "@earendil-works/pi-roam/v1";
import { shelfPlugin } from "./plugin.ts";

const label = (key: string) => ({ namespace: shelfPlugin.name, key, params: [] });

/** The plugin role that lets in on a lent thing, whatever the rung beside it. */
export const Borrower = shelfPlugin.role("borrower", { label: label("borrower") });

/** A page read at `reads`, written at Editor (a test reloads the plugin with its rung raised). */
export const pageAt = (reads: Rung) =>
	shelfPlugin.thing("page", {
		version: 1,
		make: { atLeast: editor },
		ticks: {
			read: { label: label("read"), atLeast: reads },
			write: { label: label("write"), gives: ["read"], atLeast: editor },
		},
	});

/** A page: read at Viewer, written at Editor. */
export const Page = pageAt(viewer);

/** A draft: its one tick Editor's, so a Viewer or a Participant isn't let in on it. */
export const Draft = shelfPlugin.thing("draft", {
	version: 1,
	make: { atLeast: editor },
	ticks: { edit: { label: label("edit"), atLeast: editor } },
});

/** A lent thing: its one tick Admin's or a borrower's. */
export const Lent = shelfPlugin.thing("lent", {
	version: 1,
	make: { atLeast: editor },
	ticks: { take: { label: label("take"), atLeast: [admin, Borrower] } },
});

/** A policed thing: its one tick Participant's; device policy may restrict its kind (`server.ts`). */
export const Policed = shelfPlugin.thing("policed", {
	version: 1,
	make: { atLeast: editor },
	ticks: { use: { label: label("use"), atLeast: participant } },
});

/** A tool: its one tick is agents' alone, so no person is let in on it, an owner neither. */
export const Tool = shelfPlugin.thing("tool", {
	version: 1,
	ticks: { run: { label: label("run"), for: "agents", atLeast: participant } },
});

/** Every thing kind of the shelf. */
export const SHELF_THINGS = [Page, Draft, Lent, Policed, Tool] as const;

/** A room: a place holding places. */
export const Room = shelfPlugin.workspace("room", { leaf: false, make: { atLeast: editor }, input: obj({}) });

/** A booth: a place holding no places (a session's shape, with no agents and no worker). */
export const Booth = shelfPlugin.workspace("booth", { leaf: true, make: { atLeast: editor }, input: obj({}) });

/** A person's own mark on a row. */
export const Starred = shelfPlugin.mark("starred", bool(), false);

/** Every thing of the shelf below a workspace, by name. */
export const ThingsBelow = shelfPlugin.selection("things-below", {
	kinds: SHELF_THINGS,
	depth: "everything",
	sort: [{ by: "name", dir: "asc" }],
});

/** Every workspace and thing below a workspace, grouped by where they are. */
export const ByPlace = shelfPlugin.selection("by-place", {
	kinds: "all",
	depth: "everything",
	group: "where",
	sort: [{ by: "name", dir: "asc" }],
});

/** Every thing of the shelf below a workspace, in the order of where it is, its own name last. */
export const ByWhere = shelfPlugin.selection("by-where", {
	kinds: SHELF_THINGS,
	depth: "everything",
	sort: [{ by: "where", dir: "asc" }],
});

/** The pages right in a workspace, newest first. */
export const PagesHere = shelfPlugin.selection("pages-here", {
	kinds: [Page],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The shelf's Selections. */
export const SHELF_SELECTIONS = [ThingsBelow, ByPlace, ByWhere, PagesHere] as const;
