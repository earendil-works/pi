// Where Files starts in a conversation's view, in a page (`start.tsx`): the main conversation's view starts at the
// session's location and never renders again for another conversation's activity; a subagent's view starts where the
// subagent works, its own location once it has one.
// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { ConversationStart, type FilesStart } from "../start.tsx";
import { filesPage, folder, MAIN } from "./files-page.tsx";

/** A view's start as it draws it. */
function Shown({ start }: { readonly start: FilesStart }) {
	return <output data-start="">{start.kind === "at" ? start.folder : start.kind}</output>;
}

/** The start of `conversation`'s view. */
function View({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	return (
		<ConversationStart conversation={conversation} session={session}>
			{(start) => <Shown start={start} />}
		</ConversationStart>
	);
}

/** What reads the session's conversations beside the view: the subagent's last activity, and whether it is at work. */
const CONVERSATIONS = ["conversations"] as const;

function Activity({ session, of }: { readonly session: SessionId; readonly of: ConversationKey }) {
	const hold = useSessionAgent(session, CONVERSATIONS);
	const rows = hold.kind === "ready" ? hold.held.data.conversations.rows : [];
	const row = rows.find((each) => each.conversation === of);
	return <p data-activity="">{`${row?.lastActivityAt ?? ""} ${row?.run.kind ?? ""}`}</p>;
}

const start = () => document.querySelector("[data-start]")?.textContent;
const activity = () => document.querySelector("[data-activity]")?.textContent;

/** The page of a session with a subagent, the session's worker writing into its conversations. */
async function opened() {
	const { page, session, machine, home, dir } = await filesPage({ files: { w: folder, sub: folder } });
	const writes = await written(page, session);
	const subagent = await writes.branch({}, context);
	await asAgent(session, "addAgent", { conversation: subagent, name: "agent-2" });
	return { page, session, machine, dir, writes, subagent, elsewhere: `${home}/sub` };
}

describe("where Files starts in a conversation's view", () => {
	// Page audit: every view's start read the session's conversations, so each conversation's activity rendered the
	// main view's Files pane, attach and mentions again.
	it("starts the main conversation's view at the session's location, never rendering it for another's activity", async () => {
		const { page, session, dir, writes, subagent } = await opened();
		await writes.answer({ conversation: subagent, text: "First", at: 100 }, context);
		page.render(
			<>
				<View conversation={MAIN} session={session} />
				<Activity of={subagent} session={session} />
			</>,
		);
		await waitFor(() => assert.equal(start(), dir));
		await waitFor(() => assert.equal(activity(), "100 idle"));
		page.rendered("Shown");
		await writes.answer({ conversation: subagent, text: "Second", at: 101 }, context);
		await waitFor(() => assert.equal(activity(), "101 idle"));
		await writes.run({ conversation: subagent, running: true }, context);
		await waitFor(() => assert.equal(activity(), "101 busy"));
		await page.loaded();
		assert.deepEqual(page.rendered("Shown"), []);
		await writes.run({ conversation: subagent, running: false }, context);
		await waitFor(() => assert.equal(activity(), "101 idle"));
	});

	it("starts a subagent's view where it works: the session's location, its own once moved", async () => {
		const { page, session, machine, dir, subagent, elsewhere } = await opened();
		page.render(<View conversation={subagent} session={session} />);
		await waitFor(() => assert.equal(start(), dir));
		await asAgent(session, "moveLocation", { conversation: subagent, location: { machine, folder: elsewhere } });
		await waitFor(() => assert.equal(start(), elsewhere));
		await asAgent(session, "moveLocation", { conversation: subagent, location: null });
		await waitFor(() => assert.equal(start(), dir));
	});
});
