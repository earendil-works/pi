// The sign-ins of the `mcp.json` files' servers by URL, on the server (`McpFileCredentials`, server code of this plugin
// only, and `McpFileAuth`, which a session's worker holds). A sign-in is its MCP files thing's, in its Secrets, by the
// server's key (`serverKey`: the alias and the address, and the machine for a loopback address): the store
// (`McpFilesStore`'s sign-ins) selects it, this object is its one writer, its writes one at a time. Keeping a person's
// finished sign-in (`keep`, after the files kind checked their Edit) adopts the attempt and puts its OAuth state into
// Secrets; then, under a context no caller cancels, notes the token as pending and selects it under the key the
// credential's own target gives (what the flow signed in for, never the caller's word). A sign-in again or a sign-out
// retires the one before. Retired tokens, and pending ones a keep left unselected, leave Secrets as best they can at
// the next write (a failure is reported; the next one tries again); at activation every secret of a files thing with
// sign-ins but its selected ones leaves (`Secrets.keepOnly`), also one whose pending note a crash lost. The one gap
// left: a crash between the put and the pending note of a files thing's first keep (no sign-ins document yet) strands
// that secret until the MCP files thing goes.
//
// Tokens for a worker: one OAuth store per sign-in (`SecretOAuthStore`, refreshes taking turns), and one auth provider
// per machine asking (pi-mcp's `createMcpAuthProvider`), whose refreshes go through that machine's fetch
// (`machineFetch`: the machine's host reached through the keeper at each request), before a token runs out and after a
// 401 alike, so the refresh token never leaves the server. Those requests, the token requests among them, leave from
// the location's machine (pi-env's `http` mode on a remote one): TLS ends there, so that machine handles the access and
// refresh tokens in transit. A sign-in keyed by a public address is shared by every machine a session reaches it from.
// A provider no refresh renews answers that a person must sign in. Each sign-in's last challenge (a 401's
// `WWW-Authenticate`) is kept for the next sign-in there (its resource metadata and scope), the last 64 per MCP files
// thing. What is kept in memory follows the store: another token for a key starts it over.
//
// `McpFileAuth` answers a session's own worker only, for an MCP files thing its agents read and a machine they work on
// in the session (the machine rule, `machineAvailable`), checked at each call.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type FacetHost,
	forbidden,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	reportError,
	type Static,
	str,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	callerOfPrincipal,
	createMcpAuthProvider,
	givesTo,
	type McpAuthProvider,
	McpOAuthAuthorizationRequiredError,
	mcpNamespace,
	parseWwwAuthenticate,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import { MachineConnections, MachineRules, machineFetch } from "@earendil-works/pi-roam/v1/server/environments";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { McpServerKey, McpUrl } from "./contract.ts";
import { type FileCredential, PI_CLIENT, SecretOAuthStore, targetKey } from "./credential.ts";
import { FileToken, McpFileAuth, SIGN_IN } from "./file-auth.ts";
import { McpFilesId } from "./files-kind.ts";
import { McpFilesStore } from "./files-store.ts";
import { MCP_FILES_FLOW, ownWorker, serverKey } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";

/** A file server's sign-in as server code names it: its MCP files thing, key, address, and where it is reached from. */
const FileServerAt = obj({
	files: McpFilesId,
	key: McpServerKey,
	url: McpUrl,
	machine: MachineId,
	workspace: WorkspaceId,
});

/** A file server's sign-in as server code names it (see `FileServerAt`). */
type FileServerAt = Static<typeof FileServerAt>;

/** A challenge as kept: where the server's resource metadata is, its scope and its error (each `""`: none). */
export const KeptChallenge = obj({ resourceMetadataUrl: str(), scope: str(), error: str() });

/** The file servers' sign-ins on the server (see the file's head). */
export const McpFileCredentials = mcpPlugin.local("file-credentials", {
	version: 1,
	params: {},
	members: {
		/** The access token of server `key` of `files`, refreshed through `machine`'s fetch when it runs out. */
		token: method(FileServerAt, FileToken),
		/** After a 401 with `token` (`""`: none) and `challenge`: a refreshed token, or that a person must sign in. */
		unauthorized: method(obj({ at: FileServerAt, token: str(), challenge: str() }), FileToken),
		/** Server `key` of `files`'s last challenge, for a sign-in. */
		challenge: method(obj({ files: McpFilesId, key: McpServerKey }), KeptChallenge),
		/** Adopts `person`'s finished sign-in `attempt` for `files` and selects it under its target's key. */
		keep: method(obj({ files: McpFilesId, person: PersonId, attempt: AttemptId })),
		/** Drops the sign-in of server `key` of `files`. Safe to repeat. */
		drop: method(obj({ files: McpFilesId, key: McpServerKey })),
	},
});

