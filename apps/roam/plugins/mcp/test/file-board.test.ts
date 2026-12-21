// The file servers' status on the server (`file-board.ts`), its workers and pages as hosts of their own linked to the
// server (as a worker's IPC link and a browser tab's): a page reads `null` until the session's worker reports, then
// the report, and `null` again once that worker's link drops; a report shows only while the worker that sent it holds
// its report object (a second worker of the session sees it `missing` once the first went, and its own report shows);
// another session's board is its own; a reload of the plugin on the server loses the report, the worker reads
// `missing` and its next report shows, the page's hold kept. Only the session's own worker reports; a person let in on
// the session and the server read, an outsider and a worker don't.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	memoryLinkPair,
	type PiRoamPrincipal,
	type Reference,
	type RefState,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { builtInPlugin, ids, pluginFacet, within } from "@earendil-works/pi-roam/v1/testing";
import { type SessionsServer, sessionsServer, withMachines } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { bySession } from "../file-board.ts";
import { type FileStatus, McpFileReport, McpFileStatus } from "../file-status.ts";

/** The mcp plugin's name as `pluginFacet` names it: its folder's. */
const MCP = "mcp";

let s: SessionsServer;
const opened: Host<PiRoamPrincipal>[] = [];

beforeEach(async () => {
	s = await sessionsServer(context, [
		...(await withMachines(context)),
		await pluginFacet(builtInPlugin(MCP), "server", context),
	]);
});

afterEach(async () => {
	try {
		await Promise.all(opened.splice(0).map((host) => host.close(context)));
	} finally {
		await s.close();
	}
});

/** A person named `name` with a role (`participant`) in `workspace`; their principal. */
async function person(name: string, workspace: WorkspaceId): Promise<PiRoamPrincipal> {
	const made = await s.n.things.createPerson({ name, madeBy: BY }, context);
	await s.n.things.setRole(
		{ workspace, party: { kind: "person", person: made }, role: "participant", source: BY, by: BY },
		context,
	);
	return { kind: "person", person: made, name };
}

/** A host of `principal`'s linked to the server, as a worker's or a page's: a link and an incarnation of its own. */
async function linked(principal: PiRoamPrincipal): Promise<Host<PiRoamPrincipal>> {
	const [toServer, fromClient] = memoryLinkPair();
	const host = createHost<PiRoamPrincipal>({ onError: () => {} });
	opened.push(host);
	s.n.host.accept(fromClient, { principal }, context);
	host.connect(toServer, { principal: { kind: "server" } }, context);
	await host.load([], context);
	return host;
}

/** A worker of session `session`, holding its report object. */
async function worker(session: SessionId) {
	return (await linked({ kind: "worker", session })).hold(McpFileReport, { session }, context);
}

/** `principal`'s page holding session `session`'s status. */
async function page(principal: PiRoamPrincipal, session: SessionId) {
	return (await linked(principal)).hold(McpFileStatus, { session }, context);
}

/** A known status with one place at folder `folder` and no servers. */
function known(folder: string): FileStatus {
	return {
		kind: "known",
		thing: null,
		places: [
			{
				machine: ids.thing("m", MachineV1),
				folder: ids.folder(folder),
				state: { kind: "read", files: [], replaced: [] },
				servers: [],
			},
		],
	};
}

/** A status in a word: `null`, `reading`, or the folder of its one place. */
function word(status: FileStatus | null): string {
	if (status === null) return "null";
	return status.kind === "reading" ? "reading" : status.places.map(({ folder }) => folder).join();
}

/** Waits until `ref` shows the status `expected` names (`word`). */
function shows(ref: Reference<typeof McpFileStatus>, expected: string): Promise<unknown> {
	return until(ref.status, (now) => word(now) === expected, within(`the status ${expected}`, context));
}

/** Waits until `ref` says its report is missing (`true`) or shown (`false`). */
function missing(ref: Reference<typeof McpFileReport>, expected: boolean): Promise<unknown> {
	return until(ref.missing, (now) => now === expected, within(`missing ${expected}`, context));
}

