// An answer's mentions drawn (`answer-chips.tsx`) in Chromium (`transcript-page.tsx`: the probe's page, its
// conversation written through Durable; Leo among the session's people, the mention kind probe's cards,
// `test/plugins/mention-kind`): `@` and a person's name of the session is that person's chip, words naming nobody stay
// words; a code span holding a mention the conversation's input carries is that mention's chip; while an answer
// streams, its block still being written shows its mentions as written, a settled block's as chips. In a browser
// (`answer-chips.test.ts`): two chips standing on one line of a tight list's item.

// roam-test: plugins test/plugins/transcript-probe test/plugins/transcript-answer test/plugins/mention-kind

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PartyMention, thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { waitFor } from "@testing-library/dom";
import { written } from "../../../test/coding-page.tsx";
import { CardKind } from "../../../test/plugins/mention-kind/contract.ts";
import mentionKind from "../../../test/plugins/mention-kind/web.tsx";
import { sent, transcriptPage } from "./transcript-page.tsx";

/** A person's chip in a finished answer. */
const PERSON = `[data-transcript-answer="final"] [data-mention-type="${PartyMention.name}"]`;

/** The card's chip in a finished answer. */
const CARD_CHIP = `[data-transcript-answer="final"] [data-mention-type="${thingMentionType(CardKind).name}"]`;

/** An answer still being written. */
const NOTE = '[data-transcript-answer="note"]';

/** Leo among the session's people, the mention kind probe beside it; drawn. */
async function opened() {
	const world = await transcriptPage(
		{ name: "Deploy fix", facets: [{ name: "mention-kind", facet: mentionKind }] },
		async ({ someone, role, team, thing }, session) => {
			await role(session, "editor", { person: await someone("Leo") });
			return { subject: { workspace: team, thing: await thing(CardKind, "Card") } };
		},
	);
	world.show();
	return { ...world, writer: await world.probe() };
}

/** The text of every element `selector` matches, in order. */
const texts = (selector: string) =>
	[...document.querySelectorAll(selector)].map((element) => element.textContent ?? "");

describe("an answer's mentions", () => {
	it("shows a person of the session named with @ as their chip; words naming nobody stay words", async () => {
		const { writer } = await opened();
		await writer.stream({ text: "Ask @Leo about it, not @Nobody.", deltas: 1 }, context);
		await waitFor(() => assert.equal(texts(PERSON).length, 1, "Leo's chip"));
		assert.deepEqual(texts(PERSON), ["@Leo"], "Leo's chip alone");
		assert.match(
			document.querySelector('[data-transcript-answer="final"]')?.textContent ?? "",
			/not @Nobody\./,
			"an unknown name stays words",
		);
	});

	it("shows a code span holding a mention the conversation's input carries as its chip", async () => {
		const { writer, subject, reader, page, session } = await opened();
		const card = {
			kind: "mention",
			type: thingMentionType(CardKind).name,
			subject,
			label: "Card",
		} as const;
		const writes = await written(page, session);
		await writes.input({ author: reader, ...sent(["see ", card]) }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-transcript-user] [data-mention-type="${card.type}"]`) !== null,
				"the input's chip",
			),
		);
		await writer.stream({ text: "`@Card` is done.", deltas: 1 }, context);
		await waitFor(() => assert.equal(texts(CARD_CHIP).length, 1, "the code span's chip"));
		assert.deepEqual(texts(CARD_CHIP), ["Card"], "the card's chip");
	});

	it("shows the block still being written as written, a settled one's as chips", async () => {
		const { writer } = await opened();
		// The open block goes on past the mention: Elanor's Markdown holds back a mention still being typed at the very
		// end of a text being written (`@Leo`, `@Leo.`), so it shows, as written, once a word follows.
		await writer.stream({ text: "Ask @Leo.\n\nThen @Leo now", deltas: 1, commit: false }, context);
		const settled = `${NOTE} [data-mention-type="${PartyMention.name}"]`;
		await waitFor(() => assert.ok(texts(settled).length > 0, "the settled block's chip"));
		assert.deepEqual(texts(settled), ["@Leo"], "only the settled block's");
		const blocks = [...document.querySelectorAll(NOTE)];
		assert.deepEqual(
			blocks.map((block) => block.textContent),
			["Ask @Leo.", "Then @Leo now"],
			"the open block as written",
		);
	});
});
