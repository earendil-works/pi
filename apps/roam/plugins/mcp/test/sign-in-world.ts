// The MCP servers' sign-in tests' world: the MCP server kind beside the things, secrets, environments and Auth plugins
// on a kind server (`signInWorld`), a fake MCP server with its own OAuth authorization server, and what a case does
// there: makes a server, signs a person in at one, reads what the store and Secrets keep of it.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type PiRoamPrincipal,
	type PluginFacet,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { Attempt, AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, ServerRuntime, ThingRecords } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	builtInPlugin,
	ids,
	type KindServer,
	kindServer,
	pluginFacet,
	serveConfigFiles,
	standInConfig,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { Person } from "../../../test/things/kind-server.ts";
import { type McpServerId, type McpServerInput, McpServerKind, type McpStatus } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { McpStore } from "../store.ts";
import { browse, oauthMcp } from "./oauth-server.ts";

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** A case's world (see the file's head). */
export type SignInWorld = Awaited<ReturnType<typeof signInWorld>>;

/** Starts a world; `close` ends it. */
export async function signInWorld() {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-sign-in-")));
	let k: KindServer<typeof McpServerKind>;
	const runtime: PluginFacet<PiRoamPrincipal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			// This Pi's mcp.json, absent (`standInConfig`): `McpStore` fences its keeper's writes by it.
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, Secrets the data directory, the connection the home.
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						dataDir: dir,
						stateDir: dir,
						home: dir,
						// Read when used: server code holding a thing holds it through this host's root.
						get host() {
							return k.host;
						},
					}) as unknown as ServerRuntime,
			});
		}),
	};
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpServerKind, context, [
		runtime,
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
		// The sign-ins and their flows.
		await pluginFacet(builtInPlugin("auth"), "server", context),
	]);
	const vault = await k.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
	vault.release();
	const fake = await oauthMcp();

	/** Makes an MCP server named "Fake" reached through `transport` (the fake's address by default), as `person`. */
	const makeAs = (
		person: Person,
		transport: McpServerInput["transport"] = { kind: "http", url: fake.url },
		clientSecret?: string,
	): Promise<McpServerId> =>
		// The make made a thing of the MCP server kind.
		k.things.make(
			{
				kind: McpServerKind.name,
				name: "Fake",
				workspace: k.pi,
				input: { transport, ...(clientSecret === undefined ? {} : { clientSecretHandle: clientSecret }) },
				by: { kind: "person", person: person.person },
			},
			context,
		) as Promise<McpServerId>;

	/**
	 * How `person`'s sign-in at `server` ended up: started through the server (Edit), once its status settled (its first
	 * connect over, a 401's challenge seen); `complete` finishes it once the address to open shows.
	 */
	const signInAs = async (
		person: Person,
		server: McpServerId,
		complete: (authorization: string, attempt: Attempt) => Promise<void>,
	): Promise<Attempt> => {
		const sign = await k.host.get(CredentialSignIns, { person: person.person }, context);
		try {
			await k.holding(person, k.pi, server, async (ref, ctx) => {
				const edit = withTicks(ref, "edit")!;
				await until(edit.status, (status) => status.kind !== "connecting", within("the first connect", ctx));
				await edit.startSignIn({ method: "oauth" }, ctx);
			});
			const asking = await until(
				sign.attempt,
				(attempt) => attempt?.status === "ended" || (attempt?.status === "working" && attempt.prompt !== null),
				within("the address to open", context),
			);
			if (asking?.status === "working") {
				const opened = asking.notices.find((notice) => notice.type === "auth_url");
				assert.ok(opened?.type === "auth_url", "the address to open shows before the question");
				await complete(opened.url, asking);
			}
			const ended = await until(
				sign.attempt,
				(attempt) => attempt?.status === "done" || attempt?.status === "ended",
				within("the sign-in's end", context),
			);
			assert.ok(ended !== null);
			return ended;
		} finally {
			sign.release();
		}
	};

	return {
		k,
		fake,
		makeAs,
		signInAs,
		/** Signs `person` in at `server` while held, the browser returning: the finished attempt. */
		signedIn: async (person: Person, server: McpServerId): Promise<AttemptId> => {
			const attempt = await signInAs(person, server, returning);
			assert.equal(attempt.status, "done", JSON.stringify(attempt));
			return attempt.attempt;
		},
		/** Server `server`'s stored sign-in token (`""`: none) and its OAuth state in Secrets (`undefined`: none). */
		stored: async (server: McpServerId) => {
			const store = await k.host.get(McpStore, {}, context);
			const secrets = await k.host.get(Secrets, {}, context);
			try {
				const token = (await store.servers.get(server, context))?.token ?? "";
				const state =
					token === ""
						? undefined
						: await withSecret(
								secrets,
								{ thing: server, token },
								(bytes) =>
									JSON.parse(new TextDecoder().decode(bytes)) as { tokens?: { refresh_token?: string } },
								context,
							);
				return { token, state };
			} finally {
				store.release();
				secrets.release();
			}
		},
		/** Whether Secrets still has `token` of `server`. */
		inSecrets: async (server: McpServerId, token: string): Promise<boolean> => {
			const secrets = await k.host.get(Secrets, {}, context);
			try {
				return await secrets.get({ thing: server, token }, context).then(
					() => true,
					() => false,
				);
			} finally {
				secrets.release();
			}
		},
		/** The Secrets tokens bound to `server`. */
		bound: async (server: McpServerId): Promise<string[]> => {
			const records = await k.host.get(ThingRecords, {}, context);
			try {
				const page = await records.records.ofThing.page({ owner: SECRETS_OWNER, thing: server }, 50, context);
				return page.items.map(({ token }) => token);
			} finally {
				records.release();
			}
		},
		close: async () => {
			try {
				await k.close();
			} finally {
				await fake.close();
				await rm(dir, { recursive: true, force: true });
			}
		},
	};
}

/** Whether a status is `kind`. */
export const is =
	(kind: McpStatus["kind"]) =>
	(status: McpStatus): boolean =>
		status.kind === kind;

/** The message key of the problem `status` holds. */
export function problemKey(status: McpStatus): string | undefined {
	return status.kind === "connected" ? undefined : status.problem?.message.key;
}

/** The browser returns to Pi's loopback address (the browser on Pi's machine). */
export async function returning(authorization: string): Promise<void> {
	await fetch(await browse(authorization));
}

/** The message key `promise` was refused with. */
export async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "admitted";
	} catch (error) {
		if (!isChordError(error)) throw error;
		// The refusal's details are the plugin's own: `{ message }`.
		return (error.details as { message?: { key?: string } } | undefined)?.message?.key ?? error.code;
	}
}
