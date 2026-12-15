// A page's send in the transcript (`send-row.tsx`) on page stand-ins: the page named by its mention (its words outside a
// transcript, where no chip opens anything), the version its frame showed, and the value laid out as JSON (as it came
// where it is no JSON). Run with `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
// plugins/html-pages/test/send-row.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { HtmlPagesKind, PageSend } from "../contract.ts";
import { PageSendBody } from "../send-row.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The body of a send of `json` from version 2 of page "Quick poll". */
function Send({ json }: { readonly json: string }) {
	const entry = {
		id: 1,
		kind: PageSend.kind,
		data: { page: ids.thing("pg1", HtmlPagesKind), name: "Quick poll", version: 2, json },
	};
	const props = { entry, session: ids.session("s1"), conversation: ids.conversation("1") } as unknown as Parameters<
		typeof PageSendBody
	>[0];
	return <PageSendBody {...props} />;
}

describe("a page's send", () => {
	it("names its page and version, and lays its value out as JSON", async () => {
		page = await pageStandIns({ builtIns: ["things", "transcript", "mentions", "preferences"] }, context);
		page.render(<Send json='{"pick":"inbox"}' />);
		await waitFor(() => assert.ok(document.querySelector("[data-html-pages-send]")));
		const send = document.querySelector("[data-html-pages-send]")!;
		assert.equal(send.querySelector("[data-mention-words]")?.textContent, "@Quick poll", "outside a transcript");
		assert.match(send.textContent ?? "", /Version 2/);
		assert.equal(send.querySelector("pre")?.textContent, '{\n  "pick": "inbox"\n}');
		assert.deepEqual(page.errors, []);
	});

	it("shows a value that is no JSON as it came", async () => {
		page = await pageStandIns({ builtIns: ["things", "transcript", "mentions", "preferences"] }, context);
		page.render(<Send json="{oops" />);
		await waitFor(() => assert.equal(document.querySelector("[data-html-pages-send] pre")?.textContent, "{oops"));
	});
});
