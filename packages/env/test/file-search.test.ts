import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { type FileSearch, getOrThrow } from "@earendil-works/pi-durable/env";
import { afterAll, describe, expect, it } from "vitest";
import { Connection } from "../src/connection.ts";
import { LocalExecutionEnv } from "../src/list-files.ts";
import { RemoteExecutionEnv } from "../src/remote-env.ts";
import { daemon } from "./daemon.ts";

const context = BACKGROUND_CONTEXT;
const connections: Connection[] = [];
const dirs: string[] = [];
afterAll(() => {
	for (const connection of connections) connection.close();
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 50, retryDelay: 100 });
});

function tree(files: string[]): string {
	const root = mkdtempSync(join(tmpdir(), "pi-env-search-"));
	dirs.push(root);
	for (const file of files) {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), "");
	}
	return root;
}

function connect(command: string[]): Connection {
	const connection = new Connection({ command });
	connections.push(connection);
	return connection;
}

/** Queries `search` until its walk completed, then once more for `text`. */
async function settled(search: FileSearch, text: string): Promise<string[]> {
	for (;;) {
		const result = getOrThrow(await search.query(text, { limit: 5 }, context));
		if (result.complete) return result.matches.map((match) => match.path + (match.dir ? "/" : ""));
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

describe("openFileSearch", () => {
	it("searches through the daemon of a remote environment and of this machine", async () => {
		const root = tree(["Development/pi/README.md", "Development/notes.txt", ".cache/x/development.log"]);
		const remote = new RemoteExecutionEnv({ connection: connect([daemon]), id: "pi-env:test", cwd: root });
		const local = new LocalExecutionEnv({ cwd: root, connection: connect([daemon]) });
		for (const env of [remote, local]) {
			const search = getOrThrow(await env.openFileSearch(".", undefined, context));
			expect(await settled(search, "Development")).toEqual(["Development/", ".cache/x/development.log"]);
			expect(await settled(search, "Development/")).toEqual(["Development/pi/", "Development/notes.txt"]);
			await search.close(context);
			// A closed search's handle is gone.
			expect((await search.query("x", undefined, context)).ok).toBe(false);
		}
	});

	it("fails with not_found for a missing directory and invalid for a bad bound", async () => {
		const root = tree(["file"]);
		const env = new RemoteExecutionEnv({ connection: connect([daemon]), id: "pi-env:test", cwd: root });
		const missing = await env.openFileSearch("missing", undefined, context);
		expect(missing.ok ? "ok" : missing.error.code).toBe("not_found");
		const bad = await env.openFileSearch(".", { maxEntries: 0 }, context);
		expect(bad.ok ? "ok" : bad.error.code).toBe("invalid");
	});

	it("reports not_supported with daemons released before it", async () => {
		const root = tree(["file"]);
		const old = new RemoteExecutionEnv({
			connection: connect([process.execPath, join(import.meta.dirname, "old-daemon.ts")]),
			id: "pi-env:old",
			cwd: root,
		});
		const opened = await old.openFileSearch(".", undefined, context);
		expect(opened.ok ? "ok" : opened.error.code).toBe("not_supported");
	});
});
