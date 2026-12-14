// The Radius machine's forward carrier (`ForwardCarriers`, `/v1/server/ports`): a machine's forwards are its pi-env
// agent's (`forwards.json`, which answers while this Pi is down), asked over the machine's connection the keeper keeps
// (`forwards`, `forwardSet`, `forwardRemove`; an agent without the `forwards` feature can't forward). This Pi tags each
// forward it opens (`MachineTag`, versioned: this Pi's id and how it was opened), so only its own count as opened by
// it: anyone else's (another Pi's, one made by hand) show with no opener. One forward per port: opening a port already
// forwarded changes that forward (its tag kept). The addresses are the agent's (`url`, `publicUrl`). A machine's
// forwards are asked when the first follower attaches, after each write this Pi makes, and again whenever the keeper's
// view of the machines or the Pi's sign-in to Radius changes; nothing else is polled, so a change made on the machine by another Pi
// shows at those moments. Signed out or offline, the machine can't forward and lists nothing. An answer that says what
// the followers have (most refreshes: another machine connected) is sent to nobody; one that changes keeps every
// unchanged forward's object and tells the followers only what changed (the status, the forwards that differ).

import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	checkValue,
	type FollowObserver,
	int,
	lit,
	type NativeWatchable,
	obj,
	opt,
	type P4Principal,
	type Problem,
	type Static,
	type StoreSelf,
	str,
	unknown,
	until,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type Forward, type ForwardId, type MachineForwards, Opened } from "@earendil-works/p4/v1/ports";
import { type Connection, Things } from "@earendil-works/p4/v1/server";
import { MachineConnections, type MachineHost, type MachineKeep } from "@earendil-works/p4/v1/server/environments";
import { type ForwardCarrier, ForwardCarriers, type ForwardOpen } from "@earendil-works/p4/v1/server/ports";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { RadiusMachine } from "./contract.ts";
import { messages } from "./messages.ts";
import { problemOf, radiusError, SIGNED_OUT_FIX } from "./problems.ts";
import { open } from "./radius-api.ts";

/** What the carrier works with: the keeper and the Radius access now, a machine's connection, this Pi's id. */
export type MachineForwardsParts = {
	keep(): MachineKeep;
	access(): RadiusAccessValue | undefined;
	/** The pi-env connection behind `host`, as the connector made it. */
	connectionOf(host: MachineHost): Connection | undefined;
	/** This Pi's id (its root workspace's): what its tags carry. */
	pi(context: Context): Promise<WorkspaceId>;
};

/**
 * Contributes the Radius machines' carrier from `object` (its own, for the plugin's life), each machine's connection
 * from `connections` (the connector's); the keeper's view of the machines or the Radius access changing asks every
 * followed machine again.
 */
export function serveMachineForwards(
	object: StoreSelf<P4Principal>,
	connections: WeakMap<MachineHost, Connection>,
): void {
	const keep = object.registry(MachineConnections);
	const access = object.registry(RadiusAccess);
	const things = object.get(Things, {});
	let pi: Promise<WorkspaceId> | undefined;
	const forwards = machineForwards({
		keep: () => keep.value,
		access: () => access.value,
		connectionOf: (host) => connections.get(host),
		pi: (context) => {
			pi ??= things.pi({}, context);
			return pi;
		},
	});
	object.contribute(ForwardCarriers, [forwards.carrier]);
	object.onLive(async (ctx) => {
		const changes = async <T>(source: NativeWatchable<T>) => {
			let before = source.value;
			try {
				for (;;) {
					before = await until(source, (now) => now !== before, ctx);
					await forwards.refresh(ctx);
				}
			} catch {
				// The object ended.
			}
		};
		await Promise.all([changes(keep), changes(access)]);
	});
}

/** The carrier, and how its owner tells it the machines or the connection changed (each followed one asked anew). */
export type MachineForwardsCarrier = { readonly carrier: ForwardCarrier; refresh(context: Context): Promise<void> };

