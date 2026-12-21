// The base's hooks that keep a caller's latest callback (`useHostedRoute`'s `onPiece`, `useDialog`'s `onClose`) take
// it from a committed render only, on page stand-ins: a render React abandons (a transition whose tree suspends) never
// hands its callback to the committed UI's later `route.go` or dialog close (round 1 api-opus, page audit round 2);
// and a host that stays mounted from one target to the next hands a child's layout effect the callback of the commit
// it mounts in (a view correcting its piece as it mounts, a child closing the dialog). `useSamePiece` compares with
// the committed piece, so an abandoned render's piece asks no second correction of the host.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PathRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate, type RouteShape, type Sheet, useHostedRoute, type ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { useDialog, usePageStep } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { startTransition, use, useEffect, useLayoutEffect, useState } from "react";

const NEVER = new Promise<never>(() => {});

/** The kind of the test's places (any registered or not: the address names only their ids). */
const PI_KIND = ids.kind("pi.things.pi");

/** What a test's abandoned render tells: that it reached the part that suspends. */
type Abandoned = { reached: boolean };

/** Suspends for good while `on`, saying it got there: a transition rendering it is abandoned. */
function Suspends({ on, abandoned }: { readonly on: boolean; readonly abandoned: Abandoned }) {
	if (on) {
		abandoned.reached = true;
		use(NEVER);
	}
	return null;
}

/** A host whose callback a transition replaces with one of a render that never commits. */
function useHost(first: () => void) {
	const [state, setState] = useState({ callback: first, suspend: false });
	return { state, abandon: (callback: () => void) => startTransition(() => setState({ callback, suspend: true })) };
}

