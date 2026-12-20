// This Pi's public addresses (`PublicAddresses`, `public-address-object.ts`, target §10) as a relay that is no Radius
// and a host name contribute them (test plugins): an invite link starts at the relay's join URL with its token in the
// path, and the page's `PublicOrigin` answers the relay's origin as `origin` and `relay`; a host name's alone starts
// the link at its own invite page, the token after `#`, and is `origin` and `host`; with both, the relay's ranks first
// and the host name stays `host`; with none contributed, or one withdrawn (`null`), the link is the base's invite path with the
// token after `#` and the origins `null`. A second contribution of a kind is reported, the first kept.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	INVITE_PATH,
	type P4Principal,
	type PluginFacet,
	PublicOrigin,
	type Source,
	until,
	Workspace,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import { type PublicAddress, PublicAddresses } from "@earendil-works/p4/v1/server";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.relay") };

const RELAYED: PublicAddress = { kind: "relay", origin: "https://pi.relay.test", joinUrl: "https://relay.test/j/abc" };

const HOSTED: PublicAddress = { kind: "host", origin: "https://pi.example.test" };

let w: World | undefined;

afterEach(() => w?.close(context));

/** A plugin named `name` contributing a public address, `initial` at first (`set` changes or withdraws it). */
function contributor(
	name: string,
	initial: PublicAddress | null,
): { plugin: PluginFacet<P4Principal>; set(value: PublicAddress | null): void } {
	let writable: Writable<PublicAddress | null> | undefined;
	const plugin: PluginFacet<P4Principal> = {
		name,
		facet: defineFacet((host) =>
			contribute(host, `${name}.addresses`, (self) => {
				writable = self.writable<PublicAddress | null>(initial);
				self.contribute(PublicAddresses, writable);
			}),
		),
	};
	return { plugin, set: (value) => writable!.set(value) };
}

/** Pi's id and its first person, an Admin there. */
async function admin(): Promise<{ pi: WorkspaceId; principal: P4Principal }> {
	const store = await w!.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const person = await store.createPerson({ name: "Anna", madeBy: BY }, context);
	await store.setRole(
		{ workspace: pi, party: { kind: "person", person }, role: "admin", source: BY, by: BY },
		context,
	);
	return { pi, principal: { kind: "person", person, name: "Anna" } };
}

/** An invite link to `pi` as `principal` makes it. */
function invite(pi: WorkspaceId, principal: P4Principal): Promise<string> {
	return w!.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace: pi });
			await until(ref.state, () => ref.invite !== undefined, within("Share", ctx));
			return (await ref.invite!({ role: "viewer" }, ctx)).url;
		},
		context,
		{ principal },
	);
}

/** `PublicOrigin`'s `member` as `principal` reads it, once it passes `done`. */
function originUntil(
	principal: P4Principal,
	done: (origin: string | null) => boolean,
	member: "origin" | "relay" | "host" = "origin",
): Promise<string | null> {
	return w!.host.root(
		async (ctx) => until((await ctx.get(PublicOrigin, {}))[member], done, within(`the public ${member}`, ctx)),
		context,
		{ principal },
	);
}

describe("the public addresses", () => {
	it("start an invite link at the join URL, its token in the path, and give the page the origin", async () => {
		const contributed = contributor("test-relay", RELAYED);
		w = await world(context, [contributed.plugin]);
		const { pi, principal } = await admin();
		const url = await invite(pi, principal);
		const join = "https://relay.test/j/abc";
		assert.ok(url.startsWith(`${join}/`), url);
		assert.match(url.slice(join.length + 1), /^[0-9a-f-]{36}\.[\w-]+$/, "the token in the path");
		assert.equal(await originUntil(principal, () => true, "host"), null, "no host name");
		assert.equal(await originUntil(principal, () => true, "relay"), RELAYED.origin, "the relay's");
		assert.equal(await originUntil(principal, () => true), RELAYED.origin);
		contributed.set(null);
		assert.equal(await originUntil(principal, (origin) => origin === null), null, "withdrawn: no origin");
		assert.ok((await invite(pi, principal)).startsWith(`${INVITE_PATH}#`), "withdrawn: the base's invite path");
	});

	it("start an invite link at a host name's own invite page, the token after #, its origin both origins", async () => {
		w = await world(context, [contributor("test-host", HOSTED).plugin]);
		const { pi, principal } = await admin();
		assert.ok((await invite(pi, principal)).startsWith(`${HOSTED.origin}${INVITE_PATH}#`));
		assert.equal(await originUntil(principal, () => true), HOSTED.origin);
		assert.equal(await originUntil(principal, () => true, "host"), HOSTED.origin);
	});

	it("rank a relay's before a host name's, whichever plugin comes first, and fall back to the host name", async () => {
		const relayed = contributor("test-relay", RELAYED);
		w = await world(context, [contributor("test-host", HOSTED).plugin, relayed.plugin]);
		const { pi, principal } = await admin();
		assert.ok((await invite(pi, principal)).startsWith("https://relay.test/j/abc/"), "the relay's link");
		assert.equal(await originUntil(principal, () => true), RELAYED.origin);
		assert.equal(await originUntil(principal, () => true, "host"), HOSTED.origin, "the host name kept");
		relayed.set(null);
		assert.equal(await originUntil(principal, (origin) => origin === HOSTED.origin), HOSTED.origin);
		assert.ok((await invite(pi, principal)).startsWith(`${HOSTED.origin}${INVITE_PATH}#`), "the host name's link");
	});

	it("are none without a contribution: the base's invite path, the token after #, and no origin", async () => {
		w = await world(context);
		const { pi, principal } = await admin();
		assert.ok((await invite(pi, principal)).startsWith(`${INVITE_PATH}#`));
		assert.equal(await originUntil(principal, () => true), null);
		assert.equal(await originUntil(principal, () => true, "host"), null);
	});

	it("are one contribution's of each kind: a second is reported and the first kept", async () => {
		w = await world(context, [
			contributor("test-relay-a", RELAYED).plugin,
			contributor("test-relay-b", { ...RELAYED, origin: "https://b.test" }).plugin,
		]);
		const { principal } = await admin();
		assert.equal(await originUntil(principal, () => true), RELAYED.origin);
		assert.ok(
			w.errors.some((error) => error.kind === "registry_conflict"),
			"the second contribution reported",
		);
	});
});
