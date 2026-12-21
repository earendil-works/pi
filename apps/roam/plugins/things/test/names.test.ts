// How the page names kinds and things (`names.ts`), in a browser on the hooks probe (`hooks-world.ts`): `useNames`
// names a kind by its page entry's title ("A thing" for a kind no plugin gives one) and a thing by its name, else by
// its kind's title. Beside it, the page's holds as components naming a session through its own `Workspace` hold see
// them (the probe's `agent`): the name stays while the session loads again after it was live (the link dropped);
// every component naming one session shares one wire hold, and only the last one leaving arms its release, 30 s later
// (the page's long timers held by the test's scheduler, then fired: the release goes out on the wire). A workspace
// below Pi stands in for the session: the hold is `Workspace`'s, whatever the workspace's kind. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP, Place } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { BY } from "../../../test/things/kind-server.ts";

let w: HooksWorld;

/** A session (a workspace below Pi) named `name`, with Anna put in. */
async function session(name: string) {
	return w.store(async (s, ctx) => {
		const made = await s.makeWorkspace({ kind: Place.name, workspace: w.pi, name, input: {}, by: BY }, ctx);
		await s.setRole(
			{ workspace: made, party: { kind: "person", person: w.anna }, role: "editor", source: BY, by: BY },
			ctx,
		);
		return made;
	});
}

/** Waits until every `[data-agent]` reads `text` (and there is one at least). */
function named(text: string): Promise<void> {
	return w.page.browser.wait(
		`(() => { const all = [...document.querySelectorAll("[data-agent]")]; return all.length > 0 && all.every((e) => e.textContent === ${JSON.stringify(text)}); })()`,
	);
}

describe("useNames, and a session's hold shared by its namers, in a browser", { skip: BROWSER_SKIP }, () => {
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	it("useNames names a kind by its title (else A thing) and a thing by its name, else by its kind's title", async () => {
		await w.probe("names");
		// The names settle once the page has its registries and its language (the first render may come before).
		const names = JSON.stringify(["Bell", "A thing", "Bell", "Bell", "Plans", "A thing"]);
		await w.page.browser.wait(`document.querySelector("[data-names]")?.dataset.names === ${JSON.stringify(names)}`);
	});

	it("a session named through its own hold keeps the name while it loads again after it was live (the link dropped)", async () => {
		const s = await session("Deploy fix");
		await w.probe("agent", { s });
		await named("Deploy fix");
		// Every change of the names: had one said "an agent", even for one render, `unnamed` says so.
		await w.value(`void (window.unnamed = false, new MutationObserver(() => {
			if ([...document.querySelectorAll("[data-agent]")].some((e) => e.textContent !== "Deploy fix")) window.unnamed = true;
		}).observe(document.querySelector("[data-agents]"), { childList: true, subtree: true, characterData: true }))`);
		await w.dropLinks();
		// The page lost its link and linked again.
		await w.page.browser.wait(`hooksProbe.connections.length >= 3 && hooksProbe.connections.at(-1) === "connected"`);
		assert.equal(await w.value("window.unnamed"), false, "the name stayed while the session loaded again");
		// Live again: a rename shows.
		await w.store((st, ctx) => st.renameWorkspace({ workspace: s, name: "Deploy hotfix" }, ctx));
		await named("Deploy hotfix");
	});

	it("components naming one session through its hold share one wire hold, released 30 s after the last leaves", async () => {
		await w.scheduleLongTimers();
		const s = await session("Deploy fix");
		await w.probe("agent", { s, n: "3" });
		await w.page.browser.wait(`document.querySelectorAll("[data-agent]").length === 3`);
		await named("Deploy fix");
		const holds = (await w.holds()).filter(
			(hold) => hold.contract === "pi.things.workspace" && hold.params.includes(s),
		);
		assert.equal(holds.length, 1, "one wire hold for the three");
		const id = holds[0]!.id;
		const before = (await w.longTimers()).length;
		await w.page.browser.click("[data-fewer]");
		await w.page.browser.click("[data-fewer]");
		await w.shows(`[data-agents="1"]`);
		// The last one still follows the session (a rename shows): nothing armed to release it, nothing released.
		await w.store((st, ctx) => st.renameWorkspace({ workspace: s, name: "Deploy hotfix" }, ctx));
		await named("Deploy hotfix");
		assert.deepEqual((await w.longTimers()).slice(before), [], "a partial unmount arms no release");
		assert.equal((await w.releases()).includes(id), false);
		await w.page.browser.click("[data-fewer]");
		await w.shows(`[data-agents="0"]`);
		await w.page.browser.wait(`window.longTimers.length > ${before}`);
		const armed = (await w.longTimers()).slice(before);
		// The page's linger, as the design states it (target §18): 30 s, armed when the last user left.
		assert.deepEqual(
			armed.map(({ ms, state }) => ({ ms, state })),
			[{ ms: 30_000, state: "armed" }],
			"the last unmount arms one 30 s release",
		);
		assert.equal((await w.releases()).includes(id), false, "kept until the linger ends");
		await w.fire(armed[0]!.id);
		await w.released(id);
	});
});