/** A followed machine: its forwards as last asked, its followers, and its first ask. */
type Followed = { value: MachineForwards; readonly observers: Set<FollowObserver<unknown>>; asked: Promise<void> };

/** A followed machine's forwards before its first ask answered (no follower sees it: they wait for the ask). */
const NOTHING_YET: MachineForwards = { status: { kind: "ready" }, forwards: [] };

/** The Radius machines' carrier over `parts` (see the file's head). */
export function machineForwards(parts: MachineForwardsParts): MachineForwardsCarrier {
	const followed = new Map<MachineId, Followed>();
	const publish = (machine: MachineId, answered: MachineForwards) => {
		const entry = followed.get(machine);
		if (entry === undefined) return;
		const before = entry.value;
		const value = keptFrom(before, answered);
		if (value === before) return;
		entry.value = value;
		const call = { kind: "value", value, ops: changesOf(before, value), retired: false } as const;
		for (const observer of entry.observers) observer.advance(call, BACKGROUND_CONTEXT);
	};
	const read = async (machine: MachineId, context: Context): Promise<MachineForwards> => {
		try {
			const agent = await agentOf(parts, machine, context);
			const pi = await parts.pi(context);
			return { status: READY, forwards: (await listed(agent, context)).map((row) => forwardOf(row, pi)) };
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			return { status: { kind: "unavailable", problem: problemOf(error, FAILED) }, forwards: [] };
		}
	};
	/** Sets `fields` on `machine`'s agent (`forwardSet`); answers its forward, the followers told the machine's list. */
	const write = async (machine: MachineId, fields: Record<string, unknown>, context: Context): Promise<Forward> => {
		const agent = await agentOf(parts, machine, context);
		const reply = await request(agent, "forwardSet", fields, context);
		const found = (reply as { readonly forward?: unknown }).forward;
		if (checkValue(AgentForward, found) !== undefined) throw radiusError(FAILED, "pi-env answered no forward");
		// Checked just before: the agent's answer.
		const forward = forwardOf(found as AgentForward, await parts.pi(context));
		publish(machine, await read(machine, context));
		return forward;
	};
	return {
		carrier: {
			kind: RadiusMachine.name,
			follow: async (machine, observer, context) => {
				let entry = followed.get(machine);
				if (entry === undefined) {
					// One first ask however many attach meanwhile; until it answers nobody follows the entry yet.
					const made: Followed = { value: NOTHING_YET, observers: new Set(), asked: Promise.resolve() };
					made.asked = read(machine, context).then(
						(value) => {
							made.value = value;
						},
						(error: unknown) => {
							// Its asker went away (an abort): the next follower asks again.
							if (followed.get(machine) === made) followed.delete(machine);
							throw error;
						},
					);
					followed.set(machine, made);
					entry = made;
				}
				const kept = entry;
				await kept.asked;
				kept.observers.add(observer);
				return {
					value: kept.value,
					detach: () => {
						kept.observers.delete(observer);
						if (kept.observers.size === 0 && followed.get(machine) === kept) followed.delete(machine);
					},
				};
			},
			read,
			open: async (machine, request: ForwardOpen, context) => {
				const agent = await agentOf(parts, machine, context);
				const found = (await listed(agent, context)).find((row) => row.port === request.port);
				const tag =
					found === undefined ? { tag: tagOf(await parts.pi(context), request.opened) } : { id: found.id };
				return write(machine, { ...tag, ...changes(request), port: request.port }, context);
			},
			setPublic: async (machine, { forward, public: on }, context) => {
				const agent = await agentOf(parts, machine, context);
				const found = (await listed(agent, context)).find((row) => row.id === forward);
				if (found === undefined) throw radiusError(messages.message("noForward"), "");
				return write(machine, { id: forward, port: found.port, public: on }, context);
			},
			close: async (machine, forward, context) => {
				await request(await agentOf(parts, machine, context), "forwardRemove", { id: forward }, context);
				publish(machine, await read(machine, context));
			},
		},
		refresh: async (context) => {
			await Promise.all([...followed.keys()].map(async (machine) => publish(machine, await read(machine, context))));
		},
	};
}

