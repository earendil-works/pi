// The internal request to make a thing, including its compatible choices and the Make commit handoff.

import {
	type Ctx,
	invalid,
	type KindName,
	type PersonId,
	type PiRoamPrincipal,
	type TableItem,
	type ThingId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { InterfaceEntry, RegisteredKind } from "./contract.server.ts";
import { implementedName } from "./interface.ts";
import { type MakeStore, make, treeMakeWrite } from "./make.ts";
import type { ThingRequestAnswer } from "./request-builtins.ts";
import type { RequestOutcome, ThingRequestTarget } from "./request-contract.ts";
import { makePrefillSchema } from "./request-thing-input.ts";

export { ThingRequestAnswer, ThingRequestForm } from "./request-builtins.ts";

/** The choices for a concrete kind or interface name, using the same matching as ordinary Make offers. */
export function thingRequestKinds(
	kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>,
	interfaces: () => ReadonlyMap<KindName, TableItem<InterfaceEntry>>,
) {
	return {
		target(kind: KindName) {
			const concrete = kinds().get(kind)?.value;
			if (concrete === undefined && !interfaces().has(kind))
				throw invalid("args", `things: no thing kind or interface ${kind}`);
			return {
				category: concrete === undefined ? "interface" : "kind",
				schema: makePrefillSchema(concrete?.make === undefined ? undefined : concrete.input),
			} as const;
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
	ctx: Ctx<PiRoamPrincipal>,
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
