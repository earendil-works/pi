// A replaced plugin generation collected once the page mounted anew at the apply's end (`src/api/v1/web/remount.ts`),
// though a component that outlives plugins keeps it: the two shapes the hot-swap probe found in big plugins, a memoized
// child given another plugin's entry as a prop (its compare keeps the first one) and a first render's closure over the
// entry (a `useState` initializer's result). Without the remount both keep generation 0 for the page's life; with it,
// after two applies (each a real `host.reload` inside Chord's `applying`, as the client applies new scripts), neither
// replaced generation is kept, and the drawn entry is the current one. The bound for a slow successor (page.md, "A
// plugin apply"): the plugin's object restarted by a reload opens slowly (`self.open`), so its old contribution is still
// drawn when the reload ends and the page mounts anew; a second reload ends while it still opens. Once both successors
// are live an older generation may still be kept (the remount came before them), and the next reload collects it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineRegistry, local } from "@earendil-works/chord";
import { HostProvider, useRegistry } from "@earendil-works/chord/react";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type ComponentType, memo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { RemountAtApplies } from "../src/api/v1/web/remount.ts";
import { applying } from "./applying.ts";
import { collected } from "./world-page.tsx";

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

/** The plugin's object whose factory contributes the entry: restarted on new code at each reload. */
const Owner = local("test.remount-owner", { version: 1, params: {}, members: {} });

/**
 * Generation `n` of the plugin contributing the entry from its object, live only once `live` settles (none: at once);
 * its component weakly held by the case.
 */
function owned(n: number, live?: Promise<void>) {
	const Entry = () => <i>{n}</i>;
	const facet = defineFacet((host) =>
		host.serve(Owner, (_params, self) => {
			if (live !== undefined)
				self.open(
					() => live,
					() => {},
				);
			self.contribute(Parts, Entry);
			return {};
		}),
	);
	return { plugin: { name: "subject", facet }, code: new WeakRef(Entry) };
}

/** Draws the entry, reading the registry itself. */
function Reader() {
	const Entry = useRegistry(Parts);
	return Entry === undefined ? null : <Entry />;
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
		const page = await componentPage({ builtIns: [] });
		const errors: unknown[] = [];
		const host = createHost<PiRoamPrincipal>({ onError: (error) => void errors.push(error) });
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
				await Promise.all(codes.map((code) => collected(page, [code]))),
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

	it("keeps a slow successor's older generation at most until the next reload", async () => {
		const page = await componentPage({ builtIns: [] });
		const errors: unknown[] = [];
		const host = createHost<PiRoamPrincipal>({ onError: (error) => void errors.push(error) });
		const container = document.createElement("div");
		document.body.append(container);
		const root = createRoot(container);
		const first = Promise.withResolvers<void>();
		const second = Promise.withResolvers<void>();
		try {
			const zero = await (async () => {
				const loaded = owned(0);
				assert.deepEqual((await host.load([provider, loaded.plugin], context)).failed, []);
				return loaded.code;
			})();
			flushSync(() =>
				root.render(
					<HostProvider host={host}>
						<RemountAtApplies>
							<Reader />
						</RemountAtApplies>
					</HostProvider>,
				),
			);
			await waitFor(() => assert.equal(container.textContent, "0"));
			/** Reloads to generation `n` inside the client's `applying`; answers its code, weakly held. */
			const reload = async (n: number, live?: Promise<void>) => {
				const next = owned(n, live);
				const report = await applying(host, () => host.reload([provider, next.plugin], context));
				assert.deepEqual(report.failed, []);
				return next.code;
			};
			// Generation 1's object opens slowly: its reload ends (the page mounted anew) with 0 still drawn.
			const one = await reload(1, first.promise);
			assert.equal(container.textContent, "0", "the old contribution drawn at the remount");
			// A second reload, also slow, ends while 1 still opens; then both go live.
			const reloading = reload(2, second.promise);
			await new Promise((resolve) => setTimeout(resolve));
			first.resolve();
			const two = await reloading;
			second.resolve();
			await waitFor(() => assert.equal(container.textContent, "2"));
			// Here generation 0 may still be kept: the remounts came before the successors (a bound, never growth).
			const three = await reload(3);
			await waitFor(() => assert.equal(container.textContent, "3"));
			assert.deepEqual(
				await Promise.all([zero, one, two].map((code) => collected(page, [code]))),
				[true, true, true],
				"every older generation collected after the next reload",
			);
			assert.equal(three.deref() !== undefined, true, "the current one live");
		} finally {
			first.resolve();
			second.resolve();
			root.unmount();
			container.remove();
			await host.close(context);
		}
		assert.deepEqual(errors, []);
	});
});
