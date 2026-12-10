// Code mode's card (ERNDL-1278 test 5): "Ran a script", "Running a script" while it runs, and its summary counting
// the scripts; in a transcript its detail: the calls' count and failures, the script, each nested call by its own
// tool's card (the probe's) or the generic words (a tool without one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Source, sessionOf } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { pageWorld } from "../../things/test/page-world.ts";
import { codemodeWords } from "../codemode-card.ts";
import type { CardCall } from "../contract.web.ts";

/** The transcript probe: a session's conversation written as Durable would, its page drawing the transcript. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the session: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A script's call as the card's words get it. */
const CALL: CardCall = {
	name: "codemode",
	args: { kind: "object", value: { code: "1" } },
	status: "done",
	session: ids.session("s"),
};

describe("code mode's card", () => {
	it("says it ran a script, is running one, and counts them", () => {
		assert.equal(codemodeWords.describe!(CALL).label.verb.key, "ranScript");
		assert.equal(codemodeWords.running!({ ...CALL, status: "running" }).verb.key, "runningScript");
		const summary = codemodeWords.summary!(3);
		assert.deepEqual([summary.message.key, summary.message.params, summary.count], ["ranScripts", [3], 3]);
	});
});

describe("code mode's card in a transcript", { skip: BROWSER_SKIP }, () => {
	it("shows the calls' count and failures, the script, and each nested call by its tool's card (desktop)", async () => {
		const world = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		try {
			const session = sessionOf(
				await world.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: world.team, name: "Script", input: {}, by: BY },
						ctx,
					),
				),
			);
			await world.page.server.host.root(async (ctx) => {
				const probe = await ctx.get(TranscriptProbe, { session });
				await probe.script(
					{
						code: "await tools.probe_tool({ what: 'it' })",
						calls: [
							{ name: "probe_tool", args: '{"what":"it"}', status: "ok" },
							{ name: "mystery", args: "{}", status: "error" },
						],
					},
					ctx,
				);
			}, context);
			await world.page.open(`/probe?session=${session}`);
			await world.shows("[data-transcript-activity]");
			await world.page.browser.click("[data-transcript-activity]");
			await world.shows("[data-transcript-script]");
			const shown = await world.page.browser.evaluate<{ calls: string; code: string; nested: string[] }>(`(() => {
				const script = document.querySelector("[data-transcript-script]");
				return {
					calls: script.querySelector("[data-transcript-script-calls]").textContent,
					code: script.textContent,
					nested: [...script.querySelectorAll("[data-transcript-nested]")].map((e) => e.textContent),
				};
			})()`);
			assert.equal(shown.calls, "2 calls, 1 failed");
			assert.ok(shown.code.includes("tools.probe_tool"));
			// A short call's arguments, kept whole by code mode, reach its card: "Probed it".
			assert.deepEqual(shown.nested, ["Probed it", "mystery"]);
			assert.deepEqual(world.page.browser.errors, []);
			assert.deepEqual(world.page.server.errors, []);
		} finally {
			await world.close();
		}
	});
});

describe("code mode's card's result", { skip: BROWSER_SKIP }, () => {
	it("shows the script's output beside its source (desktop)", async () => {
		const world = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		try {
			const session = sessionOf(
				await world.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: world.team, name: "Script", input: {}, by: BY },
						ctx,
					),
				),
			);
			await world.page.server.host.root(async (ctx) => {
				const probe = await ctx.get(TranscriptProbe, { session });
				// The probe stores the result's one text part, "done": a word the source doesn't hold.
				await probe.script({ code: 'text(["d", "o", "n", "e"].join(""))', calls: [] }, ctx);
			}, context);
			await world.page.open(`/probe?session=${session}`);
			await world.shows("[data-transcript-activity]");
			await world.page.browser.click("[data-transcript-activity]");
			await world.shows("[data-transcript-script]");
			assert.match(
				await world.page.browser.evaluate<string>(
					`document.querySelector('[data-transcript-call="codemode"]').textContent`,
				),
				/done/,
			);
		} finally {
			await world.close();
		}
	});
});
