// Contracts built before a deploy. `Catalog` (local, server plugins) keeps its released versions through its `accepts`:
// a server plugin not reloaded yet binds them and gets the current rows mapped back. Remote contracts restarted as new
// bases when grantable members replaced variants (Chord slice 15): a consumer of a version released before that (a
// page, a TUI or a worker loaded before the deploy) is refused with `contract_mismatch` and reloads. Since then `Envs`
// v4, `Ports` v3 and `SearchFeed` v2 are served through their `accepts` too. The old contracts below are copied verbatim
// from the releases that bundled them (`Catalog` v2 from 0a730c8a7, v3 from e88525506, v4 from 0a180b049; `Envs` v4 and
// `Ports` v3 from ba56868b2; `SearchFeed` v2 from 4cc32c040), so their fingerprints are the ones old bundles send.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { arr, bool, int, nul, num, obj, opt, str, union } from "@earendil-works/pi-schema";
import {
	BACKGROUND_CONTEXT,
	DirectoryListingSchema,
	evolve,
	literal,
	local,
	ModelRefSchema,
	method,
	propertiesOf,
	remote,
	serverHost,
	ThinkingLevelSchema,
} from "@p2/app/v1";
import { CHAT_PARTICIPANT, Chat } from "../../plugins/chat/contract.ts";
import { Envs, EnvTestSchema, SandboxStatusSchema } from "../../plugins/envs/contract.ts";
import { GondolinEnvConfigSchema, SshEnvConfigSchema } from "../../plugins/envs/schema.ts";
import { ForwardSchema, PORTS_OWNER, Ports, QuerySchema, ReplySchema } from "../../plugins/ports/contract.ts";
import { HistoryHitsSchema, IndexedMessageSchema, SearchFeed } from "../../plugins/search/contract.ts";
import { SESSIONS_OWNER, type Session, SessionSchema, Sessions } from "../../plugins/sessions/contract.ts";
import { SessionStatus } from "../../plugins/status/contract.ts";
import { SessionTree } from "../../plugins/tree/contract.ts";
import type { Host } from "../../src/runtime/chord.ts";
import { bound, boundWith, type Fixture, failureOf, holdWith, poll, startFixture, until } from "./helpers.ts";

const Id = obj({ id: str() });

/** 0a730c8a7's `SessionSchema`. */
const SessionSchemaV3 = obj({
	id: str(),
	env: opt(union([str(), nul()])),
	cwd: str(),
	title: str(),
	createdAt: num(),
	updatedAt: num(),
	archivedAt: union([num(), nul()]),
	pinned: bool(),
	model: ModelRefSchema,
	thinkingLevel: str(),
});

/** e88525506's `BranchSchema` and `SessionSchema`. */
const BranchSchemaV4 = obj({ conversation: int({ minimum: 1 }), label: str() });
const SessionSchemaV4 = obj({
	id: str(),
	env: opt(union([str(), nul()])),
	cwd: str(),
	title: str(),
	createdAt: num(),
	updatedAt: num(),
	archivedAt: union([num(), nul()]),
	pinned: bool(),
	model: ModelRefSchema,
	thinkingLevel: str(),
	main: int({ minimum: 1 }),
	branches: arr(BranchSchemaV4),
});

/** 9ff0ebfd0's `BranchSchema` and `SessionSchema`: a branch label may be null. */
const BranchSchemaV5 = obj({ conversation: int({ minimum: 1 }), label: union([str(), nul()]) });
const SessionSchemaV5 = obj({ ...propertiesOf(SessionSchemaV4), branches: arr(BranchSchemaV5) });

