// A person's comments in the transcript (`send-row.tsx`) on page stand-ins: the document named by its mention (its
// words outside a transcript, where no chip opens anything), the version they are on, and each comment's quote and
// words. Run with `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
// plugins/markdown-documents/test/send-row.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { DocumentComments, DocumentKind } from "../contract.ts";
import { DocumentCommentsBody } from "../send-row.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The body of two comments on version 3 of document "Q3 plan". */
function Sent() {
	const entry = {
		id: 1,
		kind: DocumentComments.kind,
		data: {
			document: ids.thing("d1", DocumentKind),
			name: "Q3 plan",
			version: 3,
			comments: [
				{ start: 0, end: 4, quote: "Ship", text: "When?" },
				{ start: 9, end: 18, quote: "**first**", text: "Why first?" },
			],
		},
	};
	const props = { entry, session: ids.session("s1"), conversation: ids.conversation("1") } as unknown as Parameters<
		typeof DocumentCommentsBody
	>[0];
	return <DocumentCommentsBody {...props} />;
}

describe("a person's comments in the transcript", () => {
	it("name their document and version, and show each quote with its words", async () => {
		page = await pageStandIns({ builtIns: ["things", "transcript", "mentions", "preferences"] }, context);
		page.render(<Sent />);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-sent]") !== null));
		const sent = document.querySelector("[data-markdown-documents-sent]")!;
		assert.equal(sent.querySelector("[data-mention-words]")?.textContent, "@Q3 plan", "outside a transcript");
		assert.match(sent.textContent ?? "", /Version 3/);
		assert.deepEqual(
			[...sent.querySelectorAll("li")].map((li) => li.textContent),
			["ShipWhen?", "**first**Why first?"],
		);
		assert.deepEqual(page.errors, []);
	});
});
