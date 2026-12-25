// The public address's tools, run by a real session's agents on a faux model (`testHarness`): `config` reads its host
// names and `others`; a session's own agents may not `configure` it (the refusal says what they may do); once Admin of
// Pi, `configure` adds (a URL cut to its host) and removes, answering the names as committed, two configures a script
// runs at once both hold, and what names no host is refused with nothing written.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { PublicAddressKind } from "../contract.ts";

/** The public address plugin's folder: its worker facet is the session's. */
const PUBLIC_ADDRESS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let address: string;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [PUBLIC_ADDRESS] }, context);
	store = await thingsStore(t.host, context);
	pi = store.pi;
	const one = await t.host.get(OneThing, { kind: PublicAddressKind.name }, context);
	try {
		address = await until(one.thing, (thing) => thing !== "", within("the public address", context));
	} finally {
		one.release();
	}
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

describe("the public address's tools", () => {
	it("config reads the host names; a session's own agents may not configure them", async () => {
		assert.deepEqual(
			await script(`return await tools.pi__public_address__address__config({ address: "${address}" });`),
			{ hosts: [], others: [], manage: true },
		);
		assert.deepEqual(
			await script(
				`return await tools.pi__public_address__address__configure({ address: "${address}", add: ["a.example"] });`,
			),
			{
				error: `Error: you may read ${address} but not edit it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
			},
		);
	});

	it("configure, once Admin of Pi, adds and removes in one commit; two at once both hold", async () => {
		await store.setRole({ workspace: pi, party: agents(), role: "admin", source: by, by }, context);
		assert.deepEqual(
			await script(`
				const id = "${address}";
				const first = await tools.pi__public_address__address__configure({ address: id, add: ["https://One.Example/x", "two.example"] });
				await Promise.all([
					tools.pi__public_address__address__configure({ address: id, remove: ["one.example"], add: ["three.example"] }),
					tools.pi__public_address__address__configure({ address: id, add: ["four.example:8443"] }),
				]);
				const now = await tools.pi__public_address__address__config({ address: id });
				return { first, hosts: [...now.hosts].sort() };
			`),
			{
				first: { hosts: ["one.example", "two.example"] },
				hosts: ["four.example:8443", "three.example", "two.example"],
			},
		);
	});

	it("refuses what names no host, writing nothing", async () => {
		const result = (await script(`
			return await tools.pi__public_address__address__configure({ address: "${address}", add: ["ok.example", "not a host"] });
		`)) as { error: string };
		assert.match(result.error, /"not a host" is no host name/);
		const now = (await script(
			`return await tools.pi__public_address__address__config({ address: "${address}" });`,
		)) as { hosts: string[] };
		assert.ok(!now.hosts.includes("ok.example"));
	});
});
