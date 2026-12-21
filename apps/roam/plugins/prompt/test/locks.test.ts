// Pi's prompt switches locked from the Pi's own `pi.json` through the real prompt plugin (its server facet beside the
// things plugin's, a real config reader): AGENTS.md files, skills and prompt templates each locked with one switch off
// come in force; a reload of the prompt plugin while an Editor holds Pi's AGENTS.md files gates each kind's new
// registration and puts it in force again, the holder reading the locked switch without Edit throughout and server
// code's divergent write refused after.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, isChordError, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { kindServerOn, lockedAnewOn, lockedOn, lockRegistration } from "../../../test/things/kind-server.ts";
import { AgentsFilesStore } from "../agents-files-store.ts";
import { AgentsFilesKind, SkillsKind, TemplatesKind } from "../contract.ts";
import promptServer from "../server.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The three locked kinds. */
const LOCKED = [AgentsFilesKind.name, SkillsKind.name, TemplatesKind.name];

/** The Pi's own `pi.json`: each kind locked with one switch off. */
const PI_JSON = {
	kinds: {
		[AgentsFilesKind.name]: { value: { workingFolder: false }, lock: true },
		[SkillsKind.name]: { value: { project: false }, lock: true },
		[TemplatesKind.name]: { value: { user: false }, lock: true },
	},
};

let admin: string;
let n: Awaited<ReturnType<typeof started>>;

/** The prompt plugin on a kind server with a real config reader. */
function started() {
	return kindServerOn(
		{ name: ids.plugin("pi.prompt"), root: ROOT, server: promptServer },
		AgentsFilesKind,
		context,
		[],
		"recorded",
		{
			admin: { folder: admin },
		},
	);
}

beforeEach(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-prompt-admin-")));
	n = await started();
});

afterEach(async () => {
	await n.close();
	await rm(admin, { recursive: true, force: true });
});

describe("Pi's prompt switches locked from the files", () => {
	it("stay locked across a reload of the prompt plugin while an Editor holds Pi's AGENTS.md files", async () => {
		const one = await n.host.get(OneThing, { kind: AgentsFilesKind.name }, context);
		const files = ids.thing(
			await until(one.thing, (id) => id !== "", within("Pi's AGENTS.md files", context)),
			AgentsFilesKind,
		);
		one.release();
		await writeFile(join(n.world.configDir, "pi.json"), JSON.stringify(PI_JSON), { mode: 0o600 });
		for (const kind of LOCKED) await lockedOn(n.host, kind, `${kind} in force`);
		const before = new Map(
			await Promise.all(LOCKED.map(async (kind) => [kind, await lockRegistration(n.host, kind)] as const)),
		);
		const kim = await n.person("Kim");
		await n.holding(kim, n.pi, files, async (ref, ctx) => {
			assert.equal(ref.set, undefined, "Edit withheld in force");
			await until(ref.workingFolder!, (on) => !on, within("the locked switch read", ctx));
			await n.reload();
			for (const kind of LOCKED) await lockedAnewOn(n.host, kind, before.get(kind), `${kind} in force again`);
			await until(ref.workingFolder!, (on) => !on, within("still read off", ctx));
			assert.equal(ref.set, undefined, "Edit still withheld");
		});
		const store = await n.host.get(AgentsFilesStore, {}, context);
		const write = await store.set({ thing: files, switches: { workingFolder: true } }, context).then(
			() => "written",
			(error: unknown) => (isChordError(error) ? error.code : String(error)),
		);
		assert.equal(write, "forbidden", "server code's divergent write refused");
		assert.deepEqual(n.world.errors, []);
	});
});