/** A sign-in in memory: its Secrets token, its OAuth store and a provider per machine. */
type Kept = {
	readonly token: string;
	readonly store: SecretOAuthStore;
	readonly providers: Map<MachineId, McpAuthProvider>;
};

/** How many servers' last challenges are kept per MCP files thing. */
const CHALLENGES = 64;

/** Serves `McpFileCredentials` and `McpFileAuth` on `host`. */
export function serveFileCredentials(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(McpFileCredentials, (_params, self) => {
		const store = self.get(McpFilesStore, {});
		const secrets = self.get(Secrets, {});
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		/** By MCP files thing, then key: what is kept in memory of each sign-in, and each server's last challenge. */
		const kept = new Map<McpFilesId, Map<McpServerKey, Kept>>();
		const challenges = new Map<McpFilesId, Map<McpServerKey, string>>();
		/** The writes, one at a time: a pending token is never another write's, under way, when one cleans up. */
		let turn: Promise<unknown> = Promise.resolve();
		const serially = <T>(write: () => Promise<T>): Promise<T> => {
			const run = turn.then(write, write);
			turn = run.catch(() => undefined);
			return run;
		};
		/** The retired and pending tokens of `files` out of Secrets and off the store's lists, as best it can. */
		const cleanUp = async (files: McpFilesId, context: Context) => {
			try {
				const stored = await store.signIns.get(files, context);
				const stale = [...(stored?.retired ?? []), ...(stored?.pending ?? [])];
				if (stale.length === 0) return;
				for (const token of stale) await secrets.remove({ thing: files, token }, context);
				await store.forget({ thing: files, tokens: stale }, context);
			} catch (error) {
				// The write stands; the next write or activation removes them.
				reportError(`mcp: stale secrets of ${files} stay for now`, error, context);
			}
		};
		// At activation every secret of a files thing but its selected ones leaves Secrets (`keepOnly`): also one a keep put
		// whose pending note a crash lost.
		self.open(
			async (ctx) => {
				for (const files of await store.withSignIns({}, ctx)) {
					try {
						const stored = await store.signIns.get(files, ctx);
						const selected = Object.values(stored?.signIns ?? {}).map(({ token }) => token);
						await secrets.keepOnly({ thing: files, tokens: selected }, ctx);
						const stale = [...(stored?.retired ?? []), ...(stored?.pending ?? [])];
						if (stale.length > 0) await store.forget({ thing: files, tokens: stale }, ctx);
					} catch (error) {
						reportError(`mcp: stale secrets of ${files} stay for now`, error, ctx);
					}
				}
			},
			() => {},
		);
		/** The provider of server `key` of `files` for `machine`; `undefined` while no sign-in is selected. */
		const providerOf = async ({ files, key, url, machine, workspace }: FileServerAt, ctx: Ctx<PiRoamPrincipal>) => {
			const token = (await store.signIns.get(files, ctx))?.signIns[key]?.token;
			if (token === undefined) {
				forgetKept(files, key);
				return undefined;
			}
			const byKey = kept.get(files) ?? new Map<McpServerKey, Kept>();
			kept.set(files, byKey);
			let entry = byKey.get(key);
			if (entry?.token !== token) {
				entry = {
					token,
					// Under a context of its own: a refresh the asking call's end interrupts still saves its tokens.
					store: new SecretOAuthStore(secrets, files, token, BACKGROUND_CONTEXT),
					providers: new Map(),
				};
				byKey.set(key, entry);
			}
			let provider = entry.providers.get(machine);
			if (provider === undefined) {
				provider = createMcpAuthProvider({
					serverUrl: url,
					store: entry.store,
					settings: () => ({}),
					...PI_CLIENT,
					fetch: machineFetch(things, () => keep.value, workspace, machine),
					onChallenge: () => {},
				});
				entry.providers.set(machine, provider);
			}
			return provider;
		};
		/** Forgets the sign-in in memory of server `key` of `files` (none selected now). */
		const forgetKept = (files: McpFilesId, key: McpServerKey) => {
			kept.get(files)?.delete(key);
			if (kept.get(files)?.size === 0) kept.delete(files);
		};
		/** Forgets what is kept in memory of server `key` of `files` (its sign-in replaced or dropped). */
		const forget = (files: McpFilesId, key: McpServerKey) => {
			forgetKept(files, key);
			challenges.get(files)?.delete(key);
			if (challenges.get(files)?.size === 0) challenges.delete(files);
		};
		/** Keeps `challenge` as server `key` of `files`'s last, the oldest let go past `CHALLENGES` per MCP files thing. */
		const remember = (files: McpFilesId, key: McpServerKey, challenge: string) => {
			const byKey = challenges.get(files) ?? new Map<McpServerKey, string>();
			challenges.set(files, byKey);
			byKey.delete(key);
			byKey.set(key, challenge);
			// The addresses are the worker's word: a bound keeps memory from growing with every address it names.
			if (byKey.size > CHALLENGES) byKey.delete(byKey.keys().next().value!);
		};
		return {
			token: async (at, ctx) => {
				const token = await (await providerOf(at, ctx))?.token();
				return token === undefined ? SIGN_IN : { kind: "token", token };
			},
			unauthorized: async ({ at, token, challenge }, ctx) => {
				if (challenge !== "") remember(at.files, at.key, challenge);
				const provider = await providerOf(at, ctx);
				if (provider === undefined) return SIGN_IN;
				const response = new Response(null, {
					status: 401,
					headers: challenge === "" ? {} : { "www-authenticate": challenge },
				});
				try {
					await provider.onUnauthorized?.({
						response,
						serverUrl: new URL(at.url),
						fetch: machineFetch(things, () => keep.value, at.workspace, at.machine),
						...(token === "" ? {} : { token }),
					});
				} catch (error) {
					if (error instanceof McpOAuthAuthorizationRequiredError) return SIGN_IN;
					throw error;
				}
				const renewed = await provider.token();
				return renewed === undefined ? SIGN_IN : { kind: "token", token: renewed };
			},
			challenge: async ({ files, key }) => keptChallenge(challenges.get(files)?.get(key) ?? ""),
			keep: ({ files, person, attempt }, ctx) =>
				serially(async () => {
					await cleanUp(files, ctx);
					const { token, metadata: key } = await saveSignInCredential(
						{ person, attempt, flow: MCP_FILES_FLOW, thing: files, binding: "thing" },
						(credential) => {
							// Only the MCP files flow answers this value: its target is the one its start named.
							const { target, state } = credential as FileCredential;
							return { value: state, metadata: targetKey(target) };
						},
						ctx,
					);
					// From here no caller's end stops it: a token put into Secrets is noted, then selected.
					await store.addPending({ thing: files, token }, BACKGROUND_CONTEXT);
					await store.setSignIn({ thing: files, key, token, revision: uuidv7() }, BACKGROUND_CONTEXT);
					forget(files, key);
					await cleanUp(files, BACKGROUND_CONTEXT);
					return null;
				}),
			drop: ({ files, key }, ctx) =>
				serially(async () => {
					await store.dropSignIn({ thing: files, key }, ctx);
					forget(files, key);
					await cleanUp(files, ctx);
					return null;
				}),
		};
	});
	host.serve(
		McpFileAuth,
		({ session }, principal, _admitted, self) => {
			// A session's workspace has its session's id.
			const workspace = session as string as WorkspaceId;
			const credentials = self.get(McpFileCredentials, {});
			// Admitted only for the session's own worker (`ownWorker`): its agents.
			const caller = callerOfPrincipal(principal);
			const answers = givesTo(self, workspace, caller);
			/** The file server the worker names, refused unless the agents read its MCP files thing and work on its machine. */
			const checked = async ({ files, alias, url, machine }: Asked, ctx: Ctx): Promise<FileServerAt> => {
				const rules = await ctx.registry(MachineRules);
				const given = answers.value;
				const read = Object.hasOwn(given, files) ? given[files]?.ticks.includes("read") === true : false;
				if (!read) throw forbidden(`mcp: the agents don't read ${files} here`);
				if (rules.value.decideIn({ given, machine, caller }).kind !== "use") {
					throw forbidden(`mcp: the agents don't work on machine ${machine} here`);
				}
				return { files, key: serverKey(mcpNamespace(alias), url, machine), url, machine, workspace };
			};
			return {
				token: async (asked, ctx) => credentials.token(await checked(asked, ctx), ctx),
				unauthorized: async ({ token, challenge, ...asked }, ctx) =>
					credentials.unauthorized({ at: await checked(asked, ctx), token, challenge }, ctx),
			};
		},
		{ admit: ownWorker },
	);
}

/** A file server as the worker asks for it. */
type Asked = { readonly files: McpFilesId; readonly alias: string; readonly url: string; readonly machine: MachineId };

/** `header`, a `WWW-Authenticate`, as the challenge a sign-in reads (`""` where it says nothing). */
function keptChallenge(header: string): Static<typeof KeptChallenge> {
	const { resourceMetadataUrl, scope, error } = parseWwwAuthenticate(header);
	return { resourceMetadataUrl: resourceMetadataUrl?.href ?? "", scope: scope ?? "", error: error ?? "" };
}
