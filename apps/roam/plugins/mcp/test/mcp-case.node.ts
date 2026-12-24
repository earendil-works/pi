// What the MCP component tests do in the test process: how the fake MCP server answers (`mcp-service.ts`), a sign-in
// there finished as a person's browser finishes one, a reconnect, and what a session's worker reports of its file
// servers. The report comes through the worker's own contract (`McpFileReport`) over a link of a worker's, on the real
// server, but from no real worker: the cases need reports no `mcp.json` brings about at will (20 servers, one changed at
// a time; a server stopping while its sheet is open). A real worker's report on a page: `files-page.test.ts`.

import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { caseServer, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { type McpServerId, McpServerKind, type McpTransport } from "../contract.ts";
import { type FileStatus, McpFileReport } from "../file-status.ts";
import { type McpFilesId, McpFilesKind } from "../files-kind.ts";
import { McpStore } from "../store.ts";
import type { FakeTool } from "./fake-tools.ts";
import { atCaseEnd, fakeMcp } from "./mcp-service.ts";
import { browse, type RegisteredApp } from "./oauth-server.ts";

/** The fake MCP server's address. */
export async function mcpUrl(): Promise<string> {
	return (await fakeMcp()).url;
}

/** Sets how the fake MCP server answers from now on; what is left out stays. */
export async function mcpAnswers(how: {
	/** Without a sign-in too. */
	readonly open?: boolean;
	/** This status to whoever is let in; 0: answers again. */
	readonly fail?: number;
	readonly tools?: readonly FakeTool[];
	/** Only this app, registered beforehand, signs in. */
	readonly app?: RegisteredApp;
}): Promise<void> {
	const fake = await fakeMcp();
	if (how.open !== undefined) fake.open(how.open);
	if (how.fail !== undefined) fake.fail(how.fail);
	if (how.tools !== undefined) fake.list(how.tools);
	if (how.app !== undefined) fake.takes(how.app);
}

/** The fake MCP server's sign-ins run out: whoever is signed in has to renew theirs. */
export async function mcpExpires(): Promise<void> {
	(await fakeMcp()).expire();
}

/** What Pi keeps of `thing`: how it is reached, and its own app's secret as Secrets has it (`null`: none). */
export async function kept(
	thing: McpServerId,
): Promise<{ readonly transport: McpTransport | null; readonly secret: string | null }> {
	const { host } = caseServer();
	return host.root(async (ctx) => {
		const { transport, clientSecretToken: token } = (await (await ctx.get(McpStore, {})).servers.get(thing, ctx))!;
		if (token === "") return { transport, secret: null };
		const secret = await withSecret(
			await ctx.get(Secrets, {}),
			{ thing, token },
			(bytes) => new TextDecoder().decode(bytes),
			ctx,
		);
		return { transport, secret };
	}, context);
}

let letGo: (() => void) | undefined;

/** Holds back what the fake MCP server is asked by whoever is let in, until `on` is false. */
export async function mcpWaits(on: boolean): Promise<void> {
	letGo?.();
	letGo = undefined;
	if (!on) return;
	letGo = (await fakeMcp()).stall();
	atCaseEnd(() => mcpWaits(false));
}

/** Runs `act` as the machine's owner, on another host of theirs than the page. */
const asOwner = async <T>(act: Parameters<ReturnType<typeof caseServer>["host"]["root"]>[0]): Promise<T> =>
	caseServer().host.root(act, context, { principal: await owner(caseServer(), context) }) as Promise<T>;

/** Has MCP server `thing` in `workspace` connect again, as another page of its Editor's does. */
export async function reconnected(workspace: WorkspaceId, thing: McpServerId): Promise<void> {
	await asOwner(async (ctx) =>
		withTicks(await ctx.get(McpServerKind.contract, { workspace, thing }), "edit")!.reconnect(ctx),
	);
}

/** Signs `person` in at the fake MCP server for MCP server `thing` in `workspace`, which keeps the sign-in. */
export async function signedIn(person: PersonId, workspace: WorkspaceId, thing: McpServerId): Promise<void> {
	const { host } = caseServer();
	await host.root(
		async (ctx) => {
			const edit = withTicks(await ctx.get(McpServerKind.contract, { workspace, thing }), "edit")!;
			await edit.startSignIn({ method: "oauth" }, ctx);
			await edit.signIn({ attempt: await finished(person) }, ctx);
		},
		context,
		{ principal: { kind: "person", person } as PiRoamPrincipal },
	);
}

/**
 * Signs `person` in for the server a file names `alias`, at the fake MCP server as reached from `machine`, which MCP
 * files `thing` in `workspace` keep.
 */
export async function signedInForFile(
	person: PersonId,
	at: { readonly workspace: WorkspaceId; readonly thing: McpFilesId; readonly machine: MachineId },
	alias: string,
): Promise<void> {
	const { workspace, thing, machine } = at;
	const url = await mcpUrl();
	await caseServer().host.root(
		async (ctx) => {
			const edit = withTicks(await ctx.get(McpFilesKind.contract, { workspace, thing }), "edit")!;
			await edit.startSignIn({ method: "oauth", alias, url, machine }, ctx);
			await edit.signIn({ attempt: await finished(person) }, ctx);
		},
		context,
		{ principal: { kind: "person", person } as PiRoamPrincipal },
	);
}

/** `person`'s sign-in under way, once their browser went where it says and came back: its attempt. */
async function finished(person: PersonId): Promise<AttemptId> {
	const sign = await caseServer().host.get(CredentialSignIns, { person }, context);
	try {
		const asking = await until(
			sign.attempt,
			(attempt) => attempt?.notices.some((notice) => notice.type === "auth_url") === true,
			within("the address to open", context),
		);
		const opened = asking!.notices.find((notice) => notice.type === "auth_url");
		if (opened?.type === "auth_url") await fetch(await browse(opened.url));
		const ended = await until(
			sign.attempt,
			(attempt) => attempt?.status === "done" || attempt?.status === "ended",
			within("the sign-in's end", context),
		);
		if (ended?.status !== "done") throw new Error("mcp: the sign-in didn't finish");
		return ended.attempt;
	} finally {
		sign.release();
	}
}

/** The attempt of `person`'s sign-in that finished and is not handed on yet. */
export async function finishedAttempt(person: PersonId): Promise<AttemptId> {
	const { attempt } = await caseServer().host.get(CredentialSignIns, { person }, context);
	if (attempt.value?.status !== "done") throw new Error(`mcp: the sign-in is ${attempt.value?.status ?? "none"}`);
	return attempt.value.attempt;
}

const workers = new Map<SessionId, Promise<Reference<typeof McpFileReport>>>();

/** Reports `status` as session `session`'s worker, which runs from its first report until the case ends. */
export async function workerReports(session: SessionId, status: FileStatus): Promise<void> {
	let worker = workers.get(session);
	if (worker === undefined) {
		worker = started(session);
		workers.set(session, worker);
	}
	await (await worker).report({ status }, context);
}

/** Session `session`'s worker, as the server sees one: a link of its own, holding what it reports on. */
async function started(session: SessionId): Promise<Reference<typeof McpFileReport>> {
	const [toServer, fromWorker] = memoryLinkPair();
	const errors: unknown[] = [];
	const host = createHost<PiRoamPrincipal>({ onError: (error) => void errors.push(error) });
	caseServer().host.accept(fromWorker, { principal: { kind: "worker", session } }, context);
	host.connect(toServer, { principal: { kind: "server" } }, context);
	atCaseEnd(async () => {
		workers.delete(session);
		// What closing its link says is not the case's.
		const failed = errors.splice(0);
		await host.close(context);
		if (failed.length > 0) throw new AggregateError(failed, "the session's worker's link failed");
	});
	await host.load([], context);
	return host.get(McpFileReport, { session }, context);
}
