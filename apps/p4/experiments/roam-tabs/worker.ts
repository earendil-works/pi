// The roam-tabs plugin on a session's worker: the session setup kind's harness part. While the nearest setup thing
// grants the agents Configure, the agent gets `configure_session` (`configure-tool.ts`) and, while its session is not
// configured yet, a prompt section asking it to call that first. Both are built once per session: the part's things
// decide only whether they are given.

import { defineFacet } from "@earendil-works/p4/v1";
import { type HarnessPart, type HarnessSession, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { configureTool } from "./configure-tool.ts";
import { SetupKind } from "./contract.ts";
import { hintSection } from "./setup-hint.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, SetupKind, setupPart);
});

/** What the nearest setup thing (held last: `stacking: "nearest"`) gives while it grants Configure. */
function setupPart(things: readonly HeldThing<typeof SetupKind>[], session: HarnessSession): HarnessPart {
	const nearest = things.at(-1);
	if (nearest === undefined || !nearest.granted.has("configure")) return {};
	return partOf(session);
}

/** Each session's part, built once: the harness compares tools and sections by identity. */
const parts = new WeakMap<HarnessSession, HarnessPart>();

/** Session `session`'s part: `configure_session` and the setup hint. */
function partOf(session: HarnessSession): HarnessPart {
	const known = parts.get(session);
	if (known !== undefined) return known;
	const part: HarnessPart = { tools: [configureTool(session)], prompt: hintSection(session) };
	parts.set(session, part);
	return part;
}
