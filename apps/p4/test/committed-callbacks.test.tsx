// The base's hooks that keep a caller's latest callback (`useHostedRoute`'s `onPiece`, `useDialog`'s `onClose`) take
// it from a committed render only, on page stand-ins: a render React abandons (a transition whose tree suspends) never
// hands its callback to the committed UI's later `route.go` or dialog close (round 1 api-opus, page audit round 2).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type Sheet, useDialog, useHostedRoute } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { startTransition, use, useEffect, useState } from "react";

const NEVER = new Promise<never>(() => {});

/** Suspends for good while `on`: a transition rendering it is abandoned. */
function Suspends({ on }: { readonly on: boolean }) {
	if (on) use(NEVER);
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
		const got: { go?: () => void; abandon?: (callback: () => void) => void } = {};
		function View({ onPiece, suspend }: { readonly onPiece: () => void; readonly suspend: boolean }) {
			const route = useHostedRoute(undefined, [], onPiece);
			useEffect(() => {
				got.go = () => route.go(undefined);
			});
			return <Suspends on={suspend} />;
		}
		function Host() {
			const { state, abandon } = useHost(() => calls.push("committed host"));
			got.abandon = abandon;
			return <View onPiece={state.callback} suspend={state.suspend} />;
		}
		try {
			page.render(<Host />);
			await waitFor(() => assert.ok(got.go !== undefined));
			got.abandon!(() => calls.push("abandoned host"));
			await new Promise((resolve) => setTimeout(resolve, 50));
			got.go!();
			assert.deepEqual(calls, ["committed host"]);
		} finally {
			await page.close(context);
		}
	});

	it("never reaches the committed dialog's close", async () => {
		const page = await pageStandIns({}, context);
		const calls: string[] = [];
		const got: { sheet?: Sheet; abandon?: (callback: () => void) => void } = {};
		function Dialog({ onClose, suspend }: { readonly onClose: () => void; readonly suspend: boolean }) {
			const { sheet } = useDialog(onClose);
			useEffect(() => {
				got.sheet = sheet;
			});
			return <Suspends on={suspend} />;
		}
		function Host() {
			const { state, abandon } = useHost(() => calls.push("committed owner"));
			got.abandon = abandon;
			return <Dialog onClose={state.callback} suspend={state.suspend} />;
		}
		try {
			page.render(<Host />);
			await waitFor(() => assert.equal(page.history.index, 1, "the dialog's sheet open"));
			got.abandon!(() => calls.push("abandoned owner"));
			await new Promise((resolve) => setTimeout(resolve, 50));
			got.sheet!.close();
			await waitFor(() => assert.equal(page.history.index, 0, "the dialog's sheet closed"));
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.deepEqual(calls, ["committed owner"]);
		} finally {
			await page.close(context);
		}
	});
});
