// p4's bases hold only the API's promised declarations and the base's own code: of p4's files, the page's base bundle,
// the session workers' base and the server's own code read exactly these, and no plugin's or test's file beyond the
// promised declarations (the things layer's and the built-in kinds' files `/v1` re-exports, ERNDL-1244). A later item
// that adds a promised declaration to the API (a built-in kind re-exported by `/v1`) adds its file here on purpose, as
// ERNDL-1346 adds interfaces: `defineInterface` in `/v1` (`interface.ts`, a promised declaration, with the declaration
// policy it shares with kinds, `declaration.ts`), `thingInterface` and the kinds' composed older versions in
// `/v1/server` (`thing-interface.ts`, `interface-accepts.ts`), and holding a thing through an interface, `thingAs`
// (`thing-as.ts`); the setup-scoped collector (`collect.ts`) is read only by the page's and the workers' helpers that
// use it: an edit of any of them then answers "restart needed", as every base file's does. ERNDL-1391 moves
// `checkValue` into `/v1` (`check-value.ts`), so every base reads it. ERNDL-1276 adds the sessions plugin's page
// contract (`SessionMark`'s token) and a session row's status (`markOf`, `status.ts`) to `/v1/web`, so the page's base
// reads them. ERNDL-1631 adds the subagent tools kind to `/v1` (`SubagentToolsKind`, every base), the session's agent
// thing hook (`useSessionAgent`, `session-agent.ts`) and the subagents' tokens to `/v1/web`, and the place resolver
// (`place.ts`) to `/v1/worker`. The server's language follower also reads the internal preference contract and Chrome's language
// declaration, so that the kit's LocaleChoice and /me use the same stored value. What else the bases read
// (Chord's, Durable's, pi-ai's sources) is outside p4 and not listed.