/** The machine forwards. */
const READY: MachineForwards["status"] = { kind: "ready" };

/** One change a follower is told (Chord's delta op, as a follow's `advance` takes it). */
type Op = Extract<Parameters<FollowObserver<unknown>["advance"]>[0], { readonly kind: "value" }>["ops"][number];

/**
 * `now` with what it shares with `before` kept: `before` itself when it says the same, else its status and each
 * forward that did not change (by id, field by field) as `before`'s objects.
 */
function keptFrom(before: MachineForwards, now: MachineForwards): MachineForwards {
	const status = sameStatus(before.status, now.status) ? before.status : now.status;
	const byId = new Map(before.forwards.map((forward) => [forward.forward, forward]));
	const forwards = now.forwards.map((forward) => {
		const was = byId.get(forward.forward);
		return was !== undefined && sameForward(was, forward) ? was : forward;
	});
	const unchanged =
		status === before.status &&
		forwards.length === before.forwards.length &&
		forwards.every((forward, at) => forward === before.forwards[at]);
	return unchanged ? before : { status, forwards };
}

/**
 * The ops that turn `before` into `after` (`keptFrom`'s: unchanged parts are `before`'s objects): the status set when
 * it changed, and the forwards between the unchanged ones at both ends spliced.
 */
function changesOf(before: MachineForwards, after: MachineForwards): Op[] {
	const ops: Op[] = [];
	if (after.status !== before.status) ops.push(["s", ["status"], after.status]);
	const [was, now] = [before.forwards, after.forwards];
	let start = 0;
	while (start < was.length && start < now.length && was[start] === now[start]) start++;
	let end = 0;
	while (
		end < was.length - start &&
		end < now.length - start &&
		was[was.length - 1 - end] === now[now.length - 1 - end]
	)
		end++;
	if (start + end < Math.max(was.length, now.length))
		ops.push(["p", ["forwards"], start, was.length - start - end, now.slice(start, now.length - end)]);
	return ops;
}

/** Whether statuses `a` and `b` say the same: the same kind, and for an unavailable one the same problem. */
function sameStatus(a: MachineForwards["status"], b: MachineForwards["status"]): boolean {
	if (a.kind !== "unavailable" || b.kind !== "unavailable") return a.kind === b.kind;
	return sameProblem(a.problem, b.problem);
}

/** Whether problems `a` and `b` say the same: the same message (key and each parameter) and details. */
function sameProblem(a: Problem, b: Problem): boolean {
	return (
		a.details === b.details &&
		a.message.namespace === b.message.namespace &&
		a.message.key === b.message.key &&
		a.message.params.length === b.message.params.length &&
		a.message.params.every((param, at) => param === b.message.params[at])
	);
}

/** Whether forwards `a` and `b` (of one id) are the same, field by field. */
function sameForward(a: Forward, b: Forward): boolean {
	return (
		a.port === b.port &&
		a.name === b.name &&
		a.public === b.public &&
		a.url === b.url &&
		a.publicUrl === b.publicUrl &&
		sameOpener(a.opened, b.opened)
	);
}

/** Whether openers `a` and `b` are the same: none, the same person, or the same agent conversation. */
function sameOpener(a: Forward["opened"], b: Forward["opened"]): boolean {
	if (a === null || b === null) return a === b;
	switch (a.kind) {
		case "person":
			return b.kind === "person" && b.person === a.person;
		case "agent":
			return b.kind === "agent" && b.session === a.session && b.conversation === a.conversation;
	}
}

/** What a failure that is no problem of the plugin's says. */
const FAILED = messages.message("forwardsFailed");

