// The ssh plugin's store (`store.ts`): a store version 1 wrote opens with version 2, each host read as version 2
// stores it (Pi's key and the machine's own moved out of the address into the sign-in, tokens and pins kept), so a
// Pi that made SSH hosts before the sign-in rework keeps them working.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	keyed,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	type Static,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { SshHost, SshHostId } from "../contract.ts";
import { sshPlugin } from "../plugin.ts";
import { SshStore, StoredV1, serveStore } from "../store.ts";

/** Version 1 of the hosts' document, as version 1 declared it. */
const HostsV1 = sshPlugin.document("hosts", {
	schema: StoredV1,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({
		address: { host: "", key: { kind: "system" as const } },
		hostKeys: [],
		token: "",
		publicKey: "",
		revision: 0,
		retired: [],
	}),
	checkpointWhen: () => true,
});

/** Version 1's store, of the store's own name, writing a host as version 1 did. */
const OldStore = sshPlugin.local("store", {
	version: 1,
	params: {},
	members: { hosts: keyed(StoredV1), set: method(obj({ thing: SshHostId, host: StoredV1 })) },
});

/** Version 1's store facet. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const hosts = self.document(HostsV1);
		return {
			hosts,
			set: async ({ thing, host: value }, ctx) => {
				await hosts.change(thing, (draft) => Object.assign(draft, value), ctx);
				return null;
			},
		};
	});
});

/** A host with Pi's key, as version 1 stored it. */
const MANAGED: Static<typeof StoredV1> = {
	address: { host: "localhost", user: "anna", key: { kind: "managed" } },
	hostKeys: ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ"],
	token: "token-1",
	publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJYvTzDFWJ2bCvBMaxBVtOHDRKLsB4q5IOiaPjEr8jcB pi-roam-ssh-x",
	revision: 3,
	retired: [{ token: "token-0", publicKey: "ssh-ed25519 AAAA pi-roam-ssh-old" }],
};

/** A host with the machine's own setup, as version 1 stored it. */
const SYSTEM: Static<typeof StoredV1> = {
	address: { host: "box", port: 2222, key: { kind: "system", identityFile: "/keys/id" } },
	hostKeys: [],
	token: "",
	publicKey: "",
	revision: 1,
	retired: [],
};

let path: string;

beforeEach(async () => {
	path = join(await mkdtemp(join(tmpdir(), "pi-roam-ssh-store-")), "store.db");
});

afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));

describe("an old store", () => {
	it("opens with version 2: each host's key moved into its sign-in, tokens, pins and revision kept", async () => {
		const managed = ids.thing("managed", SshHost);
		const system = ids.thing("system", SshHost);
		await on(oldFacet, async (host) => {
			const old = await host.get(OldStore, {}, context);
			await old.set({ thing: managed, host: MANAGED }, context);
			await old.set({ thing: system, host: SYSTEM }, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(SshStore, {}, context);
				assert.deepEqual(
					await store.hosts.get(managed, context),
					{
						address: { host: "localhost", user: "anna" },
						hostKeys: MANAGED.hostKeys,
						signIn: { kind: "managed", token: "token-1", publicKey: MANAGED.publicKey },
						revision: 3,
						retired: MANAGED.retired,
					},
					"Pi's key moved into the sign-in",
				);
				assert.deepEqual(await store.hosts.get(system, context), {
					address: { host: "box", port: 2222 },
					hostKeys: [],
					signIn: { kind: "system", identityFile: "/keys/id" },
					revision: 1,
					retired: [],
				});
			},
		);
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: sshPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
