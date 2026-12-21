// The pre-reset build's frozen migrations (`src/migrate/legacy.ts`, ERNDL-1192): each brings a value of an older
// pre-reset version to the newest pre-reset shape, as the pre-reset build read it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	LEGACY_CELLS,
	LEGACY_DOCUMENTS,
	LEGACY_DURABLE_DOCUMENTS,
	LEGACY_PREFERENCES,
	LEGACY_SUMMARIES,
} from "../../src/migrate/legacy.ts";

describe("json cells", () => {
	it("gives the session defaults' folder a folder choice and keeps a null location", () => {
		const migrate = LEGACY_CELLS["pi.sessions.defaults.defaults"]!;
		const rest = { model: null, shared: true, opensWith: null };
		const location = { machine: "m", folder: "/a" };
		assert.deepEqual(migrate({ ...rest, location }, 2), { ...rest, location: { kind: "folder", location } });
		assert.deepEqual(migrate({ ...rest, location: null }, 1), { ...rest, location: null });
	});

	it("gives a kind's version 1 and 2 ticks here and placeAtLeast, a workspace kind's null staying", () => {
		const migrate = LEGACY_CELLS["pi.things.kind-forms.ticks"]!;
		const tick = { name: "edit", for: "all", atLeast: {}, gives: [] };
		assert.deepEqual(migrate({ version: 2, ticks: [tick], override: false }, 1), {
			version: 2,
			ticks: [{ ...tick, here: false }],
			override: false,
			placeAtLeast: null,
		});
		assert.deepEqual(migrate({ version: 2, ticks: [{ ...tick, here: true }], override: false }, 2), {
			version: 2,
			ticks: [{ ...tick, here: true }],
			override: false,
			placeAtLeast: null,
		});
		assert.equal(migrate(null, 1), null);
	});

	it("keeps a models list's models, its check time (0 for none) and source", () => {
		const migrate = LEGACY_CELLS["pi.radius.models-lists.entry"]!;
		assert.deepEqual(migrate({ models: [], etag: "e", lastModified: 3, source: "s" }, 1), {
			models: [],
			checkedAt: 0,
			source: "s",
		});
	});

	it("reads a version 1 location as it is, and drops a widget's version 1 errors", () => {
		assert.deepEqual(LEGACY_CELLS["pi.sessions.agents.location"]!({ machine: "m", folder: "/a" }, 1), {
			machine: "m",
			folder: "/a",
		});
		assert.deepEqual(LEGACY_CELLS["pi.html-widgets.errors.errors"]!(["x"], 1), []);
	});
});

describe("documents", () => {
	it("migrates each older MCP server to version 6, its life legacy", () => {
		const migrate = LEGACY_DOCUMENTS["pi.mcp.servers"]!;
		const transport = { kind: "http", url: "u" };
		const v6 = { transport, alias: "", source: "", token: "t", retired: [], life: "legacy" };
		assert.deepEqual(migrate({ transport, secret: "t" }, 1), v6);
		assert.deepEqual(migrate({ transport, token: "t", retired: [] }, 2), v6);
		assert.deepEqual(migrate({ transport, source: "", token: "t", retired: [] }, 3), v6);
		assert.deepEqual(migrate({ transport, alias: "", source: "", token: "t", retired: [] }, 5), v6);
	});

	it("gives the Radius remote its addresses and name", () => {
		const migrate = LEGACY_DOCUMENTS["pi.radius.remote"]!;
		const registration = { server: "s", gateway: "g", organization: "o", principal: "p" };
		assert.deepEqual(migrate({ on: true, registration }, 1), {
			on: true,
			registration: { ...registration, addresses: null },
			name: null,
		});
		assert.deepEqual(migrate({ on: false, registration: null }, 2), { on: false, registration: null, name: null });
	});

	it("moves version 1's other documents to their newest pre-reset shape", () => {
		assert.deepEqual(LEGACY_DOCUMENTS["pi.radius.global-sign-in"]!({ state: { kind: "signedOut" } }, 1), {
			state: { kind: "signedOut" },
			consumed: null,
		});
		assert.deepEqual(
			LEGACY_DOCUMENTS["pi.radius.linked-provider"]!({ on: true, place: { kind: "made", thing: "t" } }, 1),
			{ on: true, place: { kind: "going", thing: "t" } },
		);
		assert.deepEqual(LEGACY_DOCUMENTS["pi.secrets.vault-custody"]!({ active: { id: "v" } }, 1), {
			primaryVault: { id: "v" },
			activeMigration: null,
		});
		assert.deepEqual(LEGACY_DOCUMENTS["pi.subagents.switches"]!({ enabled: false }, 1), {
			enabled: false,
			disabled: [],
		});
		assert.deepEqual(LEGACY_DOCUMENTS["pi.harness.switches"]!({ value: ["ask_role", "share"] }, 2), {
			value: ["ask_elevation", "share"],
		});
		assert.deepEqual(LEGACY_DOCUMENTS["pi.control.switches"]!({ value: ["errors"] }, 1), { value: ["errors"] });
	});

	it("moves an SSH host's key out of its address", () => {
		const old = {
			address: { host: "h", port: 22, key: { kind: "managed" } },
			token: "t",
			publicKey: "k",
			hostKeys: [],
			revision: 2,
			retired: [],
		};
		assert.deepEqual(LEGACY_DOCUMENTS["pi.ssh.hosts"]!(old, 1), {
			address: { host: "h", port: 22 },
			hostKeys: [],
			signIn: { kind: "managed", token: "t", publicKey: "k" },
			revision: 2,
			retired: [],
		});
	});
});

describe("Durable documents, summaries and preferences", () => {
	it("gives the delivered marks the main sender's, a version 1 one with no stops", () => {
		const migrate = LEGACY_DURABLE_DOCUMENTS["pi.subagents.delivered"]!;
		assert.deepEqual(migrate({ delivered: 7 }, 1), { senders: { main: { answer: 7, stops: 0 } } });
		assert.deepEqual(migrate({ delivered: 7, stops: 2 }, 2), { senders: { main: { answer: 7, stops: 2 } } });
	});

	it("gives a version 1 session summary the root conversation as its main", () => {
		assert.deepEqual(LEGACY_SUMMARIES["pi.sessions.session"]!({ run: "idle", busy: 0, answeredAt: 1 }, 1), {
			run: "idle",
			busy: 0,
			answeredAt: 1,
			main: "1",
		});
	});

	it("drops a command key's inKeptViews", () => {
		const migrate = LEGACY_PREFERENCES["pi.commands.keys"]!;
		assert.deepEqual(migrate({ open: { add: ["ctrl+o", { key: "ctrl+p", inKeptViews: true }], remove: ["x"] } }, 1), {
			open: { add: ["ctrl+o", { key: "ctrl+p" }], remove: ["x"] },
		});
	});
});
