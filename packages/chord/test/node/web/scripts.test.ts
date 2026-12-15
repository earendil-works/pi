// Tests of a page's plugin scripts (`PageScripts`, `web/scripts.ts`) in Node (no browser: the bootstrap's part needs
// no document): the page's start takes over registration from the bootstrap, then takes the combined file's scripts out
// of it once, so the bootstrap left on `globalThis` keeps no plugin's function (hot swap).

import { afterEach, describe, expect, it } from "vitest";
import { type FacetFunction, REGISTER } from "../../../src/surfaces/index.ts";
import { type PageBootstrap, PageScripts } from "../../../src/web/scripts.ts";
import { expectCollected } from "../../support.ts";

/** The globals a page's bootstrap writes. */
const scope = globalThis as Record<string, unknown>;

/** A bootstrap as the server's inline script leaves it, `queued` filled by the combined file's scripts. */
function bootstrapOf(queued: PageBootstrap["queued"]): PageBootstrap {
	const bootstrap: PageBootstrap = { base: "B1", styles: {}, links: {}, watching: () => {}, queued };
	scope.chordPage = bootstrap;
	scope[REGISTER] = (plugin: string, digest: string, run: FacetFunction) =>
		bootstrap.queued.push([plugin, digest, run]);
	return bootstrap;
}

/** Registers a script of `plugin` through the page's `chordFacet` now; a weak reference to its function. */
function register(plugin: string): WeakRef<FacetFunction> {
	const run: FacetFunction = () => {};
	(scope[REGISTER] as (plugin: string, digest: string, run: FacetFunction) => void)(plugin, "d1", run);
	return new WeakRef(run);
}

afterEach(() => {
	Reflect.deleteProperty(scope, "chordPage");
	Reflect.deleteProperty(scope, REGISTER);
});

describe("the bootstrap's scripts", () => {
	it("are taken out once, after registration moved to the page; the bootstrap keeps no function", async () => {
		const bootstrap = bootstrapOf([]);
		const queued = register("@test/a");
		new PageScripts();
		const taken = PageScripts.takeQueued(bootstrap);
		expect(taken.map(({ plugin, digest }) => `${plugin} ${digest}`)).toEqual(["@test/a d1"]);
		expect(bootstrap.queued).toEqual([]);
		// A script registering now is the page's (a fetch's), never queued in the bootstrap.
		register("@test/b");
		expect(bootstrap.queued).toEqual([]);
		expect(PageScripts.takeQueued(bootstrap)).toEqual([]);
		taken.length = 0;
		await expectCollected(queued);
		expect(scope.chordPage).toBe(bootstrap);
	});
});
