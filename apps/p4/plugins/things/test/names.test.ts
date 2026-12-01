// How the page names kinds, things and agents (`names.ts`), in a browser on the hooks probe (`hooks-world.ts`):
// `useNames` names a kind by its page entry's title ("A thing" for a kind no plugin gives one) and a thing by its
// name, else by its kind's title; `useAgentName` names a session's agent by the session's name for a reader present
// there (followed live), "an agent" while it first loads, where the reader is not present, once presence is taken away
// (live) and once the session ended; it keeps the name while the session loads again after it was live (the link
// dropped); every component naming one session shares one wire hold, released with the last after the page's linger.
// The hidden-names rule itself is `Workspace`'s admission (`workspace-object.test.ts`); here it is seen through the
// page's own holds. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { HELD_LINGER_MS } from "@earendil-works/p4/v1/web";
import { BY, closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";

let w: HooksWorld;

/** A session (a workspace below Pi) named `name`, with Anna put in when `present`. */
async function session(name: string, present: boolean): Promise<string> {
	return w.store(async (s, ctx) => {
		const made = await s.makeWorkspace({ kind: "things.plain", workspace: w.pi, name, input: {}, by: BY }, ctx);
		if (present) await s.putParty({ workspace: made, party: { kind: "person", person: w.anna }, source: BY }, ctx);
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
		await w.store((st, ctx) => st.rename({ thing: s, name: "Deploy hotfix" }, ctx));
		await named("Deploy hotfix");
	});

	it("useAgentName: an agent where the reader is not present, and once presence is taken away, live", async () => {
		const elsewhere = await session("Secret run", false);
		await w.probe("agent", { s: elsewhere, watch: "1" });
		// The session's hold, shared with the agent's name, is denied: the name stays unsaid.
		await w.shows(`[data-workspace="denied"]`);
		await named("an agent");
		const s = await session("Deploy fix", true);
		await w.probe("agent", { s });
		await named("Deploy fix");
		await w.store((st, ctx) => st.removeParty({ workspace: s, party: { kind: "person", person: w.anna } }, ctx));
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
		assert.equal(await w.value("window.unnamed"), false);
		// Live again: a rename shows.
		await w.store((st, ctx) => st.rename({ thing: s, name: "Deploy hotfix" }, ctx));
		await named("Deploy hotfix");
	});

	it("useAgentName: components naming one session share one wire hold, released with the last after the linger", async () => {
		const s = await session("Deploy fix", true);
		await w.probe("agent", { s, n: "3" });
		await w.page.browser.wait(`document.querySelectorAll("[data-agent]").length === 3`);
		await named("Deploy fix");
		const holds = (await w.holds()).filter((hold) => hold.contract === "things.workspace" && hold.params.includes(s));
		assert.equal(holds.length, 1);
		const id = holds[0]!.id;
		await w.page.browser.click("[data-fewer]");
		await w.page.browser.click("[data-fewer]");
		await w.shows(`[data-agents="1"]`);
		// The last one still follows the session (a rename shows), and the hold was not released.
		await w.store((st, ctx) => st.rename({ thing: s, name: "Deploy hotfix" }, ctx));
		await named("Deploy hotfix");
		assert.equal((await w.releases()).includes(id), false);
		await w.page.browser.click("[data-fewer]");
		await w.shows(`[data-agents="0"]`);
		await w.released(id, HELD_LINGER_MS + 15_000);
		assert.equal((await w.holds()).filter((hold) => hold.params.includes(s)).length, 1);
	});
});
