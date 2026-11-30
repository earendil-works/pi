// The mutation check (testing.md rule 9) for the things layer's rules and fixes and the notes kind: each mutation
// undoes one rule in a copy of p4 (`copyApp`, rule 9's layout), runs the test files that pin it (type-checks them for a
// rule of the types), and must make one of them fail; the copy is restored before the next. Run by hand (through
// `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/things/test/mutations.ts [--rule=<rule>...]
// With `--rule` only the named mutations run (a round's added or changed rules), each run in a copy of its own, so
// several such runs go side by side. It prints one line per mutation (`caught` or `SURVIVED`, where it was applied) and
// exits non-zero if any survived.

import { spawn } from "node:child_process";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyApp } from "../../../test/copied.ts";

/** One rule undone: in `file` (under `apps/p4`), `find` (once, exactly) becomes `replace`; `tests` must catch it. */
type Mutation = {
	readonly rule: string;
	readonly file: string;
	readonly find: string;
	readonly replace: string;
	readonly tests: readonly string[];
	/** A rule of the types: the type check of `tests` must catch it (a `@ts-expect-error` left unused, an error). */
	readonly types?: true;
};

const T = "plugins/things";

/** The mutations, one per rule or fix the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "decision 177: a withheld row at a version the history lacks withholds every tick",
		file: `${T}/reader.ts`,
		find: "if (!grant.gives) for (const tick of kinds.ticksOf(grant.kind)) entries.push(entryOf(grant, tick));",
		replace: "",
		tests: [`${T}/test/reader.test.ts`],
	},
	{
		rule: "a removed tick's row is reported once",
		file: `${T}/reader.ts`,
		find: "if (now.length === 0) unreadable(grant, reported, context);",
		replace: "",
		tests: [`${T}/test/reader.test.ts`],
	},
	{
		rule: "item 106: a tick withheld from a named party by every route",
		file: `${T}/rules.ts`,
		find: "const taken = counted.named === undefined ? undefined : given.takenFromNamed.get(counted.named);",
		replace: "const taken = undefined as ReadonlySet<string> | undefined;",
		tests: [`${T}/test/rules.test.ts`],
	},
	{
		rule: "a tick counts only for whom it is for",
		file: `${T}/rules.ts`,
		find: 'return forWhom === "all" || forWhom === audience;',
		replace: "return forWhom !== undefined;",
		tests: [`${T}/test/rules.test.ts`, `${T}/test/access.test.ts`],
	},
	{
		rule: "decision 146: an answer needs one tick",
		file: `${T}/rules.ts`,
		find: "if (union.size === 0) return undefined;",
		replace: "",
		tests: [`${T}/test/rules.test.ts`],
	},
	{
		rule: "target §3: the owner gets nothing of a kind with no people tick",
		file: `${T}/rules.ts`,
		find: "return ticks.length === 0 ? undefined : answer(kind, kinds, ticks, depth, facts);",
		replace: "return answer(kind, kinds, ticks, depth, facts);",
		tests: [`${T}/test/rules.test.ts`],
	},
	{
		rule: "decision 75: a nearest kind's farther things drop",
		file: `${T}/rules.ts`,
		find: "if (nearest.size === 0) return;",
		replace: "return;",
		tests: [`${T}/test/access.test.ts`],
	},
	{
		rule: "presence lets into a workspace: zero ticks on its own thing",
		file: `${T}/rules.ts`,
		find: "if (counted.parties.length === 0) return undefined;",
		replace: "if (counted.parties.length === 0 || own.ticks.size === 0) return undefined;",
		tests: [`${T}/test/workspace-object.test.ts`],
	},
	{
		rule: "decision 176: a rename is patched into the facts map",
		file: `${T}/access.ts`,
		find: "const patched = await this.#patch(touched.facts, reread);",
		replace: "const patched = new Set<string>();",
		tests: [`${T}/test/facts.test.ts`, `${T}/test/admission.test.ts`],
	},
	{
		rule: "decision 176: facts a whole re-read changed are told like a keyed patch's",
		file: `${T}/access.ts`,
		find: "const changed = new Set(reread.renamed);",
		replace: "const changed = new Set<string>();",
		tests: [`${T}/test/facts.test.ts`],
	},
	{
		rule: "a count alone asks nothing: only an answered fact's change asks views (Fable r2)",
		file: `${T}/facts.ts`,
		find: "if (!sameAnswered(entry, facts)) {",
		replace: "if (entry.holders > 0) {",
		tests: [`${T}/test/facts.test.ts`],
	},
	{
		rule: "a keyed patch of a count alone asks nothing",
		file: `${T}/facts.ts`,
		find: "return !sameAnswered(entry, facts);",
		replace: "return true;",
		tests: [`${T}/test/facts.test.ts`],
	},
	{
		rule: "facts a re-read brought are not read again by key",
		file: `${T}/access.ts`,
		find: "if (reread.brought.has(thing) || this.#facts.get(thing) === undefined) continue;",
		replace: "if (this.#facts.get(thing) === undefined) continue;",
		tests: [`${T}/test/facts.test.ts`],
	},
	{
		rule: "a family's next version is the same family (Astra r2)",
		file: `${T}/family.ts`,
		find: "\t\tevolve<E extends Edits, const In extends Schema = never>(",
		replace: "\t\tevolveUnused<E extends Edits, const In extends Schema = never>(",
		tests: [`${T}/test/family.test.ts`],
	},
	{
		rule: "an evolved workspace family checks its members against its next ticks (Opus, Astra r3)",
		file: `${T}/workspace.ts`,
		find: "checkKind({ ...kind.info, defaultTicks: data.defaultTicks ?? {} });",
		replace: "checkKind({ ...WORKSPACE_INFO, defaultTicks: data.defaultTicks ?? {} });",
		tests: [`${T}/test/family.test.ts`],
	},
	{
		rule: "the eviction budget holds for one-shot answers",
		file: `${T}/access.ts`,
		find: "this.#answer(workspace, thing, caller, context);\n\t\t\t} finally {\n\t\t\t\t// A one-shot read loads what no view keeps: the budget holds for it as for an attach.\n\t\t\t\tthis.#sweep();",
		replace: "this.#answer(workspace, thing, caller, context);\n\t\t\t} finally {",
		tests: [`${T}/test/access.test.ts`],
	},
	{
		rule: "decision 176: only views showing a patched thing are asked",
		file: `${T}/access.ts`,
		find: "if (dropped || this.#isAtOrBelow(id, patched)) for",
		replace: "if (dropped || patched.size > 0) for",
		tests: [`${T}/test/facts.test.ts`, `${T}/test/access.test.ts`],
	},
	{
		rule: "linkCount: a link counts up",
		file: `${T}/tree.ts`,
		find: "await this.#countLinks(tx, touched, thing, 1);",
		replace: "",
		tests: [`${T}/test/facts.test.ts`, `${T}/test/tree.test.ts`],
	},
	{
		rule: "linkCount: a workspace's clear counts down what stays linked elsewhere",
		file: `${T}/tree.ts`,
		find: "for (const thing of staying) await this.#countLinks(tx, touched, thing, -1);",
		replace: "",
		tests: [`${T}/test/facts.test.ts`],
	},
	{
		rule: "target §8: linking checks where the thing is linked above",
		file: `${T}/store.ts`,
		find: "if ((await readAll(q.links.one, { workspace: at, thing }, ctx)).length === 0) continue;",
		replace: "",
		tests: [`${T}/test/workspace-object.test.ts`],
	},
	{
		rule: "target §8: linking refuses a thing hidden between",
		file: `${T}/store.ts`,
		find: "if (line === undefined || !(await asks.available(workspace, thing, ctx))) return false;",
		replace: "if (line === undefined) return false;",
		tests: [`${T}/test/workspace-object.test.ts`],
	},
	{
		rule: "decision 96: the parent named only where the caller is present",
		file: `${T}/workspace-object.ts`,
		find: "if (parent !== undefined && answer?.above?.includes(parent.workspace) === true) {",
		replace: "if (parent !== undefined) {",
		tests: [`${T}/test/workspace-object.test.ts`],
	},
	{
		rule: "target §22: the server is denied a thing that is gone",
		file: `${T}/admission.ts`,
		find: "if (found === undefined || found.kind !== contract.name) return DENIED;",
		replace: 'if (found === undefined) return allowed({ name: "" } as Static<typeof ThingRow>);',
		tests: [`${T}/test/admission.test.ts`],
	},
	{
		rule: "a thing held under another kind's contract is denied",
		file: `${T}/admission.ts`,
		find: 'if (answer === undefined || answer.kind !== contract.name) return { kind: "denied", decision: DENIED };',
		replace: 'if (answer === undefined) return { kind: "denied", decision: DENIED };',
		tests: [`${T}/test/admission.test.ts`],
	},
	{
		rule: "a make's input is checked against the kind's schema",
		file: `${T}/make.ts`,
		find: 'if (failed !== undefined) throw invalid("args", `things: input of',
		replace: "if (failed === 'never') throw invalid(\"args\", `things: input of",
		tests: [`${T}/test/thing-server.test.ts`, "plugins/notes/test/server.test.ts"],
	},
	{
		rule: "a commit refused after `making` runs `deleted`",
		file: `${T}/make.ts`,
		find: "if (started.length > 0) await undo();\n\t\tthrow error;",
		replace: "throw error;",
		tests: [`${T}/test/thing-server.test.ts`],
	},
	{
		rule: "target §4: a refused make undoes only the parts whose making started",
		file: `${T}/make.ts`,
		find: "started.push(part);",
		replace:
			'started.push(part);\n\t\t\tif (started.length === 1) started.push(part === "kind" ? "member" : "kind");',
		tests: [`${T}/test/thing-server.test.ts`],
	},
	{
		rule: "target §4: the member's deleted runs before the family's",
		file: `${T}/store.ts`,
		find: 'if (parts.includes("kind") && own?.value.deleted !== undefined) deletes.push(own.value.deleted);',
		replace: 'if (parts.includes("kind") && own?.value.deleted !== undefined) deletes.unshift(own.value.deleted);',
		tests: [`${T}/test/thing-server.test.ts`],
	},
	{
		rule: "target §8: a workspace member's making gets the new workspace and its parent",
		file: `${T}/make.ts`,
		find: "workspace: thing,\n\t\t\t\t\tparent: request.workspace,",
		replace: "workspace: request.workspace,\n\t\t\t\t\tparent: request.workspace,",
		tests: [`${T}/test/thing-server.test.ts`],
	},
	{
		rule: "target §4: making's { view } is the thing's Opens with",
		file: `${T}/make.ts`,
		find: "if (answer?.view !== undefined) view = answer.view;",
		replace: "",
		tests: [`${T}/test/thing-server.test.ts`],
	},
	{
		rule: "one decision per answer (Workspace)",
		file: `${T}/workspace-object.ts`,
		find: "return decided(mine, () => allow({ granted: [...mine.ticks] as TickName<typeof Workspace>[] }));",
		replace: "return allow({ granted: [...mine.ticks] as TickName<typeof Workspace>[] });",
		tests: [`${T}/test/workspace-object.test.ts`],
	},
	{
		rule: "a key collected twice is reported, the first kept",
		file: `${T}/collect.ts`,
		find: "if (taken !== undefined) {",
		replace: "if (taken === null) {",
		tests: [`${T}/test/collect.test.ts`],
	},
	{
		rule: "a message's text is rendered in the reader's language (Chord's renderMessage)",
		file: `${T}/texts.ts`,
		find: "language === undefined ? message.key : renderMessage(message, language)",
		replace: "message.key",
		tests: [`${T}/test/texts.test.ts`],
	},
	{
		rule: "abortWhen leaves the controller be when its context ends first",
		file: `${T}/contract.server.ts`,
		find: "if (context.abortSignal?.aborted !== true) end();",
		replace: "end();",
		tests: [`${T}/test/contract.server.test.ts`],
	},
	{
		rule: "declaration policy: audience over the closure",
		file: `${T}/kind.ts`,
		find: "if (!covers(of, own)) {",
		replace: "if (false) {",
		tests: [`${T}/test/kind.test.ts`],
	},
	{
		rule: "no evolve removes `name` (the final contract)",
		file: `${T}/kind.ts`,
		find: 'if (memberNames(contract).state.includes("name") && !memberNames(next).state.includes("name")) {',
		replace: "if (false) {",
		tests: [`${T}/test/kind.test.ts`],
	},
	{
		rule: "no tick gives `name`",
		file: `${T}/kind.ts`,
		find: 'if (gives.includes("name"))',
		replace: "if (false)",
		tests: [`${T}/test/kind.test.ts`],
	},
	{
		rule: "Kind.evolve carries a renamed tick's `for`",
		file: `${T}/kind.ts`,
		find: "for (const image of images?.get(tick) ?? [tick]) next[image] = of;",
		replace: "next[tick] = of;",
		tests: [`${T}/test/kind.test.ts`],
	},
	{
		rule: "an agent's name gone once the reader is denied",
		file: `${T}/agent-names.ts`,
		find: 'now?.kind === "loading" ? entry.shown : undefined;',
		replace: 'now?.kind === "loading" ? entry.shown : entry.shown;',
		tests: [`${T}/test/agent-names.test.ts`],
	},
	{
		rule: "target §24: at most 1,000 authors named",
		file: "plugins/notes/server.ts",
		find: "const AUTHORS = 1_000;",
		replace: "const AUTHORS = 2_000;",
		tests: ["plugins/notes/test/server.test.ts"],
	},
	{
		rule: "target §24: a cursor of another order is refused",
		file: "plugins/notes/server.ts",
		find: "if (after !== undefined && !after.startsWith(prefix)) {",
		replace: 'if (after !== undefined && after.startsWith("sideways")) {',
		tests: ["plugins/notes/test/server.test.ts", "plugins/notes/test/worker.test.ts"],
	},
	{
		rule: "notes: a tool offered only with its tick",
		file: "plugins/notes/worker.ts",
		find: "...(readable.length > 0 ? [notesRead(readable)] : []),",
		replace: "notesRead(things),",
		tests: ["plugins/notes/test/worker.test.ts"],
	},
	{
		rule: "withTicks answers a reference only when every tick named is granted",
		file: "src/api/v1/with-ticks.ts",
		find: "ticks.every((tick) => granted.has(tick))",
		replace: "ticks.some((tick) => granted.has(tick))",
		tests: ["test/with-ticks.test.ts"],
	},
	{
		rule: "a tick chosen at runtime guarantees only what every tick it may be gives",
		file: "src/api/v1/with-ticks.ts",
		find: "? Positions<C, Rest, Found | Common<C, First>>",
		replace: "? Positions<C, Rest, Found | MembersGivenBy<C, First>>",
		tests: ["test/with-ticks.test.ts"],
		types: true,
	},
	{
		rule: "a union of tick tuples guarantees only what every one of them guarantees",
		file: "src/api/v1/with-ticks.ts",
		find: "MissingFor<C, Ticks, Positions<C, Ticks>>",
		replace: "never",
		tests: ["test/with-ticks.test.ts"],
		types: true,
	},
	{
		rule: "a long chain of ticks giving ticks stays within the type checker's recursion limit (tail recursion)",
		file: "src/api/v1/with-ticks.ts",
		find: `	? Found
	: MembersGivenBy<
			C,
			Exclude<Extract<GivenBy<C, T>, TickName<C>>, Seen | T>,
			Seen | T,
			Found | Exclude<GivenBy<C, T>, TickName<C>>
		>;`,
		replace: `	? Found
	:
			| Exclude<GivenBy<C, T>, TickName<C>>
			| MembersGivenBy<C, Exclude<Extract<GivenBy<C, T>, TickName<C>>, Seen | T>, Seen | T>;`,
		tests: ["test/with-ticks.test.ts"],
		types: true,
	},
	{
		rule: "a variable-length part of withTicks' arguments guarantees nothing",
		file: "src/api/v1/with-ticks.ts",
		find: `	? Positions<C, Rest, Found | Common<C, First>>
	: Ticks extends readonly [...infer Before extends TickName<C>[], infer Last extends TickName<C>]
		? Positions<C, Before, Found | Common<C, Last>>
		: Found;`,
		replace: `	? Positions<C, Rest, Found | Common<C, First>>
	: Ticks extends readonly [...infer Before extends TickName<C>[], infer Last extends TickName<C>]
		? Positions<C, Before, Found | Common<C, Last>>
		: Found | Common<C, Ticks[number]>;`,
		tests: ["test/with-ticks.test.ts"],
		types: true,
	},
	{
		rule: "the sign-in plugin's link check closes a link it signed in whose sign-in ended",
		file: "plugins/sign-in/sign-ins.ts",
		find: "if (id !== undefined && !known.has(id)) close();",
		replace: "if (id === undefined) close();",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "the sign-in plugin's link check leaves another authenticator's links alone",
		file: "plugins/sign-in/sign-ins.ts",
		find: "if (id !== undefined && !known.has(id)) close();",
		replace: "if (id === undefined || !known.has(id)) close();",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "an ended sign-in has the base close its open links",
		file: "plugins/sign-in/sign-ins.ts",
		find: "runtime.value.closeLinks(id);",
		replace: "",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "a revoke refuses another person's sign-in",
		file: "plugins/sign-in/sign-ins.ts",
		find: "if ((await tx.get(table, { id }))?.person !== person) return false;",
		replace: "",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "a URL token works only for its path",
		file: "plugins/sign-in/sign-ins.ts",
		find: "if (found === undefined || found.path !== request.path) return undefined;",
		replace: "if (found === undefined) return undefined;",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "a URL token works once",
		file: "plugins/sign-in/sign-ins.ts",
		find: "	tokens.delete(hash);\n	return found.signIn;",
		replace: "	return found.signIn;",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "an unknown subject is refused where a provider makes no person",
		file: "plugins/sign-in/flow.ts",
		find: 'if (makes === "none") return { kind: "refused" as const, reason: "unknown" as const };',
		replace: "",
		tests: ["plugins/sign-in/test/flow.test.ts"],
	},
	{
		rule: "a sign-in issued while a removal took its person is revoked",
		file: "plugins/sign-in/flow.ts",
		find: "await signIns.revoke({ person: person.id, id: issued.id }, ctx);",
		replace: "",
		tests: ["plugins/sign-in/test/flow.test.ts"],
	},
	{
		rule: "an owner link is used up at its first use",
		file: "plugins/sign-in/owner.ts",
		find: "		this.#hash = undefined;\n		return Date.now() < this.#expires;",
		replace: "		return Date.now() < this.#expires;",
		tests: ["plugins/sign-in/test/owner.test.ts"],
	},
	{
		rule: "a revoke closes every open link of the sign-in (the base's link table)",
		file: "src/links.ts",
		find: "for (const close of [...(this.#closes.get(signIn) ?? [])]) close();",
		replace: "",
		tests: ["test/links.test.ts"],
	},
	{
		rule: "a people-managed group is changed by the owners",
		file: "plugins/things/access.ts",
		find: ': managedBy.kind === "people" && entries?.owner === true;',
		replace: ": false;",
		tests: ["plugins/things/test/group-object.test.ts"],
	},
	{
		rule: "a put-in or a group member is someone the picker offers the caller",
		file: "plugins/things/store.ts",
		find: "offers(q, asks.offered, { ...(workspace === undefined ? {} : { workspace }), caller, party }, ctx),",
		replace: "true,",
		tests: [
			"plugins/things/test/picker.test.ts",
			"plugins/things/test/group-object.test.ts",
			"plugins/things/test/workspace-object.test.ts",
		],
	},
	{
		rule: "the link check judges a link by the token it carries, whichever attempt authenticated it",
		file: "plugins/sign-in/sign-ins.ts",
		find: "const id = token === undefined ? undefined : signInOf(token);",
		replace: "const id = undefined as string | undefined;",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "a page forgets a refused token only while it is still the one kept",
		file: "src/web/page.tsx",
		find: "if (refused !== undefined && localStorage.getItem(SIGN_IN_STORAGE) === refused) {",
		replace: "if (refused !== undefined) {",
		tests: ["test/page-storage.test.ts"],
	},
	{
		rule: "a group view released during its re-read stays out of the indexes and is told nothing",
		file: "plugins/things/access.ts",
		find: "// Released (or the index closed) while it was read: it stays out of the indexes and is told nothing.\n\t\t\tif (!this.#groupViews.has(view)) continue;",
		replace: "",
		tests: ["plugins/things/test/access.test.ts"],
	},
	{
		rule: "the sweep counts group views too",
		file: "plugins/things/access.ts",
		find: "this.#viewsAtSweep = this.#viewCount();",
		replace: "this.#viewsAtSweep = this.#views.size;",
		tests: ["plugins/things/test/access.test.ts"],
	},
	{
		rule: "a touched managing workspace makes a group view look anew (the manager check first)",
		file: "plugins/things/access.ts",
		find: "const managing = view.managing !== undefined && this.#isAtOrBelow(view.managing, touched.workspaces);",
		replace: "const managing = false;",
		tests: ["plugins/things/test/group-object.test.ts"],
	},
	{
		rule: "a group's presence is looked for where its lines and the caller's meet: the deeper of each pair",
		file: "plugins/things/reader.ts",
		find: "if (entry.pathText.startsWith(root.pathText)) meets.add(entry.workspace);",
		replace: "if (entry.pathText.startsWith(root.pathText)) meets.add(root.workspace);",
		tests: ["plugins/things/test/group-object.test.ts", "plugins/things/test/picker.test.ts"],
	},
	{
		rule: "the owner's picker check lets in only what the owner's list holds",
		file: "plugins/things/picker.ts",
		find: "				// Not in the owner's list (persons and groups): an agent comes in through its session's workspace.\n				return false;",
		replace: "				return true;",
		tests: ["plugins/things/test/picker.test.ts"],
	},
	{
		rule: "a sign-in unused for 400 days ends once due: at the start, and while the server runs",
		file: "plugins/sign-in/sign-ins.ts",
		find: "if (due !== undefined && due < now) {",
		replace: "if (due !== undefined && due < now - SIGN_IN_IDLE_MS) {",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "a sign-in unused for 400 days ends while the server runs, its links closed",
		file: "plugins/sign-in/sign-ins.ts",
		find: "					forget(ended);\n					continue;",
		replace: "					continue;",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "an issue wakes the idle routine waiting with no sign-in",
		file: "plugins/sign-in/sign-ins.ts",
		find: "known.set(id, { hash, principal: signedIn, lastUsed: now });\n\t\t\t\twake?.();",
		replace: "known.set(id, { hash, principal: signedIn, lastUsed: now });",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "the idle routine keeps one wait: no wait raced and left behind per issue",
		file: "plugins/sign-in/sign-ins.ts",
		find: "if (due !== undefined) await sleep(due - now + 1, ctx);",
		replace:
			"if (due !== undefined) await Promise.race([sleep(due - now + 1, ctx), new Promise((r) => { wake = () => r(null); })]);",
		tests: ["plugins/sign-in/test/sign-ins.test.ts"],
	},
	{
		rule: "a group view followed where a commit touched its presence keeps the managing workspace among what it looked at",
		file: "plugins/things/access.ts",
		find: "if (view.managing !== undefined) looked.add(view.managing);",
		replace: "",
		tests: ["plugins/things/test/group-object.test.ts"],
	},
	{
		rule: "a group view asked by a commit touching only workspaces looks where they meet again, with no read of it",
		file: "plugins/things/access.ts",
		find: "if (!byKeys.has(view) && !managing && meetings !== undefined) {",
		replace: "if (false) {",
		tests: ["plugins/things/test/access.test.ts", "plugins/things/test/group-object.test.ts"],
	},
	{
		rule: "a group's admission denies once its row is gone (its holders' info is the admitted row)",
		file: "plugins/things/group-object.ts",
		find: 'if (found === undefined || now === "none") return DENIED;',
		replace: 'if (now === "none") return DENIED;',
		tests: ["plugins/things/test/group-object.test.ts"],
	},
	{
		rule: "notes' list names a note once per note object: all again only when the names change",
		file: "plugins/notes/server.ts",
		find: "if (naming.names !== found.rows) naming = { names: found.rows, map: namedBy(found.rows) };",
		replace: "naming = { names: found.rows, map: namedBy(found.rows) };",
		tests: ["plugins/notes/test/server.test.ts"],
	},
	{
		rule: "a group's members are the rows as the query maps them: an unchanged member keeps its object",
		file: "plugins/things/group-object.ts",
		find: "members: members.value,",
		replace:
			"members: self.derive([members.value], ([{ rows, moreAfter }]) => ({ rows: rows.map((row) => ({ ...row })), moreAfter })),",
		tests: ["plugins/things/test/group-object.test.ts"],
	},
	{
		rule: "linking's check reads the link of each workspace above only",
		file: "plugins/things/store.ts",
		find: "for (const at of line.path.slice(0, -1)) {",
		replace: "await readAll(q.links.where, { thing }, ctx);\n\t\t\tfor (const at of line.path.slice(0, -1)) {",
		tests: ["plugins/things/test/workspace-object.test.ts"],
	},
	{
		rule: "useMessageText answers one function per language (rows keep their callbacks)",
		file: "plugins/things/texts.ts",
		find: "return useCallback((message: MessageData) => messageText(message, language), [language]);",
		replace: "return (message: MessageData) => messageText(message, language);",
		tests: ["plugins/notes/test/notes-view.test.ts"],
	},
	{
		rule: "useErrorText answers one function per language (useAction's run stays)",
		file: "plugins/things/texts.ts",
		find: "\t\t[text],\n\t);",
		replace: "\t\t[{}],\n\t);",
		tests: ["plugins/notes/test/notes-view.test.ts"],
	},
	{
		rule: "the plan check judges every read of a case on its own",
		file: "plugins/things/test/plans.ts",
		find: "for (const read of reads) {",
		replace: "for (const read of reads.slice(-1)) {",
		tests: ["plugins/things/test/plan-check.test.ts"],
	},
	// ERNDL-1245: families' consumers.
	{
		rule: "target §7: a make stores its input's `config` as the thing's first config",
		file: `${T}/make.ts`,
		find: 'const config = Object.hasOwn(input as object, "config") ? (input as { readonly config: unknown }).config : {};',
		replace: "const config = {};",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a make's `config: null` is stored, not taken for an absent config",
		file: `${T}/make.ts`,
		find: 'Object.hasOwn(input as object, "config") ? (input as { readonly config: unknown }).config : {}',
		replace: "(input as { readonly config?: unknown }).config ?? {}",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a make's first config is checked against the member's schema before any hook",
		file: `${T}/make.ts`,
		find: 'if (failed !== undefined) throw invalid("args", `things: config of',
		replace: 'if (false) throw invalid("args", `things: config of',
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a member's input is an object schema",
		file: `${T}/family.ts`,
		find: 'if (input.type !== "object" || input.properties === undefined) {',
		replace: "if (false) {",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a member's input `config` is its config schema itself, required",
		file: `${T}/family.ts`,
		find: 'if (config !== undefined && (config !== data.config || input.required?.includes("config") !== true)) {',
		replace: "if (false) {",
		tests: [`${T}/test/family.test.ts`],
	},
	{
		rule: "target §7: `migrate` comes after version 1",
		file: `${T}/family.ts`,
		find: "if (data.migrate !== undefined && data.version === 1) throw",
		replace: "if (false) throw",
		tests: [`${T}/test/family.test.ts`],
	},
	{
		rule: "target §7: the types refuse an input `config` that isn't the member's config",
		file: `${T}/family.ts`,
		find: "\t\t\t? unknown\n\t\t\t: ConfigRefused\n\t\t: ConfigRefused",
		replace: "\t\t\t? unknown\n\t\t\t: unknown\n\t\t: unknown",
		tests: [`${T}/test/family.test.ts`],
		types: true,
	},
	{
		rule: "target §7: a family's server functions answer a promise and take a context last",
		file: `${T}/family.ts`,
		find: "\t\t\t? S[K]\n\t\t\t: never\n\t\t: never;",
		replace: "\t\t\t? S[K]\n\t\t\t: S[K]\n\t\t: S[K];",
		tests: [`${T}/test/family.test.ts`],
		types: true,
	},
	{
		rule: "target §7: a member whose things would be made with a config it refuses is not installed",
		file: `${T}/family-members.ts`,
		find: "const refused = configRefused(item.value.data);",
		replace: "const refused = undefined as string | undefined;",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: `part(thing)` refuses a thing of another member",
		file: `${T}/family-config.ts`,
		find: "if (row === undefined || row.kind !== family || row.familyMember !== familyMember) {",
		replace: "if (row === undefined) {",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: an older config reads through the member's `migrate`",
		file: `${T}/family-config.ts`,
		find: 'return { kind: "current", config: data.migrate(row.config, row.version) };',
		replace: 'return { kind: "current", config: row.config };',
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a config written under a declaration the member's code can't read is not read",
		file: `${T}/family-config.ts`,
		find: 'if (fit === "other") return { kind: "unreadable" };',
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: `writeConfig` checks the config against the member's schema",
		file: `${T}/tree.ts`,
		find: "if (failed !== undefined) throw invalid(",
		replace: "if (false) throw invalid(",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: `writeConfig` stores the config under the member's declaration",
		file: `${T}/tree.ts`,
		find: 'fit === "current" ? { config } : { config, ...installed }',
		replace: "{ config }",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a config write never overwrites a config the member's code can't read",
		file: `${T}/tree.ts`,
		find: 'if (fit === "other") throw unreadableConfig(thing, familyMember, row, installed);',
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a config write is refused while the member isn't installed",
		file: `${T}/tree.ts`,
		find: "if (entry === undefined) throw notInstalled(familyMember);",
		replace: "if (entry === undefined) return null;",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a config written at a new version is a fact the answers carry, patched by key",
		file: `${T}/tree.ts`,
		find: 'if (fit !== "current") touched.facts.add(thing);',
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: an answer's facts change with its thing's member version (a bump with the same schema moves it alone)",
		file: `${T}/facts.ts`,
		find: "a.memberVersion === b.memberVersion &&",
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: an answer changes with its thing's member version",
		file: `${T}/rules.ts`,
		find: "if (a.familyMember !== b.familyMember || a.memberVersion !== b.memberVersion) return false;",
		replace: "if (a.familyMember !== b.familyMember) return false;",
		tests: [`${T}/test/family-config.test.ts`, `${T}/test/rules.test.ts`],
	},
	{
		rule: "target §7: a config the member's code can't read makes the thing not installed",
		file: `${T}/admission.ts`,
		find: 'if (fitOf(written, declared) !== "other") return true;',
		replace: "return true;",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: an install or an uninstall makes a new decision for the same answer",
		file: `${T}/admission.ts`,
		find: "return (now ? installedDecision : removedDecision)(answer, () =>",
		replace: "return installedDecision(answer, () =>",
		tests: [`${T}/test/admission.test.ts`],
	},
	{
		rule: "target §7: `familyMember` is undefined while the member is not installed",
		file: `${T}/thing-server.ts`,
		find: "const part = installed ? members.value.get(of.family)?.get(of.familyMember)?.value.part : undefined;",
		replace: "const part = members.value.get(of.family)?.get(of.familyMember)?.value.part;",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a thing's config is read only by a holder that reads it",
		file: `${T}/thing-server.ts`,
		find: "let config: Watchable<unknown> | undefined;",
		replace: "let config: Watchable<unknown> | undefined = liveConfig(self, of, configs.store, members);",
		tests: [`${T}/test/thing-server.test.ts`],
	},
	{
		rule: "target §7: a removed member's thing's delete waits for it",
		file: `${T}/store.ts`,
		find: 'if (!compatible && kinds.get(kind)?.value.family === "many") return undefined;',
		replace: "",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: a delete waits for a member that reads the thing's declaration",
		file: `${T}/store.ts`,
		find: 'const compatible = entry !== undefined && fitOf(written, declaredOf(entry.value)) !== "other";',
		replace: "const compatible = entry !== undefined;",
		tests: [`${T}/test/store.test.ts`, `${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a family's one thing is made once its member registers",
		file: `${T}/store.ts`,
		find: "\t\t\tawait resume(value, ctx);\n\t\t\tif (live !== undefined) await seeding.all(live);",
		replace: "\t\t\tawait resume(value, ctx);",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: a family's one thing waits, unreported, for its member",
		file: `${T}/one.ts`,
		find: "if (member === undefined) throw waiting(kind);",
		replace: "",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: a one thing's attempt failing after its member changed is made again with the new member",
		file: `${T}/one.ts`,
		find: "\t\t\t} catch (error) {\n\t\t\t\tif (!unchanged()) continue;",
		replace: "\t\t\t} catch (error) {",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: a one thing's failure is reported once per kind's and member's registrations",
		file: `${T}/one.ts`,
		find: "if (!failed.has(member)) {\n\t\t\t\t\tfailed.add(member);",
		replace: "if (!failed.has(NO_MEMBER)) {\n\t\t\t\t\tfailed.add(NO_MEMBER);",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: an unchanged pair's failure is not reported again",
		file: `${T}/one.ts`,
		find: "if (!failed.has(member)) {",
		replace: "if (true) {",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: a config its code can't read is reported where its admission finds it",
		file: `${T}/admission.ts`,
		find: "handles.value?.reportUnreadable(thing, familyMember, written, declared);",
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a config its code can't read is reported once per thing and declaration",
		file: `${T}/store.ts`,
		find: "if (reportedUnreadable.get(thing) === key) return;",
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a deleted thing's report is forgotten",
		file: `${T}/store.ts`,
		find: "reportedUnreadable.delete(row.thing);",
		replace: "",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: workers and pages read a family's installed members from the server",
		file: `${T}/kinds-view.ts`,
		find: "familyMembers: memberViews(members),",
		replace: "familyMembers: memberViews(members).slice(0, 0),",
		tests: [`${T}/test/server.test.ts`],
	},
	{
		rule: "target §7: `installed` follows the server's family members",
		file: `${T}/family-members.ts`,
		find: "installed: self.derive([members], ([table]) => memberViews(familyMembersIn(table, Kind))),",
		replace:
			"installed: self.derive([members], () => memberViews(familyMembersIn(members.value, Kind)).slice(0, 1)),",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a member's token finds only that member of its family at its version",
		file: `${T}/family-members.ts`,
		find: 'if (typeof wanted !== "string" && !isInstalledAs(wanted, Kind.name, item.value)) return undefined;',
		replace: "",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a part's functions are bound wherever it defines them",
		file: `${T}/family-config.ts`,
		find: "for (let at: object | null = part; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) {",
		replace: "for (let at: object | null = part; at === part; at = Object.getPrototypeOf(at)) {",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a bound function runs with its part as `this`",
		file: `${T}/family-config.ts`,
		find: "return member[name]!.call(member, config, ...args);",
		replace: "return member[name]!.call(undefined, config, ...args);",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a worker or page has no part for a thing the installed member can't read",
		file: `${T}/family-parts.ts`,
		find: 'if (fitOf({ version: memberVersion, fingerprint: memberFingerprint }, installed) === "other") return undefined;',
		replace: "",
		tests: [`${T}/test/family-parts.test.ts`],
	},
	{
		rule: "target §7: a page's listing reads each installed member once",
		file: `${T}/use-family-members.ts`,
		find: "const entry = byMember?.get(familyMember)?.get(plugin);",
		replace:
			"const entry = kind!.familyMembers.find((m) => m.familyMember === familyMember) && byMember?.get(familyMember)?.get(plugin);",
		tests: [`${T}/test/use-family-members.test.ts`],
	},
	{
		rule: "target §7: a worker or page uses the part of the plugin the server installed the member from",
		file: `${T}/family-parts.ts`,
		find: "partOf(table.get(kind.name)?.get(familyMember)?.get(installed.plugin), installed)",
		replace: "partOf([...(table.get(kind.name)?.get(familyMember)?.values() ?? [])][0], installed)",
		tests: [`${T}/test/family-parts.test.ts`],
	},
	{
		rule: "target §7: a worker's registry reports one plugin's second part of a member",
		file: `${T}/family.ts`,
		find: "\t\t\tif (byPlugin.has(plugin)) {",
		replace: "\t\t\tif (false) {",
		tests: [`${T}/test/family.test.ts`],
	},
	{
		rule: "target §7: a member's identity: this version declared otherwise is another member",
		file: `${T}/family.ts`,
		find: 'return written.version === installed.version && written.fingerprint === installed.fingerprint ? "current" : "other";',
		replace: 'return written.version === installed.version ? "current" : "other";',
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a newer version is not read as an older one",
		file: `${T}/family.ts`,
		find: 'if (written.version < installed.version) return "older";',
		replace: 'if (written.version !== installed.version) return "older";',
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a declaration's fingerprint is its config schema's alone (an input change keeps the things)",
		file: `${T}/family.ts`,
		find: "const members = { config: declared.config };",
		replace: "const members = { config: declared.config, input: (declared as { readonly input: Schema }).input };",
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a host uses only a part of the server's declaration (a rollout across hosts)",
		file: `${T}/family-parts.ts`,
		find: 'return entry !== undefined && fitOf(declaredOf(entry), installed) === "current" ? entry.part : undefined;',
		replace: "return entry?.part;",
		tests: [`${T}/test/family-parts.test.ts`, `${T}/test/use-family-members.test.ts`],
	},
	{
		rule: "target §7: a page shows a member's look only from a part of the server's declaration",
		file: `${T}/use-family-members.ts`,
		find: "const part = partOf(entry, { version: data.version, fingerprint }) as PagePart | undefined;",
		replace: "const part = entry?.part as PagePart | undefined;",
		tests: [`${T}/test/use-family-members.test.ts`],
	},
	{
		rule: "target §7: a thing records its member's declaration at the make",
		file: `${T}/make.ts`,
		find: "fingerprint: member.declared.fingerprint,",
		replace: 'fingerprint: "",',
		tests: [`${T}/test/family-config.test.ts`],
	},
	{
		rule: "target §7: a member's token finds only a member of its declaration",
		file: `${T}/family-members.ts`,
		find: "memberFingerprint(entry.data) === memberFingerprint(member.data)",
		replace: "true",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a union of tokens gets a union of rows",
		file: `${T}/family-members.ts`,
		find: 'type TokenRow<S, Member> = Member extends unknown ? FamilyMemberRow<S, MemberPart<Member, "server">> : never;',
		replace: 'type TokenRow<S, Member> = FamilyMemberRow<S, MemberPart<Member, "server">>;',
		tests: [`${T}/test/family-members.test.ts`],
		types: true,
	},
	{
		rule: "target §7: a callable a getter answers is bound",
		file: `${T}/family-config.ts`,
		find: 'if (typeof value === "function" || get !== undefined) names.add(name);',
		replace: 'if (typeof value === "function") names.add(name);',
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a one thing's attempt is keyed by the kind's registration, not its declaration",
		file: `${T}/one.ts`,
		find: "return this.#store.make.hooks().get(kind)?.value;",
		replace: "return this.#store.kinds().get(kind)?.value;",
		tests: [`${T}/test/store.test.ts`],
	},
	{
		rule: "target §7: a token's row types `server` as the family's functions, not the store's hooks",
		file: `${T}/family-members.ts`,
		find: "type FunctionsOf<Part> = Omit<Part, keyof ServerHooks<unknown>>;",
		replace: "type FunctionsOf<Part> = Part;",
		tests: [`${T}/test/family-members.test.ts`],
		types: true,
	},
	{
		rule: "target §7: a row read by name types `server` as the family's functions, not the store's hooks",
		file: `${T}/family-members.ts`,
		find: "export type FamilyMemberRow<S, Server = MemberFunctions<S, unknown>> = {",
		replace: "export type FamilyMemberRow<S, Server = FamilyMemberPart<S, unknown>> = {",
		tests: [`${T}/test/family-members.test.ts`],
		types: true,
	},
	{
		rule: "target §7: a row carries its member's own default ticks",
		file: `${T}/family.ts`,
		find: "return defaultTicks === undefined ? { version, makers } : { version, makers, defaultTicks };",
		replace: "return { version, makers };",
		tests: [`${T}/test/family-members.test.ts`],
	},
	{
		rule: "target §7: a member only a page names is not installed",
		file: `${T}/use-family-members.ts`,
		find: "\t\t\tinstalled: false,",
		replace: "\t\t\tinstalled: true,",
		tests: [`${T}/test/use-family-members.test.ts`],
	},
];

/** A check's outcome: whether it passed, and what it printed (for a failure's reason). */
type Outcome = { readonly passed: boolean; readonly output: string };

