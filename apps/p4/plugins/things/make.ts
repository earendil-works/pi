// The make path (target §4, §8; main's create path renamed): what `makeThing` and a kind's one thing go through. The
// input is checked against the registered kind's (or family member's) `input`, a trust boundary; a new id; `making`
// runs, the family's then the family member's (a throw makes nothing; a workspace family member's gets the new
// workspace and its parent; an answer's `view` becomes the thing's Opens with); then one commit writes the thing (a
// workspace: its line; its first config, the input's `config` or `{}`, target §7), its link, the default ticks but
// those `without` names, and the maker's rows (decision 90).
// When a `making` throws or the commit is refused, the `deleted` of each part whose `making` started (the one that
// threw included) runs as the lifecycle's `things.retire` job (`undo`, started under the store's own context, so a
// cancelled call still clears what it prepared), in the reverse order. `made`, pending makes and the
// rechecks after `making` are ERNDL-1246's.

import { type Ctx, invalid, type P4Principal, type Schema, type TableItem, type Tx } from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { ThingHook } from "./contract.server.ts";
import { type Source, WORKSPACE_KIND } from "./contract.ts";
import { type Declared, declaredOf, type FamilyMembersTable } from "./family.ts";
import type { ServerHooks } from "./hooks.ts";
import type { KindInfo } from "./kind.ts";
import type { HookPart, RetireArgs } from "./lifecycle.ts";
import type { Changes } from "./tables.ts";
import type { Made, TreeWrites } from "./tree.ts";
import type { Without, WorkspaceMemberData } from "./workspace.ts";

/** What the make path needs of the store: the registries now, one write, the tree's writes, the lifecycle's undo. */
export type MakeStore = {
	kinds(): ReadonlyMap<string, TableItem<KindInfo>>;
	familyMembers(): FamilyMembersTable;
	hooks(): ReadonlyMap<string, TableItem<ThingHook>>;
	write<R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Ctx<P4Principal>): Promise<R>;
	readonly tree: TreeWrites;
	/** Starts the delete of a thing that does not stand, under the store's own context (the request may be cancelled). */
	undo(row: RetireArgs): Promise<void>;
};

/** What a make is asked for (target §8's `makeThing`, with names). */
export type MakeRequest = {
	readonly kind: string;
	readonly familyMember?: string;
	readonly workspace: string;
	readonly name: string;
	readonly input: unknown;
	readonly by: Source;
	readonly without?: Without;
};

/**
 * What every family member declares that the make path reads: its version, its input's schema, and its config's schema
 * (a `defineThingFamily` member's; a workspace member and a `defineThing` kind declare none).
 */
type MemberData = { readonly version: number; readonly input: Schema; readonly config?: Schema };

/** One family member of a kind, as the make path resolves it: its name, data, declaration and server hooks. */
type Member = {
	readonly name: string;
	readonly data: MemberData;
	readonly declared: Declared;
	readonly hooks: ServerHooks<unknown> | undefined;
};

/**
 * Makes the thing `request` asks for (the file's head); `commit` writes it (the tree's `make`/`makeWorkspace`, or the
 * one thing's `makeOne`) and answers the id that stands. Answers it.
 */
