// The runs plugin's parts in a real transcript of a session, whose conversation a test plugin's worker writes as the
// agent would (the page loads this plugin's own `web.tsx` by itself): who speaks above the run, the run's steps under
// its line, which stay hidden once hidden, a link under a
// person's message.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { Transcript, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { TranscriptProbe } from "../../../../test/plugins/transcript-probe/contract.ts";
import { gone, worldPage } from "../../../../test/world-page.tsx";

/** The texts of what `selector` finds, in order. */
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((each) => each.textContent);

/** A session's chat with the plugin, its worker's writer, and `show`, which draws it. */
async function chat() {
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
	const show = () =>
		page.render(
			<div style={{ display: "flex", height: "100dvh" }}>
				<Transcript conversation={ROOT_CONVERSATION} session={session} />
			</div>,
		);
	return { page, write, show };
}

it("draws who speaks above a run, its steps as they run, and a link under a person's message alone", async () => {
	const { page, write, show } = await chat();
	show();
	const ci = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" } as const;
	await write.say({ from: ci, text: "The build failed." }, context);
	await write.say({ from: { kind: "person", person: page.person, name: page.name }, text: "look" }, context);
	const call = await write.slot(
		{ tool: "lookup", what: "ls", status: "running", output: "", thinking: "Let me look." },
		context,
	);
	await waitFor(() => assert.deepEqual(texts("[data-runs-step]"), ["Let me look.", "lookup"]));
	await write.settle({ toolCall: call, result: "a" }, context);
	await write.stream({ text: "Looked.", deltas: 1 }, context);
	await page.screen.findByText("Looked.");
	await page.loaded();
	assert.deepEqual(texts("[data-runs-speaker]"), ["Pi"], "one head for the run");
	assert.deepEqual(texts("[data-runs-step]"), ["Let me look.", "lookup"], "the steps stay");
	assert.equal(document.querySelectorAll("[data-transcript-activity]").length, 1, "the built-in line above them");
	const links = [...document.querySelectorAll<HTMLAnchorElement>("[data-runs-link]")];
	assert.deepEqual(
		links.map((each) => each.closest("[data-transcript-user]")?.getAttribute("data-transcript-user")),
		["own"],
		"none under the plugin's message",
	);
	const [link] = links;
	assert.equal(link?.getAttribute("href"), `/?entry=${link?.dataset.runsLink}`);
});

it("keeps a run's steps hidden once its thought is stored, and as the chat is drawn anew", async () => {
	const { page, write, show } = await chat();
	const written = { thinking: "Let me look.", startedAt: ids.epochMs(777) };
	await write.stream({ ...written, text: "", deltas: 1, commit: false }, context);
	show();
	const hide = await page.screen.findByRole("button", { name: "Hide steps" });
	await page.loaded();
	await page.user.click(hide);
	await page.screen.findByRole("button", { name: "Show steps" });
	const stored = { ...written, tool: "lookup", what: "ls", status: "running", output: "" };
	await write.slot(stored, context);
	await waitFor(() => assert.match(document.querySelector("[data-transcript-activity]")?.textContent ?? "", /lookup/));
	assert.deepEqual(texts("[data-runs-step]"), [], "hidden, now that the thought is stored");
	page.render(null);
	await gone("[data-transcript-scroller]");
	show();
	await page.screen.findByRole("button", { name: "Show steps" });
	assert.deepEqual(texts("[data-runs-step]"), [], "hidden as before");
});