/** Runs `args` with Node in `app` (the copy's `apps/p4`): whether it exited 0, and its output. */
function run(app: string, args: readonly string[]): Promise<Outcome> {
	return new Promise((resolve) => {
		const child = spawn(process.execPath, args, { cwd: app, stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 });
		let output = "";
		child.stdout.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.stderr.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.on("exit", (code) => resolve({ passed: code === 0, output }));
	});
}

/** Type-checks `tests` in `app` (the copy's `apps/p4`) with the app's compiler options. */
async function typeCheck(app: string, tests: readonly string[]): Promise<Outcome> {
	const config = join(app, "tsconfig.mutation.json");
	await writeFile(config, JSON.stringify({ extends: "./tsconfig.json", include: [...tests, "src/api/v1/css.d.ts"] }));
	return run(app, [join(app, "../../node_modules/typescript/bin/tsc"), "--noEmit", "-p", config]);
}

/** Runs `tests` in `app` (the copy's `apps/p4`). */
function runTests(app: string, tests: readonly string[]): Promise<Outcome> {
	return run(app, [
		"--conditions=source",
		"--disable-warning=ExperimentalWarning",
		"--test",
		"--test-reporter=spec",
		...tests,
	]);
}

/** The check of `mutation`: its tests run, or type-checked for a rule of the types. */
function check(app: string, mutation: Mutation): Promise<Outcome> {
	return (mutation.types ? typeCheck : runTests)(app, mutation.tests);
}