/** `Catalog` as 0a730c8a7 declared it. */
const CatalogV2 = local("p2.catalog", {
	version: 2,
	params: {},
	members: {
		sessions: arr(SessionSchemaV3),
		get: method(Id, SessionSchemaV3),
		create: method(
			obj({
				id: opt(str({ pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" })),
				env: opt(union([str(), nul()])),
				cwd: str(),
				title: str(),
				titleEdited: opt(bool()),
				model: ModelRefSchema,
				thinkingLevel: ThinkingLevelSchema,
			}),
			SessionSchemaV3,
		),
		activity: method(obj({ id: str(), timestamp: num(), firstUserText: opt(str()) })),
		update: method(
			obj({
				id: str(),
				cwd: opt(str()),
				env: opt(union([str(), nul()])),
				title: opt(str()),
				pinned: opt(bool()),
				archived: opt(bool()),
				model: opt(ModelRefSchema),
				thinkingLevel: opt(ThinkingLevelSchema),
			}),
			SessionSchemaV3,
		),
	},
});

/** `Catalog` as e88525506 declared it. */
const CatalogV3 = local("p2.catalog", {
	version: 3,
	params: {},
	members: {
		sessions: arr(SessionSchemaV4),
		get: method(Id, SessionSchemaV4),
		create: method(
			obj({
				id: opt(str({ pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" })),
				env: opt(union([str(), nul()])),
				cwd: str(),
				title: str(),
				titleEdited: opt(bool()),
				model: ModelRefSchema,
				thinkingLevel: ThinkingLevelSchema,
			}),
			SessionSchemaV4,
		),
		activity: method(obj({ id: str(), timestamp: num(), firstUserText: opt(str()) })),
		update: method(
			obj({
				id: str(),
				cwd: opt(str()),
				env: opt(union([str(), nul()])),
				title: opt(str()),
				pinned: opt(bool()),
				archived: opt(bool()),
				model: opt(ModelRefSchema),
				thinkingLevel: opt(ThinkingLevelSchema),
				main: opt(int({ minimum: 1 })),
				branches: opt(arr(BranchSchemaV4)),
			}),
			SessionSchemaV4,
		),
	},
});

/** `Catalog` as 0a180b049 declared it: a branch's label may be null. */
const CatalogV4 = evolve(CatalogV3, (e) =>
	e
		.state("sessions", arr(SessionSchemaV5))
		.result("get", SessionSchemaV5)
		.result("create", SessionSchemaV5)
		.method(
			"update",
			obj({
				id: str(),
				cwd: opt(str()),
				env: opt(union([str(), nul()])),
				title: opt(str()),
				pinned: opt(bool()),
				archived: opt(bool()),
				model: opt(ModelRefSchema),
				thinkingLevel: opt(ThinkingLevelSchema),
				main: opt(int({ minimum: 1 })),
				branches: opt(arr(BranchSchemaV5)),
			}),
			SessionSchemaV5,
		),
);

/** `Sessions` 7, the last version released with variants (declared flat here: no current server binds it). */
const SessionsV7 = remote("p2.sessions", {
	version: 7,
	params: {},
	hostAddress: serverHost,
	state: { sessions: arr(SessionSchema) },
});

/** ba56868b2's environment configuration (`Envs` v4): SSH environments and sandboxes. */
const EnvConfigSchemaV4 = union([SshEnvConfigSchema, GondolinEnvConfigSchema]);
const EnvName = obj({ name: str() });
const EnvKey = obj({ publicKey: str(), identityFile: str() });
const EnvSummarySchemaV4 = obj({
	name: str(),
	config: EnvConfigSchemaV4,
	sessions: num(),
	users: opt(arr(obj({ id: str(), title: str(), main: num(), archived: bool() }))),
	test: opt(EnvTestSchema),
});

/** ba56868b2's `Envs` (version 4): no Radius machines. */
const EnvsV4 = remote("p2.envs", {
	version: 4,
	params: {},
	hostAddress: serverHost,
	state: { envs: arr(EnvSummarySchemaV4), failure: union([str(), nul()]) },
	methods: {
		list: method(undefined, arr(EnvSummarySchemaV4)),
		warm: method(),
		save: method(obj({ name: str(), config: EnvConfigSchemaV4 })),
		delete: method(obj({ name: str(), force: opt(bool()) })),
		test: method(EnvName, EnvTestSchema),
		acceptHostKey: method(obj({ name: str(), lines: arr(str()) })),
		forgetHostKey: method(EnvName),
		generateKey: method(EnvName, EnvKey),
		uploadKey: method(obj({ name: str(), key: str({ maxLength: 16384 }) }), EnvKey),
		publicKey: method(EnvName, union([str(), nul()])),
		listDirectory: method(obj({ env: opt(str()), path: str() }), DirectoryListingSchema),
		sandboxStatus: method(EnvName, SandboxStatusSchema),
		sandboxStart: method(EnvName, SandboxStatusSchema),
		sandboxStop: method(EnvName, SandboxStatusSchema),
		sandboxResetDisk: method(EnvName, SandboxStatusSchema),
	},
});

/** ba56868b2's `Ports` (version 3), with the forward, query and reply schemas this branch leaves unchanged. */
const PortsV3 = remote("p2.ports", {
	version: 3,
	params: {},
	hostAddress: serverHost,
	state: { forwards: arr(ForwardSchema), radiusOrigin: union([str(), nul()]) },
	methods: {
		add: method(
			obj({
				port: int({ minimum: 1, maximum: 65535 }),
				name: opt(str({ maxLength: 40 })),
				public: opt(bool()),
			}),
		),
		remove: method(obj({ id: str() })),
		setPublic: method(obj({ id: str(), public: bool() })),
		query: method(obj({ conversation: literal(1), query: QuerySchema }), ReplySchema),
	},
	ticks: {
		owner: { gives: ["forwards", "radiusOrigin", "add", "remove", "setPublic"] },
		worker: { gives: ["query"] },
	},
});

/** 4cc32c040's `SearchFeed` (version 2): a cursor per call, no `cursors`. */
const SearchFeedV2 = remote("p2.search-feed", {
	version: 2,
	params: {},
	hostAddress: serverHost,
	methods: {
		cursor: method(union([nul(), obj({ conversation: num() })]), num()),
		index: method(
			obj({
				conversation: opt(num({ default: 1 })),
				activityAt: opt(num()),
				messages: arr(IndexedMessageSchema, { maxItems: 1000 }),
				through: num(),
			}),
		),
		history: method(
			obj({
				query: str({ maxLength: 500 }),
				conversation: num(),
				before: opt(num()),
				limit: int({ minimum: 1, maximum: 20 }),
			}),
			HistoryHitsSchema,
		),
	},
});

describe("older contract versions against the current server (fake provider)", () => {
	let fixture: Fixture;
	let owner: Host;
	let session: Session;
	let branch: number;

	before(async () => {
		fixture = await startFixture();
		owner = fixture.browser();
		const sessions = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
		session = await sessions.create({ cwd: fixture.workspace, title: "Versions" }, BACKGROUND_CONTEXT);
		const chat = await holdWith(owner, Chat, { session: session.id, conversation: 1 }, ...CHAT_PARTICIPANT);
		await chat.send({ text: "hello", requestId: "hello" }, BACKGROUND_CONTEXT);
		await until(chat.view, (view) => JSON.stringify(view?.entries ?? []).includes("Echo: hello"));
		chat.release();
		const status = await holdWith(owner, SessionStatus, {}, "statuses");
		await until(status.statuses, (value) => value?.[session.id]?.tasks === 0);
		status.release();
		// Editing the first message: a new branch labelled "hello"; conversation 1 keeps null (the session title).
		const tree = await holdWith(owner, SessionTree, { session: session.id });
		const first = (await tree.tree(BACKGROUND_CONTEXT)).nodes.find((node) => node.role === "user")!;
		branch = (await tree.navigate({ entry: first.entry }, BACKGROUND_CONTEXT)).conversation;
		await until(sessions.sessions, (rows) => rows.some((row) => row.id === session.id && row.branches.length === 2));
		tree.release();
		sessions.release();
	});
	after(async () => {
		await fixture?.close();
	});

	it("refuses a consumer of a version released with variants: contract_mismatch, and it waits (the page reloads)", async () => {
		const ref = owner.hold(SessionsV7, {}, BACKGROUND_CONTEXT);
		const error = await failureOf(ref);
		assert.equal(error.code, "contract_mismatch");
		assert.equal(ref.state.value.kind === "failed" && ref.state.value.cause.kind, "waiting");
		ref.release();
	});

	it("binds Catalog v2 and v3 on the server", async () => {
		const v2 = await bound(fixture.server.host.hold(CatalogV2, {}, BACKGROUND_CONTEXT));
		assert.equal("branches" in (await v2.get({ id: session.id }, BACKGROUND_CONTEXT)), false);
		v2.release();
		const v3 = await bound(fixture.server.host.hold(CatalogV3, {}, BACKGROUND_CONTEXT));
		assert.deepEqual((await v3.get({ id: session.id }, BACKGROUND_CONTEXT)).branches.at(-1), {
			conversation: 1,
			label: "Versions",
		});
		v3.release();
	});

	it("binds Catalog v4: branches without the conversation they were forked from", async () => {
		// A fork of the edited branch after its first answer (two exchanges: the answer is not the branch's end): its row
		// names the branch as its parent.
		const chat = await holdWith(owner, Chat, { session: session.id, conversation: branch }, ...CHAT_PARTICIPANT);
		for (const text of ["first on the branch", "second on the branch"]) {
			await chat.send({ text, requestId: text }, BACKGROUND_CONTEXT);
			await until(chat.view, (view) => JSON.stringify(view?.entries ?? []).includes(`Echo: ${text}`));
		}
		chat.release();
		const tree = await holdWith(owner, SessionTree, { session: session.id });
		const answer = (await tree.tree(BACKGROUND_CONTEXT)).nodes.find(
			(node) => node.conversation === branch && node.role === "assistant",
		)!;
		const fork = (await tree.navigate({ entry: answer.entry }, BACKGROUND_CONTEXT)).conversation;
		tree.release();
		const current = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
		const rows = await until(current.sessions, (list) =>
			Boolean(list?.find((row) => row.id === session.id)?.branches.some((each) => each.conversation === fork)),
		);
		const branches = rows.find((row) => row.id === session.id)!.branches;
		assert.deepEqual(
			branches.map((each) => [each.conversation, each.parent]),
			[
				[fork, branch],
				// Edited before the first message: a new conversation, forked from none.
				[branch, undefined],
				[1, undefined],
			],
		);
		current.release();
		const withoutParents = branches.map(({ conversation, label }) => ({ conversation, label }));
		const v4 = await bound(fixture.server.host.hold(CatalogV4, {}, BACKGROUND_CONTEXT));
		assert.deepEqual((await v4.get({ id: session.id }, BACKGROUND_CONTEXT)).branches, withoutParents);
		v4.release();
	});

	it("binds Envs v4: Radius machines left out, its saves taken", async () => {
		const current = await holdWith(owner, Envs, {});
		await current.save({ name: "v4-host", config: { type: "ssh", host: "v4.example" } }, BACKGROUND_CONTEXT);
		await current.save(
			{ name: "v4-hand", config: { type: "radius", server: "0b9a3c1e-5f2d-4e8a-9c7b-1d2e3f4a5b6c" } },
			BACKGROUND_CONTEXT,
		);
		const ref = await boundWith(owner, EnvsV4, {});
		const rows = await until(ref.envs, (list) => list.some((row) => row.name === "v4-host"));
		assert.equal(
			rows.some((row) => row.name === "v4-hand"),
			false,
		);
		assert.equal(
			(await ref.list(BACKGROUND_CONTEXT)).some((row) => row.name === "v4-hand"),
			false,
		);
		// It cannot see the Radius machine, so it may not replace or delete it.
		await assert.rejects(
			ref.save({ name: "v4-hand", config: { type: "ssh", host: "over.example" } }, BACKGROUND_CONTEXT),
			/"v4-hand" is a Radius machine/,
		);
		await assert.rejects(ref.delete({ name: "v4-hand" }, BACKGROUND_CONTEXT), /"v4-hand" is a Radius machine/);
		assert.equal(
			(await current.list(BACKGROUND_CONTEXT)).find((row) => row.name === "v4-hand")?.config.type,
			"radius",
		);
		await ref.save({ name: "v4-other", config: { type: "ssh", host: "other.example" } }, BACKGROUND_CONTEXT);
		await until(ref.envs, (list) => list.some((row) => row.name === "v4-other"));
		for (const name of ["v4-other", "v4-hand", "v4-host"]) await current.delete({ name }, BACKGROUND_CONTEXT);
		ref.release();
		current.release();
	});

	it("binds Ports v3: this device's forwards, without the machines' methods", async () => {
		const current = await holdWith(owner, Ports, {}, ...PORTS_OWNER);
		const ref = await boundWith(owner, PortsV3, {}, "forwards", "add", "remove", "setPublic");
		await ref.add({ port: 4321, name: "v3" }, BACKGROUND_CONTEXT);
		const added = await until(ref.forwards, (list) => list.some((forward) => forward.port === 4321));
		const forward = added.find((each) => each.port === 4321)!;
		assert.equal(forward.name, "v3");
		await ref.setPublic({ id: forward.id, public: true }, BACKGROUND_CONTEXT);
		await until(current.forwards, (list) => list.some((each) => each.id === forward.id && each.public === true));
		await ref.remove({ id: forward.id }, BACKGROUND_CONTEXT);
		await until(ref.forwards, (list) => !list.some((each) => each.id === forward.id));
		ref.release();
		current.release();
	});

	it("binds SearchFeed v2: a worker started before `cursors` asks for one cursor at a time", async () => {
		const worker = fixture.as({ kind: "worker", session: session.id, generation: 1 });
		const current = await bound(worker.hold(SearchFeed, {}, BACKGROUND_CONTEXT));
		let cursors: Record<string, number> = {};
		await poll(async () => {
			cursors = await current.cursors(BACKGROUND_CONTEXT);
			return (cursors["1"] ?? 0) > 0;
		}, "the main conversation indexed");
		const v2 = await bound(worker.hold(SearchFeedV2, {}, BACKGROUND_CONTEXT));
		assert.equal(await v2.cursor({ conversation: 1 }, BACKGROUND_CONTEXT), cursors["1"]);
		assert.equal(await v2.cursor(null, BACKGROUND_CONTEXT), cursors["1"]);
		v2.release();
		current.release();
	});
});
