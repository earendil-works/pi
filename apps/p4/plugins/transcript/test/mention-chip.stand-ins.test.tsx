// A mention's chip in a sent message (`mention-chip.tsx`, `rows/user-row.tsx`) on page stand-ins
// (`transcript-stand-ins.tsx`: the probe's page, its conversation written through Durable; Leo among the session's
// people, the mention kind probe's cards, `test/plugins/mention-kind`): a chip that opens what it names is a
// button named by the said words and what it is; a mention typed after `> ` and sent is drawn as its chip in the quote
// (the send's parts written as the harness places them). In a browser (`mention-chip.test.ts`): a chip's whole label,
// sent and in the composer, its copy, its drag and the chips' one tooltip.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { PartyMention, thingMentionType } from "@earendil-works/p4/v1/mentions";
import type { SendPart } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { insertText, type StandInAnswers } from "@earendil-works/p4/v1/testing/page";
import { waitFor, within } from "@testing-library/dom";
import { CardKind } from "../../../test/plugins/mention-kind/contract.ts";
import mentionKind from "../../../test/plugins/mention-kind/web.tsx";
import { party, READER, sent, TEAM, type TranscriptWorld, transcriptWorld } from "./transcript-stand-ins.tsx";

const DEPLOY = ids.workspace("deploy-fix");
const LEO = ids.person("leo");
const CARD = ids.thing("card", CardKind);

/** The page's calls answered: every mention readable (`Mentions.check`), a message taken (`submit`). */
const ANSWERS: StandInAnswers = ({ method, args }) =>
	method === "check" ? (args as { mentions: unknown[] }).mentions.map(() => "readable") : null;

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
			answers: ANSWERS,
		},
		context,
	);
	w.show();
	return w;
}

/** The writes into "Deploy fix". */
const conversation = () => w!.conversations.get(DEPLOY)!;

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("a mention's chip on stand-ins", () => {
	it("that opens what it names is a button named by the said words and what it is", async () => {
		await opened();
		const leo = {
			kind: "mention",
			type: PartyMention.name,
			subject: { kind: "person", person: LEO },
			label: "Leo",
		} as const;
		const card = {
			kind: "mention",
			type: thingMentionType(CardKind).name,
			subject: { workspace: TEAM, thing: CARD },
			label: "Card",
		} as const;
		await conversation().writes.input({ author: READER, ...sent([leo, " and ", card]) }, context);
		const opens = "[data-transcript-user] [data-mention-open]";
		await waitFor(() => assert.equal(document.querySelectorAll(opens).length, 2, "both chips open what they name"));
		// As a screen reader names them: a person's chip (the party type's own) by its words, what it is said after them;
		// the generic chip's name set whole.
		const named = (name: string) =>
			within(document.querySelector<HTMLElement>("[data-transcript-user]")!).queryAllByRole("link", { name }).length;
		assert.deepEqual(
			[named("@Leo, person"), named("@Card, Cards")],
			[1, 1],
			"named by the said words and what it is",
		);
	});

	// Astra, ERNDL-1496 review round 1 (must 11): `> ` and a chip stored a mention but drew plain quoted words.
	it("typed after `> ` and sent shows as its chip in the quote", async () => {
		await opened();
		const message = await present("[data-composer] [data-message]");
		await w!.page.user.click(message);
		insertText(message, "> @Le");
		const leo = await present('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
		await w!.page.user.click(leo);
		await present('[data-message] [data-chip-kind="mention"]');
		const button = await present("[data-composer-send]");
		await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false, "Send takes a press"));
		await w!.page.user.click(button);
		const submits = () => w!.page.log.calls.filter((call) => call.method === "submit");
		await waitFor(() => assert.equal(submits().length, 1, "one message sent"));
		const { parts } = submits()[0]!.args as { readonly parts: readonly SendPart[] };
		await conversation().writes.input({ author: READER, ...sent(parts) }, context);
		await present(`[data-transcript-quoted] [data-mention-type="${PartyMention.name}"]`);
	});
});
