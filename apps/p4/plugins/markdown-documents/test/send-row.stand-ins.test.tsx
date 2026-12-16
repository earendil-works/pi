// A person's comments in the transcript (`send-row.tsx`) on page stand-ins: the document named by its mention (its
// words outside a transcript, where no chip opens anything), and each comment's quote (or that its text was deleted)
// and words; an entry stored before documents had a live text (a version, each comment's place) draws the same, its
// version not shown. Run with `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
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

/** The body of `data`'s comments, as the transcript draws an entry of the kind. */
function Sent({ data }: { readonly data: object }) {
	const entry = { id: 1, kind: DocumentComments.kind, data };
	const props = { entry, session: ids.session("s1"), conversation: ids.conversation("1") } as unknown as Parameters<
		typeof DocumentCommentsBody
	>[0];
	return <DocumentCommentsBody {...props} />;
}

/** The comments' rows as drawn, once there: the document's words and each row's text. */
async function drawn(data: object) {
	page = await pageStandIns({ builtIns: ["things", "transcript", "mentions", "preferences"] }, context);
	page.render(<Sent data={data} />);
	await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-sent]") !== null));
	const sent = document.querySelector("[data-markdown-documents-sent]")!;
	return {
		mention: sent.querySelector("[data-mention-words]")?.textContent,
		text: sent.textContent ?? "",
		rows: [...sent.querySelectorAll("li")].map((li) => li.textContent),
	};
}

const document1 = ids.thing("d1", DocumentKind);

describe("a person's comments in the transcript", () => {
	it("name their document, and show each quote with its words, or that its text was deleted", async () => {
		const shown = await drawn({
			document: document1,
			name: "Q3 plan",
			comments: [
				{ quote: "Ship", text: "When?" },
				{ quote: "", deleted: true, text: "Why first?" },
			],
		});
		assert.equal(shown.mention, "@Q3 plan", "outside a transcript");
		assert.deepEqual(shown.rows, ["ShipWhen?", "Its text was deleted.Why first?"]);
		assert.deepEqual(page!.errors, []);
	});

	it("draw an entry stored before documents had a live text, its version not shown", async () => {
		const shown = await drawn({
			document: document1,
			name: "Q3 plan",
			version: 3,
			comments: [
				{ start: 0, end: 4, quote: "Ship", text: "When?" },
				{ start: 9, end: 18, quote: "**first**", text: "Why first?" },
			],
		});
		assert.equal(shown.mention, "@Q3 plan");
		assert.doesNotMatch(shown.text, /Version/);
		assert.deepEqual(shown.rows, ["ShipWhen?", "**first**Why first?"]);
		assert.deepEqual(page!.errors, []);
	});
});