/** Why a check failed, in a few lines: its type errors, or its failing tests and their errors. */
function reason(output: string): string {
	const lines = output.split("\n").filter((line) => /error TS\d+|✖|Error|assert/i.test(line));
	return lines
		.slice(0, 3)
		.map((line) => `           ${line.trim().slice(0, 200)}`)
		.join("\n");
}

/** The mutations this run makes: those `--rule=<rule>` names, else every one. */
const named = process.argv.filter((arg) => arg.startsWith("--rule=")).map((arg) => arg.slice("--rule=".length));
for (const rule of named) {
	if (!MUTATIONS.some((mutation) => mutation.rule === rule)) throw new Error(`mutations: no rule ${rule}`);
}
const RUN = named.length === 0 ? MUTATIONS : MUTATIONS.filter((mutation) => named.includes(mutation.rule));

const copy = await copyApp("p4");
// The type checks read the repository's compiler options too: the app's config extends the root's, which extends its
// base.
for (const config of ["tsconfig.json", "tsconfig.base.json"]) {
	await cp(fileURLToPath(new URL(`../../../../../${config}`, import.meta.url)), join(copy.app, "../..", config));
}
let survived: number | undefined;
try {
	survived = await mutate(copy.app);
} finally {
	await copy.remove();
}
if (survived === undefined) process.exitCode = 2;
else {
	console.log(`${RUN.length - survived} of ${RUN.length} mutations caught`);
	process.exitCode = survived === 0 ? 0 : 1;
}