/** Whether `state` is a refusal. */
const denied = (state: RefState): boolean => state.kind === "failed" && state.cause.kind === "denied";

describe("the board", () => {
	it("shows null until the session's worker reports, then its report, and null once its link drops", async () => {
		const session = await s.session("Deploy fix");
		const status = await page(await person("Anna", session), session);
		await shows(status, "null");
		const report = await worker(session);
		await missing(report, true);
		await report.report({ status: { kind: "reading" } }, context);
		await shows(status, "reading");
		await missing(report, false);
		await report.report({ status: known("/a") }, context);
		await shows(status, "/a");
		await opened.at(-1)!.close(context);
		await shows(status, "null");
	});

	it("shows a report only while the worker that sent it holds its report object", async () => {
		const session = await s.session("Deploy fix");
		const status = await page(await person("Anna", session), session);
		const first = await worker(session);
		const firstHost = opened.at(-1)!;
		await first.report({ status: known("/first") }, context);
		await shows(status, "/first");
		const second = await worker(session);
		await missing(second, false);
		await firstHost.close(context);
		await shows(status, "null");
		await missing(second, true);
		await second.report({ status: known("/second") }, context);
		await shows(status, "/second");
	});

	it("keeps each session's report its own", async () => {
		const fix = await s.session("Deploy fix");
		const other = await s.session("Other");
		const anna = await person("Anna", fix);
		const fixStatus = await page(anna, fix);
		const otherStatus = await page({ kind: "server" }, other);
		await (await worker(fix)).report({ status: known("/fix") }, context);
		await shows(fixStatus, "/fix");
		assert.equal(word(otherStatus.status.value), "null", "the other session's board shows nothing");
	});

	it("after a reload of the plugin on the server says the report is missing, and shows the next one", async () => {
		const session = await s.session("Deploy fix");
		const status = await page(await person("Anna", session), session);
		const report = await worker(session);
		await report.report({ status: known("/before") }, context);
		await shows(status, "/before");
		await s.n.world.reload(MCP, context);
		await missing(report, true);
		await shows(status, "null");
		await report.report({ status: known("/after") }, context);
		await shows(status, "/after");
		assert.equal(status.state.value.kind, "live");
	});
});

describe("the boards' one index of the reporting workers", () => {
	it("groups the references by session once per change, a session unchanged keeping its row", () => {
		const a = "a" as SessionId;
		const b = "b" as SessionId;
		const first = bySession(
			[
				{ params: { session: a }, incarnation: "w1" },
				{ params: { session: b }, incarnation: "w2" },
			],
			{},
		);
		assert.deepEqual(first, { a: ["w1"], b: ["w2"] });
		const next = bySession(
			[
				{ params: { session: a }, incarnation: "w1" },
				{ params: { session: b }, incarnation: "w3" },
			],
			first,
		);
		assert.ok(next.a === first.a, "session a's row kept: its board reads nothing new");
		assert.deepEqual(next.b, ["w3"]);
	});
});

describe("access", () => {
	it("lets only the session's own worker report", async () => {
		const fix = await s.session("Deploy fix");
		const other = await s.session("Other");
		const anna = await person("Anna", fix);
		for (const [who, principal] of [
			["a person of the session", anna],
			["the server", { kind: "server" }],
			["another session's worker", { kind: "worker", session: other }],
		] as const) {
			const ref = (await linked(principal)).hold(McpFileReport, { session: fix }, context);
			await until(ref.state, denied, within(`${who} refused`, context));
		}
		await missing(await worker(fix), true);
	});

	it("lets a person of the session and the server read, never an outsider or a worker", async () => {
		const fix = await s.session("Deploy fix");
		const other = await s.session("Other");
		const anna = await person("Anna", fix);
		const leo = await person("Leo", other);
		await shows(await page(anna, fix), "null");
		await shows(await page({ kind: "server" }, fix), "null");
		for (const [who, principal] of [
			["an outsider", leo],
			["the session's worker", { kind: "worker", session: fix }],
		] as const) {
			const ref = await page(principal, fix);
			await until(ref.state, denied, within(`${who} refused`, context));
		}
	});
});
