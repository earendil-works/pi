// Browse files (`files-commands.tsx`) on page stand-ins: the Files pane's side entry's commands, mounted as a session
// view with a side area mounts them, open the Files pane where the view's conversation starts (the session's location
// here), through that view's area, from the view's command scope. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/pi-roam/v1";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { FilesCommands } from "../files-commands.tsx";
import type { FilesView } from "../spot.ts";
import { ConversationStart } from "../start.tsx";
import filesWeb from "../web.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const where = { machine: "slayer", folder: "/home/a/pi" } as never;
const main = ids.conversation("1");

const conversations = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), [
	{
		conversation: main,
		name: "",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
]);
const settings = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);

/** Where the Files pane was asked to open. */
const opened: (FilesView | undefined)[] = [];

/** The view: a command scope with a button to put the focus inside, the Files pane's commands handled in it. */
function View() {
	return (
		<CommandScope>
			<button data-in="" type="button" />
			{/* Where the conversation starts, as the handler reads it: a case presses once it is known. */}
			<ConversationStart conversation={main} session={sessionOf(session)}>
				{(start) => <output data-start="">{start.kind}</output>}
			</ConversationStart>
			<FilesCommands conversation={main} open={(view) => void opened.push(view)} session={sessionOf(session)} />
		</CommandScope>
	);
}

describe("Browse files", () => {
	let page: PageStandIns | undefined;

	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});

	afterEach(async () => {
		const done = page;
		page = undefined;
		opened.length = 0;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("opens the Files pane where the view's conversation starts", async () => {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Session",
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
						},
					],
				},
				builtIns: ["commands", "things", "transcript", "sessions", "mentions", "preferences"],
				facets: [{ name: "files", facet: filesWeb }],
				serve: [
					piKeysStandIn(),
					conversations,
					settings,
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: constant(where),
						main: constant(main),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
		page.render(<View />);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "at"));
		document.querySelector<HTMLElement>("[data-in]")?.focus();
		await openMenu(page, "Browse files");
		await pickRow(page, "Browse files");
		await waitFor(() =>
			assert.deepEqual(opened, [{ conversation: main, spot: { machine: "slayer", path: "/home/a/pi" } }]),
		);
	});
});
