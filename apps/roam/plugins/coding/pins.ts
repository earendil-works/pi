// The coding app's pins (target §20, "Sessions in lists"): the person's own mark on a session, `Pinned`, and the
// Selection of the sessions they pinned below the rail's root, the rail's Pinned section. Shared by the server (serves
// both) and the page (sets the mark, names the Selection); not in the plugin's contract: a third-party sidebar declares
// its own pin mark.

import { allOf, bool, marked } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Hidden } from "./hidden.ts";
import { codingPlugin } from "./plugin.ts";

/** Whether the person pinned a session (`pi.coding.pinned`); the fallback `false` is stored as no mark. */
export const Pinned = codingPlugin.mark("pinned", bool(), false);

/**
 * The sessions anywhere below a workspace the person pinned, whatever their age, the newest activity first; not the
 * ones they also hid (`hidden.ts`), which come back to Pinned once unhidden.
 */
export const PinnedSessions = codingPlugin.selection("pinned-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: allOf(marked(Pinned, true), marked(Hidden, false)),
	sort: [{ by: "touchedAt", dir: "desc" }],
});
