// The coding app's hidden sessions (target §20, "Sessions in lists"): the person's own mark on a session, `Hidden`, and
// the Selection of the sessions they hid below the rail's root, the rail's Hidden section. A hidden session stays live
// (unlike an archived one): it only leaves the tree and Pinned, and the Hidden section's fold lists it. Switch session…
// and the @ lists still find it. The mark is in the plugin's contract, so a plugin can keep a session it made out of the
// way through `MyMarks`; the Selection is the rail's own.

import { bool, marked } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { codingPlugin } from "./plugin.ts";

/** Whether the person hid a session from the rail (`pi.coding.hidden`); the fallback `false` is stored as no mark. */
export const Hidden = codingPlugin.mark("hidden", bool(), false);

/** The sessions anywhere below a workspace the person hid, whatever their age, the newest activity first. */
export const HiddenSessions = codingPlugin.selection("hidden-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: marked(Hidden, true),
	sort: [{ by: "touchedAt", dir: "desc" }],
});
