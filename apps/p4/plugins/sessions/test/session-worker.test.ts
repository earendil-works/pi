// Whether a session's worker runs (`session-worker.ts`): a person let in on the session holding `SessionWorker` reads
// `running` as the base's record tells it (`ServerRuntime.followWorker`), each change at once, and nothing starts a
// worker; a person not let in, and a worker, are refused.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	memoryLinkPair,
	type P4Principal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { within } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { SessionWorker } from "../contract.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;
const opened: Host<P4Principal>[] = [];

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(async () => {
	await Promise.all(opened.splice(0).map((host) => host.close(context)));
	await s.close();
});

/** A person named `name` with a role (`participant`) in `workspace`; their principal. */
async function person(name: string, workspace: WorkspaceId): Promise<Extract<P4Principal, { kind: "person" }>> {
	const made = await s.n.things.createPerson({ name, madeBy: BY }, context);
	await s.n.things.setRole(
		{ workspace, party: { kind: "person", person: made }, role: "participant", source: BY, by: BY },
		context,
	);
	return { kind: "person", person: made, name };
}

/** `principal`'s page, a host of its own linked to the server, holding `session`'s `SessionWorker`. */
async function page(principal: P4Principal, session: SessionId) {
	const [toServer, fromClient] = memoryLinkPair();
	const host = createHost<P4Principal>({ onError: () => {} });
	opened.push(host);
	s.n.host.accept(fromClient, { principal }, context);
	host.connect(toServer, { principal: { kind: "server" } }, context);
	await host.load([], context);
	return host.hold(SessionWorker, { session }, context);
}

describe("SessionWorker", () => {
	it("follows whether the session's worker runs, and starts none", async () => {
		const session = await s.session("Deploy fix");
		const worker = await page(await person("Anna", session), session);
		await until(worker.running, (running) => running === false, within("not running", context));
		s.running(session, true);
		await until(worker.running, (running) => running === true, within("running", context));
		s.running(session, false);
		await until(worker.running, (running) => running === false, within("stopped", context));
		assert.deepEqual(s.starts, [], "holding it started no worker");
	});

	it("refuses a person not let in on the session, and a worker", async () => {
		const session = await s.session("Deploy fix");
		const other = await s.session("Other");
		const refused = (state: { readonly kind: string }) => state.kind !== "live" && state.kind !== "loading";
		const outsider = await page(await person("Leo", other), session);
		await until(outsider.state, refused, within("Leo refused", context));
		const worker = await page({ kind: "worker", session }, session);
		await until(worker.state, refused, within("the worker refused", context));
	});
});
