// The language contract used by Chord reads and writes the person's p4 preference, including after restart.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, LocaleChoice } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { Language } from "../plugins/chrome/language-preference.ts";
import chrome from "../plugins/chrome/server.ts";
import { MyPreferences } from "../plugins/preferences/contract.ts";
import preferences from "../plugins/preferences/server.ts";
import { world } from "../plugins/things/test/world.ts";
import { personalLocaleFacet } from "../src/locale-choice.ts";

const LEO = { kind: "person", person: ids.person("leo"), name: "Leo" } as const;
const PAT = { kind: "person", person: ids.person("pat"), name: "Pat" } as const;

const facets = [
	{ name: "chord.locale.choice", facet: personalLocaleFacet },
	{ name: "pi.chrome", facet: chrome },
	{ name: "pi.preferences", facet: preferences },
];

it("shares the stored language with Chord's follower, for the same person only", async () => {
	const pi = await world(context, facets);
	try {
		await pi.host.root(
			async (ctx) => {
				const choice = await ctx.get(LocaleChoice, {});
				const mine = await ctx.get(MyPreferences, { key: Language.name });
				assert.equal(choice.pick.value, null);
				await choice.choose("de", ctx);
				assert.deepEqual(mine.current.value, { version: 1, value: "de" }, "choose writes the personal preference");
				await mine.set({ version: 1, value: "en" }, ctx);
				assert.equal(choice.pick.value, "en", "the follower reads the saved preference");
			},
			context,
			{ principal: LEO },
		);
		await pi.host.root(
			async (ctx) => {
				assert.equal((await ctx.get(LocaleChoice, {})).pick.value, null);
			},
			context,
			{ principal: PAT },
		);
		assert.equal((await pi.host.get(LocaleChoice, {}, context)).pick.value, null);
		await assert.rejects(
			pi.host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("de", ctx), context, {
				principal: { kind: "worker", session: ids.session("s1") },
			}),
			(error: unknown) => isChordError(error) && error.code === "forbidden",
		);
		assert.deepEqual(pi.errors, []);
		await pi.stop(context);
		const restarted = await world(context, facets, { at: pi.path });
		try {
			await restarted.host.root(
				async (ctx) => {
					assert.equal((await ctx.get(LocaleChoice, {})).pick.value, "en");
				},
				context,
				{ principal: LEO },
			);
		} finally {
			await restarted.close(context);
		}
	} finally {
		await pi.close(context);
	}
});
