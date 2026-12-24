// The page's held references across a real plugin apply (`src/api/v1/web/held-store.ts`, through `useHeld`): a plugin's
// UI still shown after the reload resolved (Chord's design §21 keeps a restarted object's old attempt contributing
// until its successor is live) may take a reference of the retired generation; that entry lingers as any other, so the
// generation goes once the linger ends (its release, run here by a drain), never growing. The same take before the
// apply or during it is given back at once when the new UI replaces the old: the generation is collected without
// waiting for the linger.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineRegistry, local } from "@earendil-works/chord";
import { HostProvider, useRegistry } from "@earendil-works/chord/react";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type PiRoamPrincipal,
	plugin,
	Server,
} from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ComponentType, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { heldStoreOf } from "../src/api/v1/web/held-store.ts";
import { applying } from "./applying.ts";
import { collected } from "./world-page.tsx";

const testNames = plugin("test");

/** The parts a plugin shows: the first contributed one is drawn. */
const Parts = defineRegistry<ComponentType, ComponentType | undefined>("test.parts", { version: 1 });

/** The registry's provider. */
const provider = {
	name: "parts",
	facet: defineFacet((host) => host.serve(Parts, { compose: (parts) => parts[0]?.value })),
};

/** The object whose factory contributes the plugin's part: restarted on new code at the apply. */
const Owner = local("test.owner", { version: 1, params: {}, members: {} });

/**
 * The plugin's first generation: its part, a button that shows a child holding the generation's own contract (its
 * address function the generation's code, weakly held by the case).
 */
function firstGeneration() {
	const hostAddress = () => Server();
	const Type = testNames.remote("shown", { version: 1, params: {}, hostAddress, state: {} });
	function Child() {
		return <b>{useHeld(Type, {}, []).kind}</b>;
	}
	function Old() {
		const [shown, show] = useState(false);
		return (
			<button type="button" onClick={() => show(true)}>
				old{shown ? <Child /> : null}
			</button>
		);
	}
	const facet = defineFacet((host) =>
		host.serve(Owner, (_params, self) => {
			self.contribute(Parts, Old);
			return {};
		}),
	);
	return { plugin: { name: "subject", facet }, code: new WeakRef(hostAddress) };
}

/** The plugin's next generation: its object goes live only once `live` settles; until then the old part stays. */
function nextGeneration(live: Promise<void>) {
	const facet = defineFacet((host) =>
		host.serve(Owner, (_params, self) => {
			self.open(
				() => live,
				() => {},
			);
			self.contribute(Parts, () => <p>new</p>);
			return {};
		}),
	);
	return { name: "subject", facet };
}

/** Draws the plugin's part, counting its commits in `commits`. */
function Reader({ commits }: { readonly commits: { count: number } }) {
	const Part = useRegistry(Parts);
	useLayoutEffect(() => {
		commits.count++;
	});
	return Part === undefined ? null : <Part />;
}

/**
 * A page drawing the first generation's part, applied to the next generation the way the client applies one (the
 * reloads moved around `host.reload`, Chord's `applying`), the old part's child shown `when`: before the apply, during it, or after the
 * reload resolved while the old part is still the one shown. Answers the page's store and the first generation's code.
 */
async function applied(when: "before" | "during" | "after") {
	const errors: unknown[] = [];
	const host = createHost<PiRoamPrincipal>({ onError: (error) => void errors.push(error) });
	const first = firstGeneration();
	const loaded = await host.load([provider, first.plugin], context);
	assert.deepEqual(loaded.failed, []);
	const container = document.createElement("div");
	document.body.append(container);
	const root = createRoot(container);
	const commits = { count: 0 };
	flushSync(() =>
		root.render(
			<HostProvider host={host}>
				<Reader commits={commits} />
			</HostProvider>,
		),
	);
	await waitFor(() => assert.equal(container.textContent, "old"));
	const show = () => {
		flushSync(() => container.querySelector("button")!.click());
	};
	if (when === "before") show();
	const live = Promise.withResolvers<void>();
	// As the client applies new plugin scripts: the host's reloads move around the reload.
	await applying(host, async () => {
		const report = await host.reload([provider, nextGeneration(live.promise)], context);
		assert.deepEqual(report.failed, []);
		if (when === "during") show();
	});
	assert.match(container.textContent ?? "", /^old/, "the old part still shown after the reload resolved");
	if (when === "after") show();
	live.resolve();
	await waitFor(() => assert.equal(container.textContent, "new"));
	// The reader settles (`useSettled`): two commits of its own after the new part's, so React keeps no render of the
	// old part.
	const replaced = commits.count;
	await waitFor(() => assert.ok(commits.count >= replaced + 2, `${commits.count - replaced} settling commits`));
	// React DOM keeps the last event's target fiber until the next event (`return_targetInst`; in development with its
	// element's stack, the old part's render frames): a person's next input on the page, here a click on the new part.
	container.querySelector("p")!.click();
	return {
		store: heldStoreOf(host),
		code: first.code,
		close: async () => {
			root.unmount();
			container.remove();
			await host.close(context);
			assert.deepEqual(errors, []);
		},
	};
}

describe("a retired generation's reference across an apply", () => {
	for (const when of ["before", "during"] as const)
		it(`taken ${when} the apply, given back when the new part replaces the old: collected at once`, async () => {
			const page = await componentPage({ builtIns: [] });
			const { store, code, close } = await applied(when);
			try {
				assert.equal(store.lingering, 0);
				assert.ok(await collected(page, [code]), "the first generation's code collected");
			} finally {
				await close();
			}
		});

	it("taken by the old part still shown after the reload resolved: lingers, collected once the linger ends", async () => {
		const page = await componentPage({ builtIns: [] });
		const { store, code, close } = await applied("after");
		try {
			// Taken after the apply ended, it is a reader's like any: the linger keeps it (at most 30 s), nothing grows.
			assert.equal(store.lingering, 1);
			assert.equal(await collected(page, [code]), false, "kept by the linger");
			// The linger's end releases it as a drain does.
			store.drain();
			assert.ok(await collected(page, [code]), "the first generation's code collected");
		} finally {
			await close();
		}
	});
});
