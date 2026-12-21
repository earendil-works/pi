// An answer's mentions drawn (`answer-chips.tsx`) on page stand-ins (`transcript-stand-ins.tsx`: the probe's page, its
// conversation written through Durable; Leo among the session's people, the mention kind probe's cards,
// `test/plugins/mention-kind`): `@` and a person's name of the session is that person's chip, words naming nobody stay
// words; a code span holding a mention the conversation's input carries is that mention's chip; while an answer
// streams, its block still being written shows its mentions as written, a settled block's as chips. In a browser
// (`answer-chips.test.ts`): two chips standing on one line of a tight list's item.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PartyMention, thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { CardKind } from "../../../test/plugins/mention-kind/contract.ts";
import mentionKind from "../../../test/plugins/mention-kind/web.tsx";
import { party, READER, sent, TEAM, type TranscriptWorld, transcriptWorld } from "./transcript-stand-ins.tsx";

const DEPLOY = ids.workspace("deploy-fix");
const LEO = ids.person("leo");
const CARD = ids.thing("card", CardKind);

/** A person's chip in a finished answer. */
const PERSON = `[data-transcript-answer="final"] [data-mention-type="${PartyMention.name}"]`;

/** The card's chip in a finished answer. */
const CARD_CHIP = `[data-transcript-answer="final"] [data-mention-type="${thingMentionType(CardKind).name}"]`;

/** An answer still being written. */
const NOTE = '[data-transcript-answer="note"]';

let w: TranscriptWorld | undefined;

afterEach(async () => {
	const opened = w;
	w = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.page.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The probe's page on "Deploy fix", Leo among its people, the mention kind probe beside it; drawn. */
async function opened(): Promise<TranscriptWorld> {
	w = await transcriptWorld(
		{
			sessions: [{ session: DEPLOY, name: "Deploy fix", people: [party(LEO, "Leo")] }],
			query: `?session=${DEPLOY}`,
			facets: [{ name: "mention-kind", facet: mentionKind }],
		},
		context,
	);
	w.show();
	return w;
}

/** The writes into "Deploy fix". */
const conversation = () => w!.conversations.get(DEPLOY)!;

/** The text of every element `selector` matches, in order. */
const texts = (selector: string) =>
	[...document.querySelectorAll(selector)].map((element) => element.textContent ?? "");

describe("an answer's mentions on stand-ins", () => {
	it("shows a person of the session named with @ as their chip; words naming nobody stay words", async () => {
		await opened();
		await conversation().probe.stream({ text: "Ask @Leo about it, not @Nobody.", deltas: 1 }, context);
		await waitFor(() => assert.equal(texts(PERSON).length, 1, "Leo's chip"));
		assert.deepEqual(texts(PERSON), ["@Leo"], "Leo's chip alone");
		assert.match(
			document.querySelector('[data-transcript-answer="final"]')?.textContent ?? "",
			/not @Nobody\./,
			"an unknown name stays words",
		);
	});

	it("shows a code span holding a mention the conversation's input carries as its chip", async () => {
		await opened();
		const card = {
			kind: "mention",
			type: thingMentionType(CardKind).name,
			subject: { workspace: TEAM, thing: CARD },
			label: "Card",
		} as const;
		await conversation().writes.input({ author: READER, ...sent(["see ", card]) }, context);
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-transcript-user] [data-mention-type="${card.type}"]`) !== null,
				"the input's chip",
			),
		);
		await conversation().probe.stream({ text: "`@Card` is done.", deltas: 1 }, context);
		await waitFor(() => assert.equal(texts(CARD_CHIP).length, 1, "the code span's chip"));
		assert.deepEqual(texts(CARD_CHIP), ["@Card"], "the card's chip");
	});

	it("shows the block still being written as written, a settled one's as chips", async () => {
		await opened();
		// The open block goes on past the mention: Elanor's Markdown holds back a mention still being typed at the very
		// end of a text being written (`@Leo`, `@Leo.`), so it shows, as written, once a word follows.
		await conversation().probe.stream({ text: "Ask @Leo.\n\nThen @Leo now", deltas: 1, commit: false }, context);
		const settled = `${NOTE} [data-mention-type="${PartyMention.name}"]`;
		await waitFor(() => assert.ok(texts(settled).length > 0, "the settled block's chip"));
		assert.deepEqual(texts(settled), ["@Leo"], "only the settled block's");
		assert.match(document.querySelector(NOTE)?.textContent ?? "", /Then @Leo now$/, "the open block as written");
	});
});
