// The runs a session's steps views show (`steps-shown.ts`) on page stand-ins: each view keeps its own entry, so closing
// one leaves the other's run marked (one marker per session made closing A clear B's), and a view's unmount takes its
// entry away also when a plugin reload swaps its component for the new code's (no entry of an old view stays behind).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useRunShown, useShowRun } from "../steps-shown.ts";

const session = ids.session("session");
const conversation = ids.conversation("1");

/** A steps view showing `run`. */
function View({ run }: { readonly run: string }) {
	useShowRun(session, conversation, run);
	return null;
}

/** The same view as a plugin reload's new code has it: another component, so React unmounts the old one. */
function ReloadedView({ run }: { readonly run: string }) {
	useShowRun(session, conversation, run);
	return null;
}

/** Whether runs `r1` and `r2` show as marked, as the run's lines read it. */
function Marks() {
	const one = useRunShown(session, conversation, "r1");
	const two = useRunShown(session, conversation, "r2");
	return <output data-marks="">{`${one} ${two}`}</output>;
}

/** The marks shown. */
const marks = () => document.querySelector("[data-marks]")?.textContent;

describe("the runs the steps views show", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns({}, context);
	});
	afterEach(() => page.close(context));

	it("closing one view of a session leaves the other's run marked", async () => {
		page.render(
			<>
				<View key="a" run="r1" />
				<View key="b" run="r2" />
				<Marks />
			</>,
		);
		await waitFor(() => assert.equal(marks(), "true true"));
		page.render(
			<>
				<View key="b" run="r2" />
				<Marks />
			</>,
		);
		await waitFor(() => assert.equal(marks(), "false true"));
		page.render(<Marks />);
		await waitFor(() => assert.equal(marks(), "false false"));
		assert.deepEqual(page.errors, []);
	});

	it("a view unmounted by a plugin reload takes its entry away: none of the old view stays", async () => {
		page.render(
			<>
				<View run="r1" />
				<Marks />
			</>,
		);
		await waitFor(() => assert.equal(marks(), "true false"));
		// The reloaded view, at another run: the old view's entry is gone, its run no longer marked.
		page.render(
			<>
				<ReloadedView run="r2" />
				<Marks />
			</>,
		);
		await waitFor(() => assert.equal(marks(), "false true"));
		page.render(<Marks />);
		await waitFor(() => assert.equal(marks(), "false false"));
		assert.deepEqual(page.errors, []);
	});
});
