// Browse files (`files-commands.tsx`) in a page: the Files pane's side entry's commands, mounted as a session view with a
// side area mounts them, open the Files pane where the view's conversation starts (the session's location here), through
// that view's area, from the view's command scope. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { openMenu, pickRow } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { FilesCommands } from "../files-commands.tsx";
import type { FilesView } from "../spot.ts";
import { ConversationStart } from "../start.tsx";
import { filesPage, MAIN } from "./files-page.tsx";

/** Where the Files pane was asked to open. */
const opened: (FilesView | undefined)[] = [];

/** The view: a command scope with a button to put the focus inside, the Files pane's commands handled in it. */
function View({ session }: { readonly session: SessionId }) {
	return (
		<CommandScope>
			<button data-in="" type="button" />
			{/* Where the conversation starts, as the handler reads it: a case presses once it is known. */}
			<ConversationStart conversation={MAIN} session={session}>
				{(start) => <output data-start="">{start.kind}</output>}
			</ConversationStart>
			<FilesCommands conversation={MAIN} open={(view) => void opened.push(view)} session={session} />
		</CommandScope>
	);
}

describe("Browse files", () => {
	onPlatform("Win32");

	it("opens the Files pane where the view's conversation starts", async () => {
		const { page, session, machine, dir } = await filesPage({
			builtIns: ["commands", "things", "transcript", "sessions", "mentions", "preferences", "files"],
			facets: [],
		});
		page.render(<View session={session} />);
		await waitFor(() => assert.equal(document.querySelector("[data-start]")?.textContent, "at"));
		document.querySelector<HTMLElement>("[data-in]")?.focus();
		await openMenu(page, "Browse files");
		await pickRow(page, "Browse files");
		await waitFor(() => assert.deepEqual(opened, [{ conversation: MAIN, spot: { machine, path: dir } }]));
	});
});