/**
 * Applies each mutation in turn to the copy at `app` and runs its check: how many survived, or `undefined` when a check
 * fails on the unmutated copy (then no mutant can be judged: a broken copy would count every one of them caught).
 */
async function mutate(app: string): Promise<number | undefined> {
	const checks = new Map<string, Mutation>();
	for (const mutation of RUN)
		checks.set(`${mutation.types ? "types" : "tests"} ${mutation.tests.join(" ")}`, mutation);
	for (const [name, mutation] of checks) {
		const baseline = await check(app, mutation);
		if (!baseline.passed) {
			console.log(`BASELINE FAILS (${name}): no mutant can be judged\n${baseline.output}`);
			return undefined;
		}
	}
	console.log(`baseline: ${checks.size} checks pass on the unmutated copy`);
	let survivors = 0;
	for (const mutation of RUN) {
		const path = join(app, mutation.file);
		const source = await readFile(path, "utf8");
		const at = source.indexOf(mutation.find);
		if (at === -1 || source.indexOf(mutation.find, at + 1) !== -1)
			throw new Error(`${mutation.rule}: not found once in ${mutation.file}`);
		// Spliced in, not `String.replace` (whose replacement reads `$` patterns); read back to show it is what runs.
		const mutated = source.slice(0, at) + mutation.replace + source.slice(at + mutation.find.length);
		await writeFile(path, mutated);
		const applied = await readFile(path, "utf8");
		if (applied !== mutated || applied === source)
			throw new Error(`${mutation.rule}: not applied in ${mutation.file}`);
		const line = source.slice(0, at).split("\n").length;
		try {
			const outcome = await check(app, mutation);
			if (outcome.passed) survivors++;
			console.log(
				`${outcome.passed ? "SURVIVED" : "caught  "} ${mutation.rule} (${mutation.file}:${line}, applied)`,
			);
			if (!outcome.passed) console.log(reason(outcome.output));
		} finally {
			await writeFile(path, source);
		}
	}
	return survivors;
}
