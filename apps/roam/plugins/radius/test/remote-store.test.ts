// Remote access's stored switch, registration and name (`Remote`, `remote.ts`) across its versions: a store version 1
// wrote (a registration without the Pi's addresses at Radius) reads with the registration kept and its addresses not
// named yet, so the next connect names them; one version 1 or 2 wrote reads with no name given (the device's stands).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	nul,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { radiusPlugin } from "../plugin.ts";
import { Remote } from "../remote.ts";

/** Version 1's document, as it was declared. */
const RemoteV1 = radiusPlugin.document("remote", {
	schema: obj({
		on: bool(),
		registration: union([obj({ server: str(), gateway: str(), organization: str(), principal: str() }), nul()]),
	}),
	version: 1,
	initial: () => ({ on: false, registration: null }),
	persist: true,
	checkpointWhen: () => true,
});

/** Version 2's document, as it was declared. */
const RemoteV2 = radiusPlugin.document("remote", {
	schema: obj({
		on: bool(),
		registration: union([
			obj({
				server: str(),
				gateway: str(),
				organization: str(),
				principal: str(),
				addresses: union([obj({ origin: str(), joinUrl: str() }), nul()]),
			}),
			nul(),
		]),
	}),
	version: 2,
	migrate: (old) => {
		const { on, registration } = old as { on: boolean; registration: typeof REGISTRATION | null };
		return { on, registration: registration === null ? null : { ...registration, addresses: null } };
	},
	initial: () => ({ on: false, registration: null }),
	persist: true,
	checkpointWhen: () => true,
});

/** An object of the remote object's name, writing version 1's value. */
const WriterV1 = radiusPlugin.local("remote", {
	version: 1,
	params: {},
	members: { write: method(RemoteV1.schema) },
});

/** An object of the remote object's name, writing version 2's value. */
const WriterV2 = radiusPlugin.local("remote", {
	version: 1,
	params: {},
	members: { write: method(RemoteV2.schema) },
});

/** An object of the remote object's name, reading the current value. */
const Reader = radiusPlugin.local("remote", {
	version: 2,
	params: {},
	members: { read: method(obj({}), Remote.schema) },
});

/** A facet reading the current value. */
const reader = defineFacet((host) => {
	host.serve(Reader, (_params, self) => {
		const remote = self.document(Remote);
		return { read: async () => remote.value };
	});
});

const REGISTRATION = {
	server: "0190b2a4-5c3e-7d1f-8a2b-3c4d5e6f7a8b",
	gateway: "https://radius.earendil.com",
	organization: "org-1",
	principal: "principal-1",
};

describe("the stored remote access", () => {
	it("reads version 1's registration with its addresses not named yet", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-radius-remote-store-"));
		const path = join(dir, "store.db");
		try {
			const old = defineFacet((host) => {
				host.serve(WriterV1, (_params, self) => {
					const remote = self.document(RemoteV1);
					return {
						write: async (value, ctx) => {
							await remote.change((draft) => Object.assign(draft, value), ctx);
							return null;
						},
					};
				});
			});
			await onStore(path, old, async (host) => {
				await (await host.get(WriterV1, {}, context)).write({ on: true, registration: REGISTRATION }, context);
			});
			await onStore(path, reader, async (host) => {
				assert.deepEqual(await (await host.get(Reader, {}, context)).read({}, context), {
					on: true,
					registration: { ...REGISTRATION, addresses: null },
					name: null,
				});
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("reads version 2's registration with no name given", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-radius-remote-store-"));
		const path = join(dir, "store.db");
		const registration = {
			...REGISTRATION,
			addresses: { origin: "https://pi.example", joinUrl: "https://j.example" },
		};
		try {
			const old = defineFacet((host) => {
				host.serve(WriterV2, (_params, self) => {
					const remote = self.document(RemoteV2);
					return {
						write: async (value, ctx) => {
							await remote.change((draft) => Object.assign(draft, value), ctx);
							return null;
						},
					};
				});
			});
			await onStore(path, old, async (host) => {
				await (await host.get(WriterV2, {}, context)).write({ on: true, registration }, context);
			});
			await onStore(path, reader, async (host) => {
				assert.deepEqual(await (await host.get(Reader, {}, context)).read({}, context), {
					on: true,
					registration,
					name: null,
				});
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A host on the store file at `path` with `facet` loaded as the Radius plugin, for `work`; closed after it. */
async function onStore(
	path: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: radiusPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