export async function make(
	store: MakeStore,
	request: MakeRequest,
	ctx: Ctx<P4Principal>,
	commit: (tx: Tx, changes: Changes, made: Made, data: unknown) => Promise<string> = (tx, changes, made, data) =>
		committed(store.tree, tx, changes, made, data),
): Promise<string> {
	// The kind and its family member as their plugins registered them: one generation, read before the first wait.
	const info = store.kinds().get(request.kind)?.value;
	if (info === undefined) throw invalid("args", `things: no kind ${request.kind}`);
	const member = memberOf(store, info, request.familyMember);
	// A trust boundary of the kind's: its input is checked against the schema it (or its family member) declared.
	const failed = checkValue(member.data.input, request.input);
	if (failed !== undefined) throw invalid("args", `things: input of ${member.name}: ${failed}`);
	const config = firstConfig(member.name, member.data, request.input);
	const thing = crypto.randomUUID();
	// A workspace family member is made under its parent: its `making` gets the new workspace and the parent (target
	// §8).
	const making =
		request.kind === WORKSPACE_KIND
			? {
					thing,
					workspace: thing,
					parent: request.workspace,
					input: request.input,
					by: request.by,
					familyMember: member.name,
				}
			: { thing, workspace: request.workspace, input: request.input, by: request.by, familyMember: member.name };
	const parts: readonly { readonly part: HookPart; readonly hooks: ServerHooks<unknown> | undefined }[] = [
		{ part: "kind", hooks: store.hooks().get(request.kind)?.value },
		{ part: "member", hooks: member.hooks },
	];
	// The parts whose `making` started, the one that threw included: only theirs prepared anything to clear.
	const started: HookPart[] = [];
	const undo = () =>
		store.undo({
			thing,
			kind: request.kind,
			familyMember: member.name,
			memberVersion: member.declared.version,
			memberFingerprint: member.declared.fingerprint,
			parts: started,
		});
	try {
		let view = "";
		for (const { part, hooks } of parts) {
			if (hooks?.making === undefined) continue;
			started.push(part);
			// The family member's answer comes last: its view wins over the family's.
			const answer = await hooks.making(making, ctx);
			if (answer?.view !== undefined) view = answer.view;
		}
		const made: Made = {
			...request,
			thing,
			familyMember: member.name,
			version: member.declared.version,
			fingerprint: member.declared.fingerprint,
			config,
			without: request.without,
			view,
		};
		const stands = await store.write((tx, changes) => commit(tx, changes, made, member.data), ctx);
		// Another one thing won meanwhile: what `making` prepared for this id is cleared.
		if (stands !== thing && started.length > 0) await undo();
		return stands;
	} catch (error) {
		if (started.length > 0) await undo();
		throw error;
	}
}

/**
 * A new thing's first config (target §7): its input's `config`, a field reserved for it (`null` too, when its schema
 * takes it), else `{}`; checked against the member's config schema (a trust boundary, before any `making` runs: a
 * declaration makes the field the config schema itself, and the server installs no member whose schema refuses `{}`,
 * so a refusal here is a member declared outside those rules). A member without a config (a workspace's, a
 * `defineThing` kind's) starts with `{}`.
 */
function firstConfig(name: string, data: MemberData, input: unknown): unknown {
	if (data.config === undefined) return {};
	// The input is checked against the member's input schema: an object (`checkFamilyMember`), `config` its own field.
	const config = Object.hasOwn(input as object, "config") ? (input as { readonly config: unknown }).config : {};
	const failed = checkValue(data.config, config);
	if (failed !== undefined) throw invalid("args", `things: config of ${name}: ${failed}`);
	return config;
}

/** The tree's write of `made`: a workspace family member's line, or any other thing's link. */
async function committed(tree: TreeWrites, tx: Tx, changes: Changes, made: Made, data: unknown): Promise<string> {
	if (made.kind === WORKSPACE_KIND) {
		// The workspace family's members are declared with its helper (`workspace.ts`), so their data is a member's.
		await tree.makeWorkspace(tx, changes, made, data as WorkspaceMemberData);
	} else await tree.make(tx, changes, made);
	return made.thing;
}

/**
 * The family member `familyMember` of `info`'s kind: a `defineThing` kind's one, named as the kind (no name, or its
 * own); a family's as the server's registry has it (`invalid` for one no plugin registers).
 */
function memberOf(store: MakeStore, info: KindInfo, familyMember: string | undefined): Member {
	if (info.family === "one") {
		if (familyMember !== undefined && familyMember !== info.name) {
			throw invalid("args", `things: ${info.name} has no family member ${familyMember}`);
		}
		// The kind is its one member, at its contract's version; it declares no config, so no fingerprint.
		const { version } = info.contract;
		return {
			name: info.name,
			data: { version, input: info.input },
			declared: { version, fingerprint: "" },
			hooks: undefined,
		};
	}
	if (familyMember === undefined) throw invalid("args", `things: ${info.name} is a family: name its family member`);
	const entry = store.familyMembers().get(info.name)?.get(familyMember)?.value;
	if (entry === undefined) throw invalid("args", `things: no family member ${familyMember} of ${info.name}`);
	// A family's members are declared with its helpers (`family.ts`), whose data has a version and an input; their
	// server part is the family member's hooks with the family's functions.
	return {
		name: familyMember,
		data: entry.data as MemberData,
		declared: declaredOf(entry),
		hooks: entry.part as ServerHooks<unknown>,
	};
}
