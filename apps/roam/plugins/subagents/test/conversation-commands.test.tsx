// The subagents' command (`conversation-commands.tsx`) on a page with two sessions (`agents-page.ts`), each placing
// `ConversationCommands` inside its own conversation opener and command scope: Open subagent… lists the session's
// subagents (a working one saying so), ranked by the query, and a pick opens it through the opener of the view
// around the focus; with the focus in a view whose session has no subagents it isn't offered for the other one's.
// The platform is Windows here, so `mod` is Ctrl.

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { OpenConversationProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { BY, present } from "../../../test/world-page.tsx";
import { ConversationCommandsView } from "../conversation-commands.tsx";
import { agentsPage } from "./agents-page.ts";

/** The conversations each view's opener was asked to show, by session. */
const opened: { readonly session: SessionId; readonly conversation: ConversationKey }[] = [];

/** A host of `session`: its opener records, a button puts the focus inside. */
function View({ session }: { readonly session: SessionId }) {
	const [open] = useState(() => (conversation: ConversationKey) => void opened.push({ session, conversation }));
	return (
		<OpenConversationProvider value={open}>
			<CommandScope>
				<button data-in={session} type="button" />
				<ConversationCommandsView session={session} />
			</CommandScope>
		</OpenConversationProvider>
	);
}

/** A's reviewer works and writer rests. B has none. */
async function openedPage() {
	opened.length = 0;
	const { page, session: A, writer, agents } = await agentsPage(["reviewer", "writer"]);
	const B = sessionOf(
		await page.things.makeWorkspace({
			kind: SessionWorkspace.name,
			workspace: page.team,
			name: "Loose ends",
			input: {},
			by: BY,
		}),
	);
	await writer.run({ conversation: agents[0]!, running: true }, context);
	page.render(
		<>
			<View session={A} />
			<View session={B} />
		</>,
	);
	await present(`[data-in="${A}"]`);
	await page.loaded();
	return { page, A, B, selected: agents[1]! };
}

/** Puts the focus in session `session`'s view, then opens the menu. */
async function openIn(page: ComponentPage, session: SessionId, title?: string) {
	(await present(`[data-in="${session}"]`)).focus();
	await openMenu(page, title);
}

/** The page's rows' texts: each row's title and its hint. */
function choices(): readonly string[] {
	return Array.from(
		document.querySelectorAll("[data-command-menu] [data-command-row]"),
		(element) => element.textContent,
	);
}

describe("the subagents' conversation commands", () => {
	onPlatform("Win32");
	it("opens a subagent in the view around the focus, from a page of the session's subagents", async () => {
		const { page, A, selected } = await openedPage();
		await openIn(page, A, "Open subagent…");
		await pickRow(page, "Open subagent…");
		await waitFor(() => assert.deepEqual(choices(), ["reviewerWorking", "writer"]));
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "wri");
		await waitFor(() => assert.deepEqual(menuRows(), ["writer"]));
		await pickRow(page, "writer");
		await waitFor(() => assert.deepEqual(opened, [{ session: A, conversation: selected }]));
		await waitFor(menuClosed);
	});

	it("isn't offered with the focus in a view whose session has no subagents", async () => {
		const { page, A, B } = await openedPage();
		await openIn(page, A, "Open subagent…");
		await page.user.keyboard("{Escape}");
		await waitFor(menuClosed);
		await openIn(page, B);
		assert.ok(!menuRows().includes("Open subagent…"), menuRows().join(", "));
	});
});
