// A mention's chip in a sent message (`mention-chip.tsx`, `rows/user-row.tsx`) in Chromium
// (`transcript-page.tsx`: the probe's page, its conversation written through Durable; Leo among the session's
// people, the mention kind probe's cards, `test/plugins/mention-kind`): a generic chip that opens what it names is
// named by the said words and what it is; what a person's chip is (its type's word) is no part of the message's text;
// a mention typed after `> ` and sent is drawn as its chip in the quote (the session's own send);
// a dragged chip's address is at the Pi's public base once the page knows it, the page's own before (the drag
// never held back). In the full app (`mention-chip.test.ts`): a chip's whole label, sent and in the composer, its name, its
// copy, its drag and the chips' one tooltip.

// roam-test: plugins test/plugins/transcript-probe test/plugins/transcript-answer test/plugins/mention-kind test/plugins/relay-address

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PublicBase } from "@earendil-works/pi-roam/v1";
import { PartyMention, thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { waitFor, within } from "@testing-library/dom";
import { written } from "../../../test/coding-page.tsx";
import { drag, dragData } from "../../../test/drag-data.ts";
import { CardKind } from "../../../test/plugins/mention-kind/contract.ts";
import mentionKind from "../../../test/plugins/mention-kind/web.tsx";
import { RELAY_BASE, RelayAddress } from "../../../test/plugins/relay-address/contract.ts";
import { sent, transcriptPage } from "./transcript-page.tsx";

/** The session with Leo among its people, the probe's card in Team. */
async function opened() {
	return transcriptPage(
		{ name: "Deploy fix", facets: [{ name: "mention-kind", facet: mentionKind }] },
		async ({ role, team, someone, thing }, session) => {
			const person = await someone("Leo");
			await role(session, "editor", { person });
			const card = {
				kind: "mention",
				type: thingMentionType(CardKind).name,
				subject: { workspace: team, thing: await thing(CardKind, "Card") },
				label: "Card",
			} as const;
			return { person, card };
		},
	);
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("a mention's chip", () => {
	it("that opens what it names: the generic chip named by the said words and what it is; a person's, what it is out of the message's text", async () => {
		const { page, session, reader, show, person, card } = await opened();
		show();
		const leo = {
			kind: "mention",
			type: PartyMention.name,
			subject: { kind: "person", person },
			label: "Leo",
		} as const;
		const writes = await written(page, session);
		await writes.input({ author: reader, ...sent([leo, " and ", card]) }, context);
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

	// WebKit gives every box here a layer that is positioned, clips or has an icon that clips: an answer full of paths had
	// over forty. A person's message keeps the type's own chip: published plugins look into it (`published-plugins.test.tsx`).
	it("in an answer is one box, its icon and its words, nothing the browser gives a layer", async () => {
		const { page, session, reader, show, card, probe } = await opened();
		const writes = await written(page, session);
		await writes.input({ author: reader, ...sent([card]) }, context);
		await (await probe()).stream({ text: "`@Card` is done.", deltas: 1 }, context);
		show();
		const chip = await present('[data-transcript-answer="final"] [data-mention-open]');
		assert.equal(chip.querySelectorAll("*").length, 3, "an icon, its path, the words");
		assert.equal(chip.textContent, "Card");
		for (const box of [chip, ...chip.children]) {
			const { position, overflow, clipPath, opacity } = getComputedStyle(box);
			assert.deepEqual(
				{ position, overflow, clipPath, opacity },
				{ position: "static", overflow: "visible", clipPath: "none", opacity: "1" },
				box.tagName,
			);
		}
		assert.equal(getComputedStyle(chip, "::after").content, "none");
		// A bound in percent, and Safari leaves the icon out of what a table's column needs for the chip.
		assert.equal(getComputedStyle(chip.querySelector("svg")!).maxInlineSize, "none");
	});

	it("in an answer's table ends in an ellipsis where its column is narrower than its words", async () => {
		const { page, session, reader, show, card, probe } = await opened();
		const writes = await written(page, session);
		await writes.input({ author: reader, ...sent([card]) }, context);
		const words = "A cell that takes all the room there is beside it. ".repeat(6);
		const rows = [`| ${"One | ".repeat(9)}`, `| ${"--- | ".repeat(9)}`, `| \`@Card\` | ${`${words} | `.repeat(8)}`];
		await (await probe()).stream({ text: rows.join("\n"), deltas: 1 }, context);
		show();
		const chip = await present("[data-transcript-answer] td [data-mention-open]");
		const label = chip.lastElementChild as HTMLElement;
		assert.ok(label.scrollWidth > label.clientWidth, `cut: ${label.scrollWidth} in ${label.clientWidth} px`);
		const { overflowX, textOverflow } = getComputedStyle(label);
		assert.deepEqual([overflowX, textOverflow], ["clip", "ellipsis"]);
		assert.ok(label.getBoundingClientRect().right <= chip.getBoundingClientRect().right);
	});

	// Astra, ERNDL-1496 review round 1 (must 11): `> ` and a chip stored a mention but drew plain quoted words.
	it("typed after `> ` and sent shows as its chip in the quote", async () => {
		const { page, show } = await opened();
		show();
		const message = await present("[data-composer] [data-message]");
		await page.loaded();
		await page.user.click(message);
		await page.user.keyboard("> @Le");
		assert.equal(message.textContent, "> @Le");
		const leo = await present('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
		await page.user.click(leo);
		await present('[data-message] [data-chip-kind="mention"]');
		const button = await present("[data-composer-send]");
		await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false, "Send takes a press"));
		await page.user.click(button);
		const submits = () => page.calls.log.filter((call) => call.method === "submit");
		await waitFor(() => assert.equal(submits().length, 1, "one message sent"));
		await present(`[data-transcript-quoted] [data-mention-type="${PartyMention.name}"]`);
	});

	describe("dragged", () => {
		/** The text a drag of the sent card's chip carries, and the chip's own link. */
		async function dragged(): Promise<{ readonly text: string; readonly href: string }> {
			const chip = await present("[data-transcript-user] [data-mention-open]");
			const data = dragData();
			drag(chip, "dragstart", data);
			return { text: data.getData("text/plain"), href: (chip as HTMLAnchorElement).href };
		}

		it("carries its address at the Pi's public base once known, the page's own before", async () => {
			const { page, session, reader, show, card } = await opened();
			const relay = await page.host.get(RelayAddress, {}, context);
			await relay.turn({ on: true }, context);
			const writes = await written(page, session);
			await writes.input({ author: reader, ...sent([card]) }, context);
			page.frames.gate(PublicBase.name);
			show();
			// Before the origin is known: the page's own address, the drag not held back.
			const before = await dragged();
			assert.ok(
				page.frames.held().some((frame) => frame.kind === "hold" && frame.contract === PublicBase.name),
				"the public base's hold still held back",
			);
			assert.equal(before.text, before.href, "the page's own address");
			assert.ok(before.text.startsWith(`${location.origin}/`), before.text);
			page.frames.release();
			const path = new URL(before.href).pathname + new URL(before.href).search;
			await waitFor(async () => assert.equal((await dragged()).text, `${RELAY_BASE}${path}`, "at the public base"));
		});
	});
});
