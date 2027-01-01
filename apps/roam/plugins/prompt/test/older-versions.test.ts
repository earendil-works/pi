// The prompt plugin's settings kinds as 1.12.0 released them (version 1, before the switch whether agents there can
// change one): a plugin built against it holds a thing of today's, reads its switches and sets one. That every released
// version is served is `test/released-contracts.test.ts`'s to hold; here that the older holder's calls work.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, type Watchable } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AgentsFilesKind, SkillsKind, TemplatesKind } from "../contract.ts";
import promptServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Each kind with one of its switches. */
const KINDS = [
	{ Kind: SkillsKind, name: "project" },
	{ Kind: TemplatesKind, name: "project" },
	{ Kind: AgentsFilesKind, name: "workingFolder" },
] as const;

let n: KindServer<typeof SkillsKind> | undefined;

afterEach(() => n?.close());

for (const { Kind, name } of KINDS) {
	it(`${Kind.name}: an editor's version 1 reads a switch live and turns it off`, async () => {
		// One server serves all three; the kind named is the one the helper makes things of.
		n = await kindServer({ name: "pi.prompt", root: ROOT, server: promptServer }, Kind as typeof SkillsKind, context);
		const ann = await n.person("Ann", n.pi);
		// Not in Pi, which has one of each already.
		const place = await n.workspace(ids.session("s1"));
		const thing = await n.thingIn(place, "Mine");
		const [then] = Kind.info.versions;
		assert.equal(then!.contract.version, 1);
		await n.host.root(
			async (ctx) => {
				// The older contract as data (`info`): its members are the kind's first version's.
				const held = (await ctx.get(
					then!.contract as never,
					{ workspace: place, thing } as never,
				)) as unknown as Held;
				assert.equal("switchTool" in held && held.switchTool !== undefined, false, "version 1 has no such member");
				assert.equal(held[name]!.value, true);
				await held.set({ [name]: false }, ctx);
				assert.equal(await until(held[name]!, (on) => !on, within("the switch", ctx)), false);
			},
			context,
			{ principal: ann },
		);
	});
}

/** What version 1 of each gives an editor, as far as the case uses it. */
type Held = {
	readonly [name in "project" | "workingFolder"]?: Watchable<boolean>;
} & { set(switches: Readonly<Record<string, boolean>>, ctx: unknown): Promise<null>; readonly switchTool?: unknown };
