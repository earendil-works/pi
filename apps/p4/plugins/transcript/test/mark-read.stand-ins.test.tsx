// The read-mark hook (`mark-read.ts`, `useMarkRead`) on page stand-ins: a report writes the reader's mark once their
// marks are held; where the marks' hold fails, its words are the hook's `error` (never a silent wait). A write the
// server refuses (other than for being lower) is the same `error`: the coding frame's browser case
// (`plugins/coding/test/session-frame.test.ts`), the lower write taken as done: `mark-read.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, MyMarks } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { useMarkRead } from "../mark-read.ts";

const session = ids.session("s");

/** Reports an answer at 42 as shown, and says the hook's error. */
function Reader() {
	const { onShown, error } = useMarkRead(session);
	useEffect(() => onShown(ids.epochMs(42)), [onShown]);
	return <p data-mark-error="">{error ?? "none"}</p>;
}

/** A page over Pi alone. */
function opened(allowWarnings?: string): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
			...(allowWarnings === undefined ? {} : { allowWarnings }),
		},
		context,
	);
}

describe("useMarkRead", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("writes the reported answer once the marks are held", async () => {
		page = await opened();
		page.render(<Reader />);
		await waitFor(() => assert.equal(page!.log.calls.filter((call) => call.contract === MyMarks.name).length, 1));
		assert.equal(document.querySelector("[data-mark-error]")?.textContent, "none");
		assert.deepEqual(page.errors.length, 0);
	});

	// Astra, milestone 3: a failed hold of the marks left no error, the mark waiting for good.
	it("says why where the marks can't be held", async () => {
		page = await opened("a hold the test breaks is reported");
		const hold = page.host.hold.bind(page.host);
		Object.assign(page.host, {
			hold: (...args: Parameters<typeof hold>) => {
				if (args[0].name === MyMarks.name) throw new Error("test hold down");
				return hold(...args);
			},
		});
		page.render(<Reader />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-mark-error]")?.textContent ?? "", /test hold down/),
		);
		assert.equal(page.log.calls.filter((call) => call.contract === MyMarks.name).length, 0);
	});
});
