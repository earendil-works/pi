// How the page names kinds, things and agents (`names.ts`), in a browser on the hooks probe (`hooks-world.ts`):
// `useNames` names a kind by its page entry's title ("A thing" for a kind no plugin gives one) and a thing by its
// name, else by its kind's title; `useAgentName` names a session's agent by the session's name for a reader present
// there (followed live), "an agent" while it first loads, where the reader is not present, once presence is taken away
// (live) and once the session ended; it keeps the name while the session loads again after it was live (the link
// dropped); every component naming one session shares one wire hold, and only the last one leaving arms its release,
// 30 s later (the page's long timers held by the test's scheduler, then fired: the release goes out on the wire). The
// hidden-names rule itself is `Workspace`'s admission (`workspace-object.test.ts`); here it is seen through the page's
// own holds. A workspace below Pi stands in for the session: p4 has no sessions kind yet, and the rule is
// `Workspace`'s, whatever the workspace's kind. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP, Place } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { BY } from "../../../test/things/kind-server.ts";

let w: HooksWorld;

/** A session (a workspace below Pi) named `name`, with Anna put in when `present`. */
async function session(name: string, present: boolean) {
	return w.store(async (s, ctx) => {
		const made = await s.makeWorkspace({ kind: Place.name, workspace: w.pi, name, input: {}, by: BY }, ctx);
		if (present)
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

describe("useNames and useAgentName, in a browser", { skip: BROWSER_SKIP }, () => {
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

	it("useAgentName: an agent while the session first loads, then its name for a reader present there, live", async () => {
		const s = await session("Deploy fix", true);
		await w.probe("agent", { s, lazy: "1" });
		await w.shows("[data-mount]");
		await w.gate(s);
		await w.page.browser.click("[data-mount]");
		await w.gated();
		await named("an agent");
		await w.release();
		await named("Deploy fix");
		await w.store((st, ctx) => st.renameWorkspace({ workspace: s, name: "Deploy hotfix" }, ctx));
		await named("Deploy hotfix");
	});

	it("useAgentName: an agent where the reader is not present, and once presence is taken away, live", async () => {
		const elsewhere = await session("Secret run", false);
		await w.probe("agent", { s: elsewhere, watch: "1" });
		// The session's hold, shared with the agent's name, is denied: the name stays unsaid.
		await w.shows(`[data-workspace="unavailable"]`);
		await named("an agent");
		const s = await session("Deploy fix", true);
		await w.probe("agent", { s });
		await named("Deploy fix");
		await w.store((st, ctx) => st.unsetRole({ workspace: s, party: { kind: "person", person: w.anna } }, ctx));
		await named("an agent");
	});

	it("useAgentName: an agent once the session ended", async () => {
		const s = await session("Deploy fix", true);
		await w.probe("agent", { s });
		await named("Deploy fix");
		await w.store((st, ctx) => st.removeWorkspace({ workspace: s }, ctx));
		await named("an agent");
	});

	it("useAgentName keeps the name while the session loads again after it was live (the link dropped)", async () => {
		const s = await session("Deploy fix", true);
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

	it("useAgentName: components naming one session share one wire hold, released 30 s after the last leaves", async () => {
		await w.scheduleLongTimers();
		const s = await session("Deploy fix", true);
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
