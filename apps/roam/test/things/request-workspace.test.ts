// Authenticated Workspace raises and their effects in the real Inbox. A shared world keeps each case's workspace
// and Inbox people separate.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	Question,
	RequestInbox,
	type Rung,
	sessionOf,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { ids, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { TestArea, TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

const BY = { kind: "plugin", plugin: ids.plugin("test.workspace-request") } as const;
const ASK = { type: Question.name, input: { question: "Ship now?" }, why: "Release ready" };
const denied = (error: unknown) => isChordError(error, "forbidden");

let w: World;
let store: TestThings;

async function place(name: string) {
	const workspace = await store.makeWorkspace(
		{ workspace: store.pi, kind: TestArea.name, name, input: {}, by: BY },
		context,
	);
	const role = ({ person }: Person, role: Rung) =>
		store.setRole({ workspace, party: { kind: "person", person }, role, source: BY, by: BY }, context);
	const person = async (name: string, rung: Rung): Promise<Person> => {
		const principal = {
			kind: "person",
			name,
			person: await store.createPerson({ name, madeBy: BY }, context),
		} as const;
		await role(principal, rung);
		return principal;
	};
	return { workspace, person, role };
}

function inboxOf(principal: Person) {
	return w.host.root(
		async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const { rows } = await inbox.page({ closed: false, limit: 10 }, ctx);
			return { rows, count: await inbox.count({}, ctx) };
		},
		context,
		{ principal },
	);
}

describe("Workspace.raise", () => {
	before(async () => {
		w = await world(context);
		store = await thingsStore(w.host, context);
	});
	after(() => w?.close(context));

	it("lets a Participant raise in the held workspace as the signed-in person", async () => {
		const { workspace, person } = await place("Release");
		const asker = await person("Ada", "participant");
		const recipient = await person("Bo", "participant");
		const raised = await w.host.root(
			async (ctx) => {
				const ws = await ctx.get(Workspace, { workspace });
				assert.ok(ws.raise);
				return ws.raise({ ...ASK, to: [recipient.person] }, ctx);
			},
			context,
			{ principal: asker },
		);
		assert.equal(raised.status, "open");
		const { rows, count } = await inboxOf(recipient);
		assert.equal(count, 1);
		assert.equal(rows.length, 1);
		const [row] = rows;
		assert.ok(row);
		assert.equal(row.request, raised.request);
		assert.equal(row.workspace, workspace);
		assert.equal(row.asker, asker.name);
		assert.equal(row.canAnswer, true);
		const own = await inboxOf(asker);
		assert.equal(own.count, 0);
		assert.deepEqual(
			own.rows.map(({ request, canAnswer, canWithdraw }) => ({ request, canAnswer, canWithdraw })),
			[{ request: raised.request, canAnswer: false, canWithdraw: true }],
		);
	});

	it("does not give a present Viewer Request", async () => {
		const { workspace, person } = await place("Read only");
		const principal = await person("Lee", "viewer");
		await w.host.root(
			async (ctx) => {
				const ws = await ctx.get(Workspace, { workspace });
				assert.equal(ws.info.value.present, true);
				assert.equal(ws.granted.has("request"), false);
				assert.equal(ws.raise, undefined);
			},
			context,
			{ principal },
		);
	});

	it("does not give Request to the server or an Admin worker", async () => {
		const { workspace } = await place("Non-person callers");
		const session = sessionOf(
			await store.makeWorkspace({ workspace, kind: TestSession.name, name: "Agent", input: {}, by: BY }, context),
		);
		await store.setRole({ workspace, party: { kind: "agent", session }, role: "admin", source: BY, by: BY }, context);
		const principals: PiRoamPrincipal[] = [{ kind: "server" }, { kind: "worker", session }];
		for (const principal of principals) {
			await w.host.root(
				async (ctx) => {
					const ws = await ctx.get(Workspace, { workspace });
					assert.equal(ws.granted.has("share"), true);
					assert.equal(ws.granted.has("request"), false);
					assert.equal(ws.raise, undefined);
				},
				context,
				{ principal },
			);
		}
	});

	it("refuses caller, author, workspace, target and worker origin as wire arguments", async () => {
		const { workspace, person } = await place("Authorship");
		const principal = await person("Cam", "participant");
		const other = { kind: "person", person: ids.person("other") } as const;
		await w.host.root(
			async (ctx) => {
				const ws = await ctx.get(Workspace, { workspace });
				assert.ok(ws.raise);
				for (const extra of [
					{ caller: other },
					{ by: other },
					{ workspace: store.pi },
					{ target: { workspace: store.pi } },
					{ origin: { conversation: "1" } },
				]) {
					await assert.rejects(ws.raise({ ...ASK, ...extra }, ctx), (error) => isChordError(error, "invalid"));
				}
			},
			context,
			{ principal },
		);
		assert.deepEqual(await inboxOf(principal), { rows: [], count: 0 });
	});

	it("refuses a saved raise method after demotion to Viewer on the same hold", async () => {
		const { workspace, person, role } = await place("Demotion");
		const principal = await person("Dee", "participant");
		const recipient = await person("Eli", "participant");
		await w.host.root(
			async (ctx) => {
				const ws = await ctx.get(Workspace, { workspace });
				const raise = ws.raise;
				assert.ok(raise);
				await role(principal, "viewer");
				await until(
					ws.state,
					(state) => state.kind === "live" && !ws.granted.has("request"),
					within("Viewer grant", ctx),
				);
				assert.equal(ws.info.value.present, true);
				assert.equal(ws.raise, undefined);
				await assert.rejects(raise({ ...ASK, to: [recipient.person] }, ctx), denied);
			},
			context,
			{ principal },
		);
		assert.deepEqual(await inboxOf(recipient), { rows: [], count: 0 });
	});
});
