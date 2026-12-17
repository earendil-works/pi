// A mention's chip in a sent message (`mention-chip.tsx`, `rows/user-row.tsx`) on page stand-ins
// (`transcript-stand-ins.tsx`: the probe's page, its conversation written through Durable; Leo among the session's
// people, the mention kind probe's cards, `test/plugins/mention-kind`): a generic chip that opens what it names is
// named by the said words and what it is; what a person's chip is (its type's word) is no part of the message's text;
// a mention typed after `> ` and sent is drawn as its chip in the quote (the send's parts written as the harness places
// them); a dragged chip's address is at the Pi's public origin once the page knows it, the page's own before (the drag
// never held back). In a browser (`mention-chip.test.ts`): a chip's whole label, sent and in the composer, its name, its
// copy, its drag and the chips' one tooltip.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PublicOrigin } from "@earendil-works/p4/v1";
import { PartyMention, thingMentionType } from "@earendil-works/p4/v1/mentions";
import type { SendPart } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { insertText, type StandInAnswers } from "@earendil-works/p4/v1/testing/page";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { dragData } from "../../../test/drag-data.ts";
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

/**
 * The probe's page on "Deploy fix", Leo among its people, the mention kind probe beside it, the Pi's public origin
 * `publicOrigin` (by default none), the frames from the first naming `gate` on held back; drawn.
 */
async function opened(
	options: { readonly publicOrigin?: string; readonly gate?: string } = {},
): Promise<TranscriptWorld> {
	w = await transcriptWorld(
		{
			sessions: [{ session: DEPLOY, name: "Deploy fix", people: [party(LEO, "Leo")] }],
			query: `?session=${DEPLOY}`,
			facets: [{ name: "mention-kind", facet: mentionKind }],
			answers: ANSWERS,
			...(options.publicOrigin === undefined ? {} : { publicOrigin: options.publicOrigin }),
		},
		context,
	);
	if (options.gate !== undefined) w.page.frames.gate(options.gate);
	w.show();
	return w;
}

/** The card's mention, sent as a message's only part. */
const CARD_MENTION = {
	kind: "mention",
	type: thingMentionType(CardKind).name,
	subject: { workspace: TEAM, thing: CARD },
	label: "Card",
} as const;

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
	it("that opens what it names: the generic chip named by the said words and what it is; a person's, what it is out of the message's text", async () => {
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
		// The generic chip's name set whole. A person's chip (the party type's own) is named by its words, then what it
		// is, generated text only a page with its stylesheet draws (Chromium's name: `mention-chip.test.ts`): no part of
		// the message's text.
		const message = document.querySelector<HTMLElement>("[data-transcript-user]")!;
		assert.equal(
			within(message).queryAllByRole("link", { name: "@Card, Cards" }).length,
			1,
			"the generic chip's name",
		);
		assert.doesNotMatch(
			message.textContent ?? "",
			/person/,
			"what a person's chip is, no part of the message's text",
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

	describe("dragged", () => {
		/** The text a drag of the sent card's chip carries, and the chip's own link. */
		async function dragged(): Promise<{ readonly text: string; readonly href: string }> {
			const chip = await present("[data-transcript-user] [data-mention-open]");
			const data = dragData();
			fireEvent.dragStart(chip, { dataTransfer: data });
			return { text: data.getData("text/plain"), href: (chip as HTMLAnchorElement).href };
		}

		it("carries its address at the Pi's public origin once known, the page's own before", async () => {
			const origin = "https://pi.relay.test";
			await opened({ publicOrigin: origin, gate: PublicOrigin.name });
			await conversation().writes.input({ author: READER, ...sent([CARD_MENTION]) }, context);
			// Before the origin is known: the page's own address, the drag not held back.
			const before = await dragged();
			assert.ok(
				w!.page.frames.held().some((frame) => frame.kind === "hold" && frame.contract === PublicOrigin.name),
				"the public origin's hold still held back",
			);
			assert.equal(before.text, before.href, "the page's own address");
			assert.ok(before.text.startsWith(`${location.origin}/`), before.text);
			w!.page.frames.release();
			const path = new URL(before.href).pathname + new URL(before.href).search;
			await waitFor(async () => assert.equal((await dragged()).text, `${origin}${path}`, "at the public origin"));
		});
	});
});
