// A new plugin on the server (`new-plugin.ts`): `makeAndInstall`'s answer for each way the install can go (installed
// and applied, owed, a pending outcome, refused, an install whose answer was lost: `not_known`), the made folder in
// every one and the make never tried again; and the control plugin's command `plugin-new` on a real server whose device
// policy turned the owner's plugin folders off (`ownFolder: false`): a target in the Pi's own root, the shared root and
// the sources root still refused, nothing written, and a new folder made whose install the policy refuses, kept.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath, type NewPluginArgs } from "@earendil-works/pi-roam/v1";
import { ServerCommands, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../../../test/support.ts";
import type { InstallAnswer } from "../contract.ts";
import { makeAndInstall } from "../new-plugin.ts";

/** The request every stand-in case makes: a folder in the home, as typed. */
const REQUEST = { folder: "~/code/polls", name: "acme.polls", description: "Polls." } as NewPluginArgs;

/** The folder the stand-in scaffold says it made: the real path, which the install must name, never the request's. */
const MADE = "/home/ann/code/polls" as FolderPath;

/** An install's answer when it installed. */
type Installed = Extract<InstallAnswer, { kind: "installed" }>;

/** An installed answer with `outcome` and `rollout`. */
function installed(outcome: Installed["outcome"], rollout: Installed["rollout"]): InstallAnswer {
	return {
		kind: "installed",
		source: `dir:${MADE}` as never,
		label: "~/code/polls",
		outcome,
		plugins: ["acme.polls" as never],
		rollout,
		switched: null,
		restartNeeded: false,
	};
}

/** `makeAndInstall` against stand-ins: a scaffold that makes `MADE`, counted, and sources answering `add` with `answer`. */
async function made(answer: () => Promise<InstallAnswer>) {
	let makes = 0;
	const added: unknown[] = [];
	const runtime = {
		newPlugin: async () => {
			makes++;
			return { folder: MADE, files: ["plugin.json"] };
		},
	} as unknown as ServerRuntime;
	const sources = {
		add: async (args: unknown) => {
			added.push(args);
			return answer();
		},
	} as never;
	const result = await makeAndInstall(REQUEST, runtime, sources, "pi-roam restart", context);
	return { result, makes, added };
}

const ARTIFACT = { kind: "dir", path: MADE } as never;

describe("makeAndInstall", () => {
	it("installs the made folder as dir:<its path> once; applied is no failure", async () => {
		const { result, makes, added } = await made(async () =>
			installed({ kind: "installed", artifact: ARTIFACT }, { kind: "applied", record: null }),
		);
		assert.equal(makes, 1);
		assert.deepEqual(added, [{ source: `dir:${MADE}`, turnOn: [] }]);
		assert.deepEqual(
			[result.kind, result.folder, result.install.kind, result.failed],
			["made", MADE, "installed", false],
		);
	});

	it("an owed rollout, a pending outcome and a refusal are failures, the made folder kept in each", async () => {
		for (const answer of [
			installed({ kind: "installed", artifact: ARTIFACT }, { kind: "owed", record: null, why: "a host failed" }),
			installed({ kind: "pending", why: "the link didn't flip" }, { kind: "applied", record: null }),
			{ kind: "refused", why: "the device policy refuses an owner's folder source" } as const,
		]) {
			const { result, makes } = await made(async () => answer);
			assert.equal(makes, 1, answer.kind);
			assert.deepEqual([result.folder, result.failed], [MADE, true], JSON.stringify(result.lines));
			// The install as the sources answered it, outcome and rollout whole: never a generic failure in its place.
			assert.deepEqual(result.install, answer);
		}
	});

	it("an install whose answer was lost is not_known, a failure naming the made folder; the make isn't tried again", async () => {
		const { result, makes } = await made(() => Promise.reject(new Error("the sources object was released")));
		assert.equal(makes, 1);
		assert.deepEqual(result.install, { kind: "not_known", why: "the sources object was released" });
		assert.equal(result.failed, true);
		assert.match(
			result.lines.join("\n"),
			new RegExp(`the folder was made: ${MADE}; whether it was installed is not known`),
		);
	});
});

/** A folder of the case's own (real path), removed after it. */
async function folder(t: TestContext, prefix: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

describe("plugin-new under ownFolder: false", () => {
	it("refuses a target in each owner root and the sources root though inactive, and keeps a made folder its install refuses", async (t) => {
		const dataDir = join(await folder(t, "pi-roam-new-pi-"), "data");
		await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
		const shared = await folder(t, "pi-roam-new-shared-");
		const admin = await folder(t, "pi-roam-new-etc-");
		await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { ownFolder: false } }));
		const server = await testServer(
			{
				dataDir,
				admin: { folder: admin },
				sharedRoot: shared,
				leaveOut: onlyBuiltIns("control"),
				bases: "installed",
			},
			context,
		);
		t.after(() => server.close(context));
		const command = (await server.host.registry(ServerCommands, context)).value.get("plugin-new")!;
		const ask = (target: string, name: string) =>
			command.run(context, { folder: target, name, description: "D." }).then(
				(answer) =>
					answer as {
						readonly folder: string;
						readonly install: { readonly kind: string };
						readonly failed: boolean;
					},
				(error: Error) => error.message,
			);
		await mkdir(join(dataDir, "plugin-sources"), { recursive: true });
		for (const root of [join(dataDir, "plugins"), shared, join(dataDir, "plugin-sources")]) {
			const refused = await ask(join(root, "inside"), "acme.inside");
			assert.match(String(refused), /is in or holds the plugin root/, root);
			assert.ok(!(await readdir(root)).includes("inside"), root);
		}
		const code = await folder(t, "pi-roam-new-code-");
		const answer = await ask(join(code, "polls"), "acme.polls");
		assert.ok(typeof answer === "object", String(answer));
		assert.deepEqual([answer.folder, answer.install.kind, answer.failed], [join(code, "polls"), "refused", true]);
		assert.ok((await readdir(join(code, "polls"))).includes("plugin.json"), "the made folder is kept");
	});
});
