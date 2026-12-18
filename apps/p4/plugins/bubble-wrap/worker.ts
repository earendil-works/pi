// The bubble wrap kind on a session's worker: an acting kind (nothing is held for it), its one tool `make` in the
// kind's code-mode namespace `pi__bubble_wrap__sheet`: a sheet in the session or a place with a role there. The agent
// shows it beside the conversation with `pi__things__workspace__open`.

import { defineFacet, obj, opt, str, WorkspaceId } from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/p4/v1/worker/harness";
import { SheetId, SheetKind } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, SheetKind, {
		description: "Bubble wrap: a sheet of bubbles people pop together, live.",
		tools: ({ here }) => [make(here)],
	});
});

/** pi__bubble_wrap__sheet__make: a sheet in the session, or in `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a sheet of bubble wrap in your session, or in a place (${WORKSPACE_FROM}). Show it to the person with ` +
			`pi__things__workspace__open. Answers \`{ sheet }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ sheet: SheetId }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				sheet: await chord((ctx) => makeAsAgents(here, workspace, SheetKind, { name, input: {} }, ctx), context),
			}),
	});
}
