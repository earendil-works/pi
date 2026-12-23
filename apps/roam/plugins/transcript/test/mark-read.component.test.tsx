// The read-mark hook (`mark-read.ts`, `useMarkRead`) in a page: a report writes the reader's mark once their
// marks are held; where the marks' hold fails, its words are the hook's `error` (never a silent wait). A write the
// server refuses (other than for being lower) is the same `error`: the coding frame's browser case
// (`plugins/coding/test/session-frame.test.ts`), the lower write taken as done: `mark-read.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MyMarks, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { useMarkRead } from "../mark-read.ts";

/** Reports an answer at 42 as shown, and says the hook's error. */
function Reader({ session }: { readonly session: SessionId }) {
	const { onShown, error } = useMarkRead(session);
	useEffect(() => onShown(ids.epochMs(42)), [onShown]);
	return <p data-mark-error="">{error ?? "none"}</p>;
}

/** The reader and the session whose row takes the mark. */
async function opened() {
	const page = await componentPage({ builtIns: [], as: "owner" });
	const session = sessionOf(
		await page.things.makeWorkspace({
			workspace: page.pi,
			kind: SessionWorkspace.name,
			name: "Deploy fix",
			input: {},
			by: { kind: "person", person: page.person },
		}),
	);
	const calls = () => page.calls.log.filter((call) => call.contract === MyMarks.name);
	return { page, session, calls };
}

describe("useMarkRead", () => {
	it("writes the reported answer once the marks are held", async () => {
		const { page, session, calls } = await opened();
		page.render(<Reader session={session} />);
		await waitFor(() => assert.equal(calls().length, 1));
		await page.loaded();
		assert.deepEqual(
			calls().map(({ args }) => args),
			[[{ workspace: session, row: session, mark: ReadAt.name, value: 42 }]],
		);
		assert.equal(document.querySelector("[data-mark-error]")?.textContent, "none");
	});

	// Astra, milestone 3: a failed hold of the marks left no error, the mark waiting for good.
	it("says why where the marks can't be held", async () => {
		const { page, session, calls } = await opened();
		page.calls.refuseHolds(MyMarks, "Your marks can't be held.");
		page.render(<Reader session={session} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-mark-error]")?.textContent ?? "", /Your marks can't be held\./),
		);
		assert.equal(calls().length, 0);
	});
});
