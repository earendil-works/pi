// The internal request to make a thing, including its compatible choices and the Make commit handoff.

import {
	type Ctx,
	KindName,
	obj,
	type P4Principal,
	type PersonId,
	type Static,
	str,
	type TableItem,
	type ThingId,
	type Tx,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { InterfaceEntry, RegisteredKind } from "./contract.server.ts";
import { Source } from "./contract.ts";
import { implementedName } from "./interface.ts";
import { type MakeStore, make, treeMakeWrite } from "./make.ts";
import { thingsPlugin } from "./plugin.ts";
import { RequestFields, type RequestOutcome, RequestValue, ThingRequestTarget } from "./request-contract.ts";
import { viewer } from "./rungs.ts";
import { NAME_MAX } from "./workspace.ts";

const Target = obj({ kind: KindName });
const Choice = { kind: KindName, name: str({ min: 1, max: NAME_MAX }) };

/** A completion carries Make input, but the request only records the choice, not potentially secret input. */
export const ThingRequestAnswer = obj({ ...Choice, input: RequestValue });
export type ThingRequestAnswer = Static<typeof ThingRequestAnswer>;

/** Trusted local raise only: neither Workspace.raise nor a worker can create a Make request yet. */
export const RaiseThingRequest = obj({
	workspace: WorkspaceId,
	by: Source,
	input: Target,
	why: RequestFields.why,
	key: RequestFields.key,
	lasts: RequestFields.lasts,
	to: RequestFields.to,
});
export type RaiseThingRequest = Static<typeof RaiseThingRequest>;

/** Built-in form kept out of the public request registry until there is a way to answer it. */
export const ThingRequest = thingsPlugin.request("thing", {
	version: 1,
	input: ThingRequestTarget,
	answer: obj(Choice),
	// The fixed electorate and the current right to answer both come from Make, not a single rung.
	answeredBy: { atLeast: viewer },
});

/** The choices for a concrete kind or interface name, using the same matching as ordinary Make offers. */
export function thingRequestKinds(
	kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>,
	interfaces: () => ReadonlyMap<KindName, TableItem<InterfaceEntry>>,
) {
	return {
		target(kind: KindName): ThingRequestTarget | undefined {
			if (kinds().has(kind)) return { kind, category: "kind" };
			if (interfaces().has(kind)) return { kind, category: "interface" };
			return undefined;
		},
		choices(target: ThingRequestTarget): readonly RegisteredKind[] {
			const registered = kinds();
			if (target.category === "kind") {
				const concrete = registered.get(target.kind);
				return concrete === undefined ? [] : [concrete.value];
			}
			const owners = interfaces();
			if (!owners.has(target.kind)) return [];
			const choices: RegisteredKind[] = [];
			for (const { value } of registered.values())
				if (implementedName(value.interface, owners) === target.kind) choices.push(value);
			return choices;
		},
		matches(target: ThingRequestTarget, kind: KindName): boolean {
			const chosen = kinds().get(kind);
			if (chosen === undefined) return false;
			if (target.category === "kind") return kind === target.kind;
			const owners = interfaces();
			return owners.has(target.kind) && implementedName(chosen.value.interface, owners) === target.kind;
		},
	};
}

type Resolved = Extract<RequestOutcome, { kind: "resolved" }>;

/** Runs ordinary Make as the respondent, staging settlement next to the thing and its lifecycle job. */
export async function makeFromRequest(
	store: MakeStore,
	workspace: WorkspaceId,
	person: PersonId,
	answer: ThingRequestAnswer,
	settle: (tx: Tx, thing: ThingId) => Promise<Resolved>,
	ctx: Ctx<P4Principal>,
): Promise<Resolved> {
	const caller = { kind: "person", person } as const;
	const write = treeMakeWrite(store);
	let outcome: Resolved | undefined;
	await make(store, { ...answer, workspace, caller, by: caller, makes: "thing" }, ctx, {
		...write,
		commit: async (tx, made, target) => {
			// This Make only makes a new thing; its id is the one the tree writes.
			outcome = await settle(tx, made.thing as ThingId);
			return write.commit(tx, made, target);
		},
	});
	// A successful Make returns only after this commit callback ran and its transaction committed.
	return outcome!;
}