import assert from "node:assert/strict";
import { relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { buildBase, nodeBaseInputs, processConditions, WEB_PREFIX } from "@earendil-works/chord/surfaces";
import { WEB_ENTRY, WORKER } from "../src/install.ts";

/** This checkout's `apps/p4`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** Of a base's files, p4's own, relative to `apps/p4`, sorted. */
function ownFiles(inputs: ReadonlyMap<string, string>): string[] {
	return [...inputs.keys()]
		.filter((path) => !relative(APP, path).startsWith(".."))
		.map((path) => relative(APP, path))
		.sort();
}

/**
 * The promised declarations `/v1` re-exports, which every base reads (ERNDL-1244, ERNDL-1265, ERNDL-1311, ERNDL-1312):
 * the things layer's shared names, kinds, lists, marks, summaries and World views (what they import of the things plugin
 * with them; the install's default home view, ERNDL-1254), the harness's shared names, the control plugin's contract,
 * the sign-in plugin's page object (ERNDL-1271), the built-in kinds and interfaces (the machine interface and This
 * device, ERNDL-1261, whose machine rule, worker registry and picker hook the other bases read), the providers
 * plugin's interface, kinds and model lists (ERNDL-1260), the secrets plugin's vault interface, the sessions plugin's
 * shared names (ERNDL-1250), the backup plugin's kind (ERNDL-1269), the coding tools kind (ERNDL-1268), the instructions
 * kind, the transcript plugin's contract (ERNDL-1267), and the files plugin's contract (ERNDL-1557).
 */
const PROMISED = [
	"plugins/backup/contract.ts",
	"plugins/files/contract.ts",
	"plugins/files/plugin.ts",
	"plugins/backup/messages.ts",
	"plugins/backup/plugin.ts",
	"plugins/coding/plugin.ts",
	"plugins/control/contract.ts",
	"plugins/control/plugin.ts",
	"plugins/environments/contract.ts",
	"plugins/environments/messages.ts",
	"plugins/environments/plugin.ts",
	"plugins/harness/contract.ts",
	"plugins/harness/plugin.ts",
	"plugins/home/contract.ts",
	"plugins/home/plugin.ts",
	"plugins/mentions/contract.ts",
	"plugins/mentions/plugin.ts",
	"plugins/notes/contract.ts",
	"plugins/notes/messages.ts",
	"plugins/notes/plugin.ts",
	"plugins/prompt/contract.ts",
	"plugins/prompt/messages.ts",
	"plugins/prompt/plugin.ts",
	"plugins/providers/contract.ts",
	"plugins/providers/kinds.ts",
	"plugins/providers/messages.ts",
	"plugins/providers/plugin.ts",
	"plugins/secrets/contract.ts",
	"plugins/secrets/plugin.ts",
	"plugins/sessions/contract.ts",
	"plugins/sessions/messages.ts",
	"plugins/sessions/plugin.ts",
	"plugins/sign-in/contract.ts",
	"plugins/sign-in/plugin.ts",
	"plugins/subagents/contract.ts",
	"plugins/subagents/messages.ts",
	"plugins/subagents/plugin.ts",
	"plugins/things/contract.ts",
	"plugins/things/declaration.ts",
	"plugins/things/group.ts",
	"plugins/things/default-app.ts",
	"plugins/things/interface.ts",
	"plugins/things/kind.ts",
	"plugins/things/kinds-view.ts",
	"plugins/things/lists.ts",
	"plugins/things/locate.ts",
	"plugins/things/makes.ts",
	"plugins/things/marks.ts",
	"plugins/things/messages.ts",
	"plugins/things/moves.ts",
	"plugins/things/person.ts",
	"plugins/things/rung-table.ts",
	"plugins/things/rungs.ts",
	"plugins/things/summary.ts",
	"plugins/things/thing-place.ts",
	"plugins/things/workspace.ts",
	"plugins/things/selection-spec.ts",
	"plugins/things/plugin.ts",
	"plugins/tools/contract.ts",
	"plugins/tools/messages.ts",
	"plugins/tools/plugin.ts",
	"plugins/transcript/contract.ts",
];

/**
 * The files every Node base shares: the API's module and its promised declarations, the control messages, the
 * principals.
 */
const SHARED = [
	...PROMISED,
	"src/api/v1/agent-names.ts",
	"plugins/mentions/rank.ts",
	"plugins/things/fold.ts",
	"src/api/v1/check-value.ts",
	"src/api/v1/control.ts",
	"src/api/v1/described.ts",
	"src/api/v1/ids.ts",
	"src/api/v1/index.ts",
	"src/api/v1/plugin.ts",
	"src/api/v1/with-ticks.ts",
	"src/app.ts",
	"src/files.ts",
];

describe("the bases", () => {
	it("the page's base bundle reads the page, `/v1` and `/v1/web`", async () => {
		const base = await buildBase(WEB_ENTRY, "browser", WEB_PREFIX, {}, context);
		assert.deepEqual(
			ownFiles(base.inputs),
			[
				...PROMISED,
				// The page's own marked (apps/p4 pins its version apart from the workspace's): installed under apps/p4.
				"node_modules/marked/lib/marked.esm.js",
				"plugins/chrome/contract.web.ts",
				"plugins/coding/contract.web.ts",
				"plugins/environments/contract.web.ts",
				"plugins/environments/machine-settings-parts.ts",
				"plugins/files/contract.web.ts",
				"plugins/layout/contract.web.ts",
				"plugins/layout/grid-store.ts",
				"plugins/layout/pane-drag.ts",
				"plugins/layout/plugin.ts",
				"plugins/layout/tree.ts",
				"plugins/mentions/contract.web.ts",
				"plugins/mentions/mention-search.ts",
				"plugins/mentions/messages.ts",
				"plugins/mentions/rank.ts",
				"plugins/mentions/sent-value.ts",
				"plugins/mentions/thing-subject.ts",
				"plugins/mentions/things-web.ts",
				"plugins/preferences/contract.ts",
				"plugins/preferences/contract.web.ts",
				"plugins/preferences/messages.ts",
				"plugins/preferences/plugin.ts",
				"plugins/providers/contract.web.ts",
				"plugins/sessions/contract.web.ts",
				"plugins/sessions/conversation-location.ts",
				"plugins/sessions/nearest-defaults.ts",
				"plugins/sessions/session-agent.ts",
				"plugins/sessions/status.ts",
				"plugins/sessions/time-ago.ts",
				"plugins/subagents/contract.web.ts",
				"plugins/login-import/contract.web.ts",
				"plugins/backup/contract.web.ts",
				"plugins/things/app-order.ts",
				"plugins/things/apps.ts",
				"plugins/things/binding.ts",
				"plugins/things/collect.ts",
				"plugins/things/contract.web.ts",
				"plugins/things/dialog.ts",
				"plugins/things/fold.ts",
				"plugins/things/held-make.ts",
				"plugins/things/hosted-route.ts",
				"plugins/things/hosted-view-scope.ts",
				"plugins/things/lists-page.ts",
				"plugins/things/make-elsewhere.ts",
				"plugins/things/make-state.ts",
				"plugins/things/me.ts",
				"plugins/things/move-drag.ts",
				"plugins/things/move-drop.ts",
				"plugins/things/move-options.ts",
				"plugins/things/move-read.ts",
				"plugins/things/names.ts",
				"plugins/things/one-per-place-state.ts",
				"plugins/things/overridden-start.ts",
				"plugins/things/override-state.ts",
				"plugins/things/page-holds.ts",
				"plugins/things/page-view.ts",
				"plugins/things/path-rows.ts",
				"plugins/things/people-page.ts",
				"plugins/things/pi-settings.ts",
				"plugins/things/recommended.ts",
				"plugins/things/row-tokens.ts",
				"plugins/things/share-order.ts",
				"plugins/things/shown-targets.ts",
				"plugins/things/texts.ts",
				"plugins/things/thing-as-page.ts",
				"plugins/things/thing-page.ts",
				"plugins/things/thing-part.ts",
				"plugins/things/use-view-order.ts",
				"plugins/things/view-host.ts",
				"plugins/things/view-order.ts",
				"plugins/things/views.ts",
				"plugins/transcript/contract.web.ts",
				"plugins/transcript/plugin.ts",
				"src/api/v1/agent-names.ts",
				"src/api/v1/check-value.ts",
				"src/api/v1/described.ts",
				"src/api/v1/follow-links.ts",
				"src/api/v1/held.ts",
				"src/api/v1/ids.ts",
				"src/api/v1/index.ts",
				"src/api/v1/link.ts",
				"src/api/v1/page-history.ts",
				"src/api/v1/pi-mark.ts",
				"src/api/v1/plugin.ts",
				"src/api/v1/popup.ts",
				"src/api/v1/route.ts",
				"src/api/v1/sheet.ts",
				"src/api/v1/sign-out.ts",
				"src/api/v1/viewport.ts",
				"src/api/v1/web.ts",
				"src/api/v1/with-ticks.ts",
				"src/app.ts",
				"src/web/messages.ts",
				"src/web/page.css",
				"src/web/components.ts",
				"src/web/page.tsx",
				"src/web/reset.css",
				"src/web/signed-out.tsx",
				"src/web/too-old.tsx",
			].sort(),
		);
	});

	it("the session workers' base reads the worker's bootstrap, `/v1` and `/v1/worker`", async () => {
		const inputs = await nodeBaseInputs(WORKER.entry, processConditions(WORKER.execArgv, undefined), context);
		assert.deepEqual(
			ownFiles(inputs),
			[
				...SHARED,
				"plugins/environments/contract.worker.ts",
				"plugins/harness/again-when.ts",
				"plugins/harness/contract.worker.ts",
				"plugins/mentions/contract.worker.ts",
				"plugins/mentions/thing-subject.ts",
				"plugins/mentions/things-type.ts",
				"plugins/providers/contract.worker.ts",
				"plugins/sessions/place.ts",
				"plugins/sessions/stop.ts",
				"plugins/things/agent-make.ts",
				"plugins/things/collect.ts",
				"plugins/things/contract.worker.ts",
				"plugins/things/get-thing.ts",
				"plugins/things/thing-harness.ts",
				"plugins/things/thing-tools.ts",
				"plugins/transcript/plugin.ts",
				"src/api/v1/admit-by-session-access.ts",
				"src/api/v1/chord-scope.ts",
				"src/api/v1/providers.ts",
				"src/api/v1/session-access.ts",
				"src/api/v1/worker.ts",
				"src/daemons.ts",
				"src/local-socket.ts",
				"src/worker.ts",
			].sort(),
		);
	});

	it("the server's own code reads the command, the server, `/v1` and `/v1/server`", async () => {
		const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));
		const inputs = await nodeBaseInputs(bin, processConditions(["--conditions=source"], undefined), context);
		assert.deepEqual(
			ownFiles(inputs),
			[
				...SHARED,
				// `p4 restore` runs the backup plugin's restore before any server does.
				"plugins/backup/restore.ts",
				"plugins/backup/uploader.ts",
				"plugins/chrome/plugin.ts",
				"plugins/mcp/contract.server.ts",
				"plugins/mcp/contract.ts",
				"plugins/mcp/messages.ts",
				"plugins/mcp/plugin.ts",
				"plugins/chrome/language-preference.ts",
				"plugins/environments/contract.server.ts",
				"plugins/preferences/contract.ts",
				"plugins/environments/kept-terminals.ts",
				"plugins/preferences/contract.server.ts",
				"plugins/preferences/plugin.ts",
				"plugins/providers/contract.server.ts",
				"plugins/providers/list-offers.ts",
				"plugins/secrets/contract.server.ts",
				"plugins/sign-in/contract.server.ts",
				"plugins/things/admission.ts",
				"plugins/things/binding.ts",
				"plugins/things/callers.ts",
				"plugins/things/contract.server.ts",
				"plugins/things/my-marks.ts",
				"plugins/things/interface-accepts.ts",
				"plugins/things/owner-access.ts",
				"plugins/things/thing-as.ts",
				"plugins/things/thing-interface.ts",
				"plugins/things/thing-references.ts",
				"plugins/things/thing-server.ts",
				"plugins/things/things-object.ts",
				"plugins/things/selection-list.ts",
				"plugins/transcript/plugin.ts",
				"src/api/v1/providers.ts",
				"src/api/v1/server.ts",
				"src/api/v1/session-access.ts",
				"src/apply-records.ts",
				"src/applying.ts",
				"src/base-code.ts",
				"src/base-code-changes.ts",
				"src/bin.ts",
				"src/closing-link.ts",
				"src/current-workers.ts",
				"src/daemons.ts",
				"src/install.ts",
				"src/installable.ts",
				"src/links.ts",
				"src/locale-choice.ts",
				"src/local-socket.ts",
				"src/failure-lines.ts",
				"src/followed-value.ts",
				"src/minimum-node.ts",
				"src/observed-plugins.ts",
				"src/plugin-failures.ts",
				"src/route-recovery.ts",
				"src/server.ts",
			].sort(),
		);
	});
});
