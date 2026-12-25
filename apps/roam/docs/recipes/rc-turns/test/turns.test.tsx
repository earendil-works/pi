// The turns plugin's parts in a real transcript of a session, whose conversation a test plugin's worker writes as the
// agent would (the page loads this plugin's own `web.tsx` by itself): who speaks above the turn, the run's steps under its line, a link under the message.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { Transcript, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { TranscriptProbe } from "../../../../test/plugins/transcript-probe/contract.ts";
import { worldPage } from "../../../../test/world-page.tsx";

it("draws who speaks above a turn, its steps as they run, and a link under a message", async () => {
	const { page, session } = await worldPage(
		{
			as: "owner",
			builtIns: ["transcript", "mentions", "preferences"],
			// The coding app's links, without the app.
			components: [componentOf(TranscriptEntryLink, ({ entry, children }) => children(`/?entry=${entry}`))],
		},
		async ({ place, team }) => ({ session: sessionOf(await place("Deploy fix", team, SessionWorkspace)) }),
	);
	const write = await page.host.get(TranscriptProbe, { session }, context);
	const texts = (selector: string) => [...document.querySelectorAll(selector)].map((each) => each.textContent);
	page.render(
		<div style={{ display: "flex", height: "100dvh" }}>
			<Transcript conversation={ROOT_CONVERSATION} session={session} />
		</div>,
	);
	await write.say({ from: { kind: "person", person: page.person, name: page.name }, text: "look" }, context);
	const call = await write.slot(
		{ tool: "lookup", what: "ls", status: "running", output: "", thinking: "Let me look." },
		context,
	);
	await waitFor(() => assert.deepEqual(texts("[data-turns-step]"), ["Let me look.", "lookup"]));
	await write.settle({ toolCall: call, result: "a" }, context);
	await write.stream({ text: "Looked.", deltas: 1 }, context);
	await page.screen.findByText("Looked.");
	await page.loaded();
	assert.deepEqual(texts("[data-turns-speaker]"), ["Pi"], "one head for the turn");
	assert.deepEqual(texts("[data-turns-step]"), ["Let me look.", "lookup"], "the steps stay");
	assert.equal(document.querySelectorAll("[data-transcript-activity]").length, 1, "the built-in line above them");
	const link = document.querySelector<HTMLAnchorElement>("[data-transcript-user] [data-turns-link]");
	assert.equal(link?.getAttribute("href"), `/?entry=${link?.dataset.turnsLink}`);
});
