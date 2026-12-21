// The runs a session's steps views show (`steps-shown.ts`) on page stand-ins: each view keeps its own entry, so closing
// one leaves the other's run marked (one marker per session made closing A clear B's), and a view's unmount takes its
// entry away also when a plugin reload swaps its component for the new code's (no entry of an old view stays behind).
// A line reads only its own area's views (`SessionSide.area`): two areas of one session showing different runs each
// mark only their own line, and a line outside an area is never marked; a view sets its entry without following the
// slot, so one area's change renders not the other area's view.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { memo, type ReactNode, useMemo } from "react";
import { type SessionSide, SessionSideProvider } from "../contract.web.ts";
import { useRunShown, useShowRun } from "../steps-shown.ts";

const session = ids.session("session");
const conversation = ids.conversation("1");

/** A steps view showing `run`. */
function View({ run }: { readonly run: string }) {
	useShowRun(session, conversation, run);
	return null;
}

/** A steps view showing `run` that renders only for its own props or what it subscribes to. */
const Shown = memo(function Shown({ run }: { readonly run: string }) {
	useShowRun(session, conversation, run);
	return null;
});

/** The same view as a plugin reload's new code has it: another component, so React unmounts the old one. */
function ReloadedView({ run }: { readonly run: string }) {
	useShowRun(session, conversation, run);
	return null;
}

/** Whether runs `r1` and `r2` show as marked, as the run's lines read it (`at`: its mark, `data-marks` by default). */
function Marks({ at = "marks" }: { readonly at?: string }) {
	const one = useRunShown(session, conversation, "r1");
	const two = useRunShown(session, conversation, "r2");
	return <output data-at={at}>{`${one} ${two}`}</output>;
}

/** The marks shown at `at`. */
const marks = (at = "marks") => document.querySelector(`[data-at="${at}"]`)?.textContent;

/** Session area `area` around `children` (one side per area, as a frame keeps it). */
function Area({ area, children }: { readonly area: string; readonly children: ReactNode }) {
	const side = useMemo((): SessionSide => ({ area, open: () => {} }), [area]);
	return <SessionSideProvider value={side}>{children}</SessionSideProvider>;
}

describe("the runs the steps views show", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns({}, context);
	});
	afterEach(() => page.close(context));

	it("closing one view of a session leaves the other's run marked", async () => {
		page.render(
			<Area area="a">
				<View key="a" run="r1" />
				<View key="b" run="r2" />
				<Marks />
			</Area>,
		);
		await waitFor(() => assert.equal(marks(), "true true"));
		page.render(
			<Area area="a">
				<View key="b" run="r2" />
				<Marks />
			</Area>,
		);
		await waitFor(() => assert.equal(marks(), "false true"));
		page.render(
			<Area area="a">
				<Marks />
			</Area>,
		);
		await waitFor(() => assert.equal(marks(), "false false"));
		assert.deepEqual(page.errors, []);
	});

	it("a view unmounted by a plugin reload takes its entry away: none of the old view stays", async () => {
		page.render(
			<Area area="a">
				<View run="r1" />
				<Marks />
			</Area>,
		);
		await waitFor(() => assert.equal(marks(), "true false"));
		// The reloaded view, at another run: the old view's entry is gone, its run no longer marked.
		page.render(
			<Area area="a">
				<ReloadedView run="r2" />
				<Marks />
			</Area>,
		);
		await waitFor(() => assert.equal(marks(), "false true"));
		page.render(
			<Area area="a">
				<Marks />
			</Area>,
		);
		await waitFor(() => assert.equal(marks(), "false false"));
		assert.deepEqual(page.errors, []);
	});

	it("two areas showing different runs each mark only their own line; a line outside an area none", async () => {
		page.render(
			<>
				<Area area="a">
					<View run="r1" />
					<Marks at="a" />
				</Area>
				<Area area="b">
					<View run="r2" />
					<Marks at="b" />
				</Area>
				<Marks at="none" />
			</>,
		);
		await waitFor(() => assert.equal(marks("a"), "true false"));
		await waitFor(() => assert.equal(marks("b"), "false true"));
		assert.equal(marks("none"), "false false");
		assert.deepEqual(page.errors, []);
	});

	// Astra, milestone 3: the writer subscribed to the slot, so one area's run change drew the other area's steps view.
	it("one area's view showing another run renders not the other area's view", async () => {
		const areas = (run: string) => (
			<>
				<Area area="a">
					<Shown key="a" run={run} />
					<Marks at="a" />
				</Area>
				<Area area="b">
					<Shown key="b" run="r2" />
				</Area>
			</>
		);
		page.render(areas("r1"));
		await waitFor(() => assert.equal(marks("a"), "true false"));
		page.rendered("Shown");
		page.render(areas("r3"));
		await waitFor(() => assert.equal(marks("a"), "false false"));
		assert.deepEqual(page.rendered("Shown"), ["a"], "only the view whose run changed");
		assert.deepEqual(page.errors, []);
	});
});