/** A forward as pi-env's agent answers it (wire input: checked). */
const AgentForward = open(
	obj({
		id: str({ pattern: "^[a-z0-9]{1,24}$" }),
		port: int({ min: 1, max: 65535 }),
		name: opt(str()),
		public: bool(),
		tag: opt(unknown()),
		url: opt(str()),
		publicUrl: opt(str()),
	}),
);

/** A forward as pi-env's agent answers it (see `AgentForward`). */
type AgentForward = Static<typeof AgentForward>;

/** What `forwards` answers (wire input: checked). */
const AgentForwards = open(obj({ forwards: arr(AgentForward) }));

/**
 * What this Pi keeps with each forward it opens on a machine (pi-env's `tag`), version 1: this Pi's id, so only its own
 * count as its, and how it was opened. A later field (the forward's lifetime) is a version 2 with its migration.
 */
const MachineTag = obj({ p4: lit(1), pi: WorkspaceId, opened: Opened });

/** This Pi's tag for a forward `opened` opens. */
function tagOf(pi: WorkspaceId, opened: Opened): Static<typeof MachineTag> {
	return { p4: 1, pi, opened };
}

/** `row` as everyone sees it: opened by whom its tag says when the tag is this Pi's (`pi`), else by none. */
function forwardOf(row: AgentForward, pi: WorkspaceId): Forward {
	// Checked against `MachineTag` just before: the machine's data.
	const tag = checkValue(MachineTag, row.tag) === undefined ? (row.tag as Static<typeof MachineTag>) : undefined;
	return {
		// The agent's ids are `ForwardId`'s alphabet (checked by `AgentForward`).
		forward: row.id as ForwardId,
		port: row.port,
		name: row.name ?? "",
		public: row.public,
		opened: tag !== undefined && tag.pi === pi ? tag.opened : null,
		url: row.url ?? null,
		publicUrl: row.publicUrl ?? null,
	};
}

/** The fields an open changes on its forward: the name (blank clears it) and `public`, when given. */
function changes(request: ForwardOpen): Record<string, unknown> {
	return {
		...(request.name === undefined ? {} : { name: request.name }),
		...(request.public === undefined ? {} : { public: request.public }),
	};
}

/**
 * Machine `machine`'s agent, ready for forward requests: its connection through the keeper (refused while not
 * connected, offline, or for an agent without the `forwards` feature).
 */
async function agentOf(parts: MachineForwardsParts, machine: MachineId, context: Context): Promise<Connection> {
	if (parts.access() === undefined) throw radiusError(messages.message("forwardsSignedOut"), SIGNED_OUT_FIX);
	const host = await parts.keep().reach(machine, RadiusMachine.name, context);
	const connection = host === undefined ? undefined : parts.connectionOf(host);
	if (connection === undefined) throw radiusError(FAILED, "no connection to the machine");
	const { features } = await connection.info(context.abortSignal);
	if (!(features ?? []).includes("forwards")) {
		throw radiusError(
			messages.message("machineNoForwards"),
			"the machine's pi-env agent is too old to forward ports: update pi-env on the machine",
		);
	}
	return connection;
}

/** The agent's forwards. */
async function listed(agent: Connection, context: Context): Promise<readonly AgentForward[]> {
	const reply = await request(agent, "forwards", {}, context);
	const reason = checkValue(AgentForwards, reply);
	if (reason !== undefined) throw radiusError(FAILED, `pi-env's forwards: ${reason}`);
	// Checked just before: the agent's answer.
	return (reply as Static<typeof AgentForwards>).forwards;
}

/** Asks the agent `op` with `fields`: its answer's JSON; its refusal as a problem with its words. */
async function request(
	agent: Connection,
	op: string,
	fields: Record<string, unknown>,
	context: Context,
): Promise<unknown> {
	try {
		return (await agent.request(op, fields, { signal: context.abortSignal })).json;
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const said: Problem = problemOf(error, FAILED);
		throw radiusError(said.message, said.details);
	}
}
