// A plugin source's update check (`src/plugin-sources/update-check.ts` `sourceUpdate`, and the base's `check` before
// it): git's commit at the recorded ref read with `ls-remote` (a branch or the remote's HEAD moved: available; the same
// commit: current; a ref the remote no longer has: failed; a tag or a commit: nothing to follow); and `check`'s answers
// before any lookup: a source not listed, one that runs nothing, a pinned one. npm's offers are `versions.test.ts`'.
// Git through `file://` bare repositories; no network. The `check` cases share one server: each lists its own source.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { type Artifact, BACKGROUND_CONTEXT as context, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { parseSource, type SourceSpec } from "../../src/plugin-sources/source.ts";
import { sourceUpdate } from "../../src/plugin-sources/update-check.ts";
import { folders, gitRepository, listing, plugin, serveSources, staged } from "./sources-server.ts";

const { temp, clean } = folders();

/** The spec of `text`. */
function spec(text: string): SourceSpec {
	const parsed = parseSource(text, undefined);
	if (parsed.kind === "refused") throw new Error(parsed.why);
	return parsed;
}

/** A git artifact of `url` at `commit`, its recorded ref `ref`. */
function gitAt(url: string, ref: Extract<Artifact, { kind: "git" }>["ref"], commit: string): Artifact {
	return { kind: "git", url, ref, commit };
}

describe("sourceUpdate: git", () => {
	after(clean);
	const pi = async () => ({ npm: undefined, copies: await temp(), version: "1.0.0" });

	it("a branch or the remote's HEAD moved on is an update to its commit; the same commit is current", async () => {
		const repository = await gitRepository("moving", plugin("ana.moving"), temp);
		const url = "https://git.test/acme/moving";
		const first = repository.head();
		const onBranch = gitAt(url, { kind: "branch", name: "main" }, first);
		const onHead = gitAt(url, { kind: "head" }, first);
		assert.deepEqual(await sourceUpdate(spec(`${repository.source}@main`), onBranch, await pi(), context), {
			kind: "current",
		});
		await repository.commit(plugin("ana.moving", "2.0.0"));
		const next = repository.head();
		assert.deepEqual(await sourceUpdate(spec(`${repository.source}@main`), onBranch, await pi(), context), {
			kind: "available",
			to: { ...onBranch, commit: next },
			blocked: null,
		});
		assert.deepEqual(await sourceUpdate(spec(repository.source), onHead, await pi(), context), {
			kind: "available",
			to: { ...onHead, commit: next },
			blocked: null,
		});
	});

	it("a branch the remote no longer has fails; a tag or a commit has nothing to follow", async () => {
		const repository = await gitRepository("gone", plugin("ana.gone"), temp);
		const url = "https://git.test/acme/gone";
		const head = repository.head();
		const gone = gitAt(url, { kind: "branch", name: "gone" }, head);
		assert.deepEqual(await sourceUpdate(spec(`${repository.source}@heads/gone`), gone, await pi(), context), {
			kind: "failed",
			why: `${url} has no refs/heads/gone`,
		});
		const pinned = gitAt(url, { kind: "commit" }, head);
		assert.deepEqual(await sourceUpdate(spec(`${repository.source}@${head}`), pinned, await pi(), context), {
			kind: "current",
		});
	});
});

describe("check: what it answers before asking a registry or a remote", () => {
	let server: TestServer;
	before(async () => {
		server = (await serveSources()).server;
	});
	after(async () => {
		await server.close(context);
		await clean();
	});
	const sources = async () => (await server.host.registry(ServerRuntime, context)).value.plugins.sources;

	it("a source not listed, and one that runs nothing yet, are failed with why", async () => {
		const plugins = await sources();
		assert.deepEqual(await plugins.check("npm:@acme/none" as PluginSourceKey, context), {
			kind: "failed",
			why: "npm:@acme/none is not listed",
		});
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: ["npm:@acme/idle"] } }));
		await config.reconcile(context);
		await listing(plugins, (list) => list.sources.length > 0);
		const answer = await plugins.check("npm:@acme/idle" as PluginSourceKey, context);
		assert.deepEqual(answer, { kind: "failed", why: "npm:@acme/idle runs nothing to update" });
	});

	it("a pinned source is current without asking", async () => {
		const repository = await gitRepository("pinned", plugin("ana.pinned"), temp);
		const plugins = await sources();
		const pinned = `${repository.source}@${repository.head()}`;
		const added = staged(await plugins.stage(pinned, undefined, context));
		await plugins.submit([{ kind: "add", staged: added, turnOn: [] }], context);
		// The remote gone: a check that asked would fail.
		repository.unreachable();
		assert.deepEqual(await plugins.check(added.source, context), { kind: "current" });
	});
});
