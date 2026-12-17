// Pi's session defaults from the config files (`defaults-policy.ts`, the defaults kind's `policy.value`), on the real
// server (the harness's built-ins): a model's provider named by key resolves to the keyed thing's id; a location's
// machine named as This device's seeded thing resolves to its id and the folder is placed on it; a scratch choice
// names its machine by id as written; a name that isn't a thing's, and a folder its machine doesn't have, are left out
// with their reasons; Shared and Opens with go as given; the file's form keeps a model choice's bounds (a provider id
// too long is left out in the compile, never handed to the joint write); `apply` writes them in one commit and `read`
// answers them.
// One server for the file: every case reads or writes Pi's one defaults thing, each case setting what it reads.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { checkValue, BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { keyedThingId, OneThing, Things } from "@earendil-works/p4/v1/server";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { ids, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { homeFolder } from "../../../test/home-folder.ts";
import { harnessBuiltIns } from "../../../test/support.ts";
import { valueHooksOf } from "../../../test/things/kind-server.ts";
import { DEFAULTS_FILE_FIELDS } from "../defaults-policy.ts";

let t: TestServer;
let hooks: Awaited<ReturnType<typeof valueHooksOf>>;
let defaults: ReturnType<typeof ids.thing>;

before(async () => {
	t = await testServer({ leaveOut: harnessBuiltIns() }, context);
	hooks = await valueHooksOf(t.host, SessionDefaultsKind.name);
	defaults = await seedOf(SessionDefaultsKind.name);
});

after(() => t?.close(context));

/** Kind `kind`'s seeded thing in Pi, once made. */
function seedOf(kind: string) {
	return t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: kind as typeof SessionDefaultsKind.name });
		return ids.thing(await until(one.thing, (id) => id !== "", within(`${kind}'s seed`, ctx)));
	}, context);
}

/** A field given as the files give it, not pushed yet. */
const given = (value: unknown) => ({ kind: "given" as const, value: value as never, recorded: false });

describe("Pi's session defaults from the files", () => {
	it("resolve a provider by key and This device by its seed, placing the folder; a scratch choice as written", async () => {
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const device = await seedOf("pi.environments.this-device");
		const folder = await homeFolder(t, "code");
		const converted = await hooks.convert(defaults, {
			model: given({ provider: { thing: "pi.providers.anthropic:anthropic" }, model: "claude", thinking: "medium" }),
			location: given({
				kind: "folder",
				location: { machine: { thing: "pi.environments.this-device" }, folder },
			}),
			shared: given(false),
			opensWith: given(null),
		});
		const provider = keyedThingId(pi, {
			kind: "keyed",
			thingKind: "pi.providers.anthropic" as never,
			key: "anthropic",
		});
		assert.deepEqual(converted, {
			model: { kind: "converted", value: { provider, model: "claude", thinking: "medium" } },
			location: { kind: "converted", value: { kind: "folder", location: { machine: device, folder } } },
			shared: { kind: "converted", value: false },
			opensWith: { kind: "converted", value: null },
		});
		assert.deepEqual(await hooks.convert(defaults, { location: given({ kind: "scratch", machine: device }) }), {
			location: { kind: "converted", value: { kind: "scratch", machine: device } },
		});
	});

	it("leave out a name that isn't a thing's, and a folder its machine doesn't have", async () => {
		const converted = await hooks.convert(defaults, {
			model: given({ provider: { thing: "Not a kind" }, model: "claude", thinking: "low" }),
			location: given({
				kind: "folder",
				location: { machine: { thing: "pi.environments.this-device" }, folder: join(t.home, "missing") },
			}),
		});
		assert.deepEqual(
			[converted?.model, converted?.location].map((one) => (one?.kind === "leftOut" ? one.why.key : one?.kind)),
			["policyNotAThing", "defaultsFolderNotPlaced"],
		);
	});

	it("keep a model choice's bounds in the file's form: a provider id too long is left out in the compile", () => {
		const model = { provider: "p".repeat(201), model: "m", thinking: "medium" };
		assert.notEqual(checkValue(DEFAULTS_FILE_FIELDS.model, model), undefined);
		assert.equal(checkValue(DEFAULTS_FILE_FIELDS.model, { ...model, provider: "p".repeat(200) }), undefined);
	});

	it("are written in one commit and read as stored", async () => {
		assert.deepEqual(await hooks.apply(defaults, { shared: false, opensWith: null }), {
			shared: { kind: "written" },
			opensWith: { kind: "written" },
		});
		const read = (await hooks.read(defaults)) as { shared: boolean };
		assert.equal(read.shared, false);
	});
});