describe("a callback of a render React abandoned", () => {
	it("never reaches the committed route's go", async () => {
		const page = await pageStandIns({}, context);
		const calls: string[] = [];
		const abandoned: Abandoned = { reached: false };
		const got: { go?: () => void; abandon?: (callback: () => void) => void } = {};
		function View({ onPiece, suspend }: { readonly onPiece: () => void; readonly suspend: boolean }) {
			const route = useHostedRoute(undefined, [], onPiece);
			useEffect(() => {
				got.go = () => route.go(undefined);
			});
			return <Suspends on={suspend} abandoned={abandoned} />;
		}
		function Host() {
			const { state, abandon } = useHost(() => {
				calls.push("committed host");
			});
			got.abandon = abandon;
			return <View onPiece={state.callback} suspend={state.suspend} />;
		}
		try {
			page.render(<Host />);
			await waitFor(() => assert.ok(got.go !== undefined));
			got.abandon!(() => {
				calls.push("abandoned host");
			});
			await waitFor(() => assert.ok(abandoned.reached));
			got.go!();
			assert.deepEqual(calls, ["committed host"], "the committed host's callback");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("never reaches the committed dialog's close", async () => {
		const page = await pageStandIns({}, context);
		const calls: string[] = [];
		const abandoned: Abandoned = { reached: false };
		const got: { sheet?: Sheet; abandon?: (callback: () => void) => void } = {};
		function Dialog({ onClose, suspend }: { readonly onClose: () => void; readonly suspend: boolean }) {
			const { sheet } = useDialog(onClose);
			useEffect(() => {
				got.sheet = sheet;
			});
			return <Suspends on={suspend} abandoned={abandoned} />;
		}
		function Host() {
			const { state, abandon } = useHost(() => {
				calls.push("committed owner");
			});
			got.abandon = abandon;
			return <Dialog onClose={state.callback} suspend={state.suspend} />;
		}
		try {
			page.render(<Host />);
			await waitFor(() => assert.equal(page.history.index, 1, "the dialog's sheet open"));
			got.abandon!(() => {
				calls.push("abandoned owner");
			});
			await waitFor(() => assert.ok(abandoned.reached));
			got.sheet!.close();
			// The sheet ends once the close's traversal landed: its owner told then.
			await waitFor(() => assert.equal(calls.length, 1));
			assert.deepEqual(calls, ["committed owner"], "the committed owner's onClose");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	// Astra, base59 M1 review: an abandoned render's piece became the one the next render compared with, so the same
	// malformed piece drawn again was a new array and asked the host a second correction.
	it("asks a malformed piece's correction once, an abandoned render's piece between", async () => {
		const page = await pageStandIns({}, context);
		const shape: RouteShape<null> = {
			parse: (piece) => (piece.length === 0 ? { value: null, inner: [] } : undefined),
			format: () => [],
		};
		const abandoned: Abandoned = { reached: false };
		let corrections = 0;
		const got: { abandon?: () => void; repaint?: () => void } = {};
		const repainted = Promise.withResolvers<void>();
		function Host() {
			const [pending, setPending] = useState(false);
			const [paints, setPaints] = useState(0);
			got.abandon = () => startTransition(() => setPending(true));
			got.repaint = () => setPaints((n) => n + 1);
			useHostedRoute(shape, pending ? [] : ["bad"], () => {
				corrections++;
			});
			useEffect(() => {
				if (paints > 0) repainted.resolve();
			});
			return <Suspends on={pending} abandoned={abandoned} />;
		}
		try {
			page.render(<Host />);
			await waitFor(() => assert.equal(corrections, 1));
			got.abandon!();
			await waitFor(() => assert.ok(abandoned.reached));
			got.repaint!();
			await repainted.promise;
			assert.equal(corrections, 1, "one correction, an abandoned piece between");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

// Astra, base59 M1 review: the callbacks were written in a layout effect, which runs after the children's, so a host
// kept mounted from A to B handed B's mounting child A's callback.
describe("a host kept mounted from one target to the next", () => {
	it("hands a view correcting its piece as it mounts this commit's host callback", async () => {
		const page = await pageStandIns({}, context);
		const calls: string[] = [];
		function Host({ at }: { readonly at: string }) {
			const route = useHostedRoute(undefined, [], (piece) => {
				calls.push(`${at}:${piece.join("/")}`);
			});
			return <View key={at} route={route} name={at} />;
		}
		function View({ route, name }: { readonly route: ViewRoute<undefined>; readonly name: string }) {
			useLayoutEffect(() => {
				route.replace(undefined, [name]);
			}, [route, name]);
			return null;
		}
		try {
			// Each view asks twice: at its mount and at StrictMode's replayed mount.
			page.render(<Host at="A" />);
			await waitFor(() => assert.deepEqual(calls, ["A:A", "A:A"]));
			page.render(<Host at="B" />);
			await waitFor(() => assert.equal(calls.length, 4));
			assert.deepEqual(calls, ["A:A", "A:A", "B:B", "B:B"], "B mounts with B's host callback");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("writes the new target's address when its keyed view corrects its piece as it mounts", async () => {
		const page = await pageStandIns({}, context);
		const pi = ids.workspace("pi");
		function Host({ at }: { readonly at: WorkspaceId }) {
			const path: readonly PathRow[] = [
				{ workspace: pi, kind: PI_KIND, name: "Pi", present: true, opensWith: null },
				{ workspace: at, kind: PI_KIND, name: at, present: true, opensWith: null },
			];
			const onPiece = usePageStep(
				{
					kind: "target",
					target: { kind: "workspace", workspace: at },
					path,
					face: { kind: "view", view: ids.view("p.view") },
					end: undefined,
					area: "main",
					content: { kind: "none" },
				},
				true,
			);
			const route = useHostedRoute(undefined, [], onPiece);
			return <View key={at} route={route} name={at} />;
		}
		function View({ route, name }: { readonly route: ViewRoute<undefined>; readonly name: string }) {
			useLayoutEffect(() => {
				route.replace(undefined, [name]);
			}, [route, name]);
			return null;
		}
		try {
			navigate("/w/pi/A?view=p.view");
			page.render(<Host at={ids.workspace("A")} />);
			await waitFor(() => assert.equal(page.history.url, "/w/pi/A/-/A?view=p.view"));
			navigate("/w/pi/B?view=p.view");
			page.render(<Host at={ids.workspace("B")} />);
			await waitFor(() => assert.equal(page.history.url, "/w/pi/B/-/B?view=p.view"));
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("hands a child closing the dialog from its layout effect this commit's onClose", async () => {
		const page = await pageStandIns({}, context);
		const ended: string[] = [];
		function Host({ at }: { readonly at: string }) {
			const { sheet, open } = useDialog(() => {
				ended.push(at);
			});
			return open ? <Child close={sheet.close} at={at} /> : null;
		}
		function Child({ close, at }: { readonly close: () => void; readonly at: string }) {
			useLayoutEffect(() => {
				if (at === "B") close();
			}, [at, close]);
			return <p>{at}</p>;
		}
		try {
			page.render(<Host at="A" />);
			await page.screen.findByText("A");
			page.render(<Host at="B" />);
			await waitFor(() => assert.equal(ended.length, 1));
			assert.deepEqual(ended, ["B"], "B closes with B's onClose");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
