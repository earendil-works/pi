// Mentions on a drag or a copy (`mention-drag.ts`), on a page stand-in's window (its origin): what a source puts on the
// drag reads back at the drop as it was put, with the workspace it started in, its text for any other target, copying;
// while the drag is over a target it says that it carries mentions, and which types; a drag from another origin, or one
// whose data doesn't fit, reads as none. A copy's words and mentions read back at the paste as put; from another
// origin, not fitting, or with more mentions than a message takes, as none.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { dragData } from "../../../test/drag-data.ts";
import { type MentionPart, mentionPart, PartyMention, thingMentionType, WorkspaceMention } from "../contract.ts";
import {
	carriesMentions,
	copyMentionParts,
	dragMentions,
	droppedMentions,
	pastedMentionParts,
} from "../mention-drag.ts";

/** The page's own type: the wire's name, as another page writes it. */
const MENTIONS = "application/x-pi-mentions+json";

/** The page's own type of a copy's parts, as another page writes it. */
const PARTS = "application/x-pi-mention-parts+json";

const plan = ids.thing("n1", DocumentKind);
const team = ids.workspace("team");

/** A document's mention, as a row of documents drags it. */
const DOCUMENT = mentionPart(thingMentionType(DocumentKind), { workspace: team, thing: plan }, "Ideas");

/** A workspace's mention. */
const TEAM = mentionPart(WorkspaceMention, { workspace: team }, "Team");

describe("mentions on a drag", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns({}, context);
	});

	afterEach(() => page.close(context));

	it("reads back at the drop as put, with the workspace it started in, its text for other targets, copying", () => {
		const data = dragData();
		dragMentions(data as DataTransfer, { from: team, mentions: [DOCUMENT, TEAM] }, "Ideas, Team");
		assert.deepEqual(droppedMentions(data as DataTransfer), { from: team, mentions: [DOCUMENT, TEAM] });
		assert.equal(data.getData("text/plain"), "Ideas, Team");
		assert.equal(data.effectAllowed, "copy");
		assert.ok(page.errors.length === 0);
	});

	it("says while dragged that it carries mentions, and which types", () => {
		const data = dragData();
		assert.equal(carriesMentions(data as DataTransfer), false, "nothing put yet");
		dragMentions(data as DataTransfer, { from: team, mentions: [DOCUMENT, TEAM] }, "Ideas, Team");
		assert.equal(carriesMentions(data as DataTransfer), true);
		assert.equal(carriesMentions(data as DataTransfer, [thingMentionType(DocumentKind).name]), true, "a document");
		assert.equal(carriesMentions(data as DataTransfer, [PartyMention.name, WorkspaceMention.name]), true);
		assert.equal(carriesMentions(data as DataTransfer, [PartyMention.name]), false, "no person");
		assert.equal(carriesMentions(data as DataTransfer, []), false);
	});

	it("reads as none from another origin, or when its data doesn't fit", () => {
		const put = (value: string) => {
			const data = dragData();
			data.setData(MENTIONS, value);
			return droppedMentions(data as DataTransfer);
		};
		const mentions: readonly MentionPart[] = [TEAM];
		assert.deepEqual(
			put(JSON.stringify({ origin: location.origin, from: team, mentions })),
			{ from: team, mentions },
			"the wire as written",
		);
		assert.equal(
			put(JSON.stringify({ origin: "https://other.example", from: team, mentions })),
			undefined,
			"another origin",
		);
		assert.equal(put(JSON.stringify({ origin: location.origin, from: team, mentions: [] })), undefined, "no mention");
		assert.equal(put(JSON.stringify({ origin: location.origin, from: team, mentions: [{ type: "" }] })), undefined);
		assert.equal(put("{"), undefined, "not JSON");
		assert.equal(droppedMentions(dragData() as DataTransfer), undefined, "nothing put");
	});

	it("reads a copy's words and mentions back at the paste as put", () => {
		const data = dragData();
		copyMentionParts(data as DataTransfer, ["See ", DOCUMENT, " and ", TEAM]);
		assert.deepEqual(pastedMentionParts(data as DataTransfer), ["See ", DOCUMENT, " and ", TEAM]);
	});

	it("reads a copy as none from another origin, not fitting, or with more mentions than a message takes", () => {
		const put = (value: string) => {
			const data = dragData();
			data.setData(PARTS, value);
			return pastedMentionParts(data as DataTransfer);
		};
		const wire = (parts: unknown, origin = location.origin) => JSON.stringify({ origin, parts });
		assert.equal(put(wire(["See ", TEAM], "https://other.example")), undefined, "another origin");
		assert.equal(put("{"), undefined, "not JSON");
		assert.equal(put(wire([{ kind: "mention", type: WorkspaceMention.name }])), undefined, "no label");
		assert.equal(put(wire(Array.from({ length: 101 }, () => TEAM))), undefined, "101 mentions");
		assert.equal(put(wire(Array.from({ length: 100 }, () => TEAM)))?.length, 100, "100 mentions");
		assert.equal(pastedMentionParts(dragData() as DataTransfer), undefined, "nothing put");
	});
});
