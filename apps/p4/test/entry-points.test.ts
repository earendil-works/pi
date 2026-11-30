// What each of p4's entry points exports at run time, pinned (target-api.md §2, decided in D101): `/v1` re-exports
// Chord's whole plugin surface, `/v1/server` Chord's HTTP surface and `/v1/web` Chord's React bindings, each beside
// p4's own names listed here exactly. An item that adds a name to an entry point (the things layer's `defineThing`, a
// built-in plugin's kind) adds it to this list in the same change, so every promise the API makes is a deliberate one.
// Types leave no trace at run time. `api.test.ts` pins the module graphs (`/v1` holds no Node module, a worker never
// reaches `/v1/server`); the bases' file lists (`bases.test.ts`, with the base change detection) pin each base's files.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as chord from "@earendil-works/chord";
import * as http from "@earendil-works/chord/http";
import * as react from "@earendil-works/chord/react";
import * as v1 from "@earendil-works/p4/v1";
import * as server from "@earendil-works/p4/v1/server";
import * as testing from "@earendil-works/p4/v1/testing";
import * as web from "@earendil-works/p4/v1/web";
import * as worker from "@earendil-works/p4/v1/worker";

/** `module`'s exported names that none of `surfaces` exports, sorted. */
function own(module: object, ...surfaces: readonly object[]): string[] {
	return Object.keys(module)
		.filter((name) => !surfaces.some((surface) => name in surface))
		.sort();
}

/** The names of `surface` that `module` lacks. */
function missing(module: object, surface: object): string[] {
	return Object.keys(surface).filter((name) => !(name in module));
}

describe("the entry points", () => {
	it("`/v1`: Chord's whole plugin surface, and p4's own names", () => {
		assert.deepEqual(missing(v1, chord), []);
		assert.deepEqual(own(v1, chord), [
			"BACKGROUND_CONTEXT",
			"P4Principal",
			"Server",
			"Session",
			"contribute",
			"reportError",
			"until",
			"withAbortSignal",
			"withCancel",
			"withGranted",
		]);
	});

	it("`/v1/server`: Chord's HTTP surface, and p4's own names", () => {
		assert.deepEqual(missing(server, http), []);
		assert.deepEqual(own(server, http), [
			"FileSystemSyncRemote",
			"LinkOpened",
			"SYNC_PROTOCOL",
			"ServerCommands",
			"ServerRuntime",
			"SessionAgent",
			"WorkerRunnerWraps",
			"WorkerRunners",
			"callerKey",
			"clearStaleLock",
			"crossed",
			"crossedReport",
			"hashToken",
			"matchesHash",
			"newToken",
			"processLock",
			"runsAll",
			"sameStart",
			"startSetOf",
			"uncrossed",
			"uncrossedReport",
			"workerControl",
			"workerMessage",
		]);
	});

	it("`/v1/worker`: the worker's base registries, Durable's and pi-ai's worker surface, Chord's sync uploads", () => {
		assert.deepEqual(own(worker), [
			"AssistantEntry",
			"FileSyncStateStore",
			"FlushScheduler",
			"LiveDoc",
			"NodeExecutionEnv",
			"ROOT_CONVERSATION_ID",
			"WorkerBusy",
			"WorkerRuntime",
			"clampThinkingLevel",
			"configure",
			"createCodingTools",
			"defineDoc",
			"defineExtension",
			"defineTask",
			"defineTool",
			"fauxAssistantMessage",
			"fauxProvider",
			"fauxText",
			"fauxToolCall",
			"hook",
			"lazyStream",
			"section",
			"uploadSession",
		]);
	});

	it("`/v1/web`: Chord's React bindings, the page's registries and route, the components' tokens, the icons", () => {
		assert.deepEqual(missing(web, react), []);
		const names = own(web, react);
		assert.deepEqual(
			names.filter((name) => !name.endsWith("Icon")),
			[
				"Components",
				"PageConnection",
				"PageRoot",
				"componentOf",
				"defineComponent",
				"navigate",
				"redirect",
				"targetPath",
				"useComponent",
				"useRoute",
			],
		);
		// Decision 167's additions among them.
		for (const icon of ["ComputerIcon", "CloudIcon", "KeyIcon", "HowToVoteIcon"])
			assert.ok(names.includes(icon), icon);
		assert.equal(names.filter((name) => name.endsWith("Icon")).length, 47);
	});

	it("`/v1/testing`: the plugin tier, the test server and a root's worker scripts", () => {
		assert.deepEqual(own(testing), ["testPlugin", "testServer", "workerScripts"]);
	});
});
