// A replaced plugin generation collected once the page mounted anew at the apply's end (`src/api/v1/web/remount.ts`),
// though a component that outlives plugins keeps it: the two shapes the hot-swap probe found in big plugins, a memoized
// child given another plugin's entry as a prop (its compare keeps the first one) and a first render's closure over the
// entry (a `useState` initializer's result). Without the remount both keep generation 0 for the page's life; with it,
// after two applies (each a real `host.reload` inside Chord's `applying`, as the client applies new scripts), neither
// replaced generation is kept, and the drawn entry is the current one.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineRegistry } from "@earendil-works/chord";
import { HostProvider, useRegistry } from "@earendil-works/chord/react";
import { applying } from "@earendil-works/chord/surfaces";
import { BACKGROUND_CONTEXT as context, createHost, defineFacet, type P4Principal } from "@earendil-works/p4/v1";
import { waitFor } from "@testing-library/dom";
import { type ComponentType, memo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { RemountAtApplies } from "../src/api/v1/web/remount.ts";
import { collected } from "./until.ts";

/** Another plugin's entries: the first contributed one is drawn. */
const Parts = defineRegistry<ComponentType, ComponentType | undefined>("test.remount-parts", { version: 1 });

/** The registry's provider. */
const provider = {
	name: "parts",
	facet: defineFacet((host) => host.serve(Parts, { compose: (parts) => parts[0]?.value })),
};

/** Generation `n` of the plugin contributing the entry: its component, weakly held by the case. */
function generation(n: number) {
	const Entry = () => <i>{n}</i>;
	const facet = defineFacet((_host, self) => self.contribute(Parts, Entry));
	return { plugin: { name: "subject", facet }, code: new WeakRef(Entry) };
}

/** Draws `entry`, never again for a new one: its compare keeps the first props. */
const Kept = memo(
	function Kept({ entry: Entry }: { readonly entry: ComponentType }) {
		return <Entry />;
	},
	() => true,
);

/** A component of the page (no plugin's): the entry through the memoized child, and a first render's closure over it. */
function Shell() {
	const entry = useRegistry(Parts);
	const [first] = useState(() => () => entry);
	return (
		<p data-first={first() === undefined ? "none" : "kept"}>{entry === undefined ? null : <Kept entry={entry} />}</p>
	);
}

describe("a replaced generation a page component kept", () => {
	it("is collected once the page mounted anew at the apply's end", async () => {
		const errors: unknown[] = [];
		const host = createHost<P4Principal>({ onError: (error) => void errors.push(error) });
		// Only its weak reference kept here: the plugin's facet keeps the entry.
		const zero = await (async () => {
			const first = generation(0);
			const loaded = await host.load([provider, first.plugin], context);
			assert.deepEqual(loaded.failed, []);
			return first.code;
		})();
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		flushSync(() =>
			root.render(
				<HostProvider host={host}>
					<RemountAtApplies>
						<Shell />
					</RemountAtApplies>
				</HostProvider>,
			),
		);
		try {
			await waitFor(() => assert.equal(container.textContent, "0"));
			const codes = [zero];
			for (const n of [1, 2]) {
				const next = generation(n);
				codes.push(next.code);
				await applying(host, async () => {
					const report = await host.reload([provider, next.plugin], context);
					assert.deepEqual(report.failed, []);
				});
				await waitFor(() => assert.equal(container.textContent, String(n), "the memoized child mounted anew"));
			}
			assert.deepEqual(
				await Promise.all(codes.map((code) => collected([code]))),
				[true, true, false],
				"generations 0 and 1 collected, 2 drawn",
			);
		} finally {
			root.unmount();
			container.remove();
			await host.close(context);
		}
		assert.deepEqual(errors, []);
	});
});
