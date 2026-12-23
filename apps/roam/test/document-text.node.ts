// Who else edits a document's live text while a component test's page shows it: each edit by a client of its own of the
// machine's owner, at a place in the text, through the document's real object; what the text says, and what a comment's
// anchor names in it; and the fold of its ids (`src/things/text-fold.ts`), brought about as in a long history, by more
// deleted characters than the text has runs.

import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type TextAnchor,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { type LogState, stateOfSnapshot } from "../src/things/text-log.ts";
import { deleteOf, type Mutation } from "../src/things/text-mutations.ts";

export type Doc = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** What `doc` says on the server. */
export async function textOf(doc: Doc): Promise<string> {
	return (await stateOf(doc)).text.text.toString();
}

/** Another client replaces `from` to `to` (excluded) of `doc`'s text with `insert`; the rest keeps its ids. */
export async function replaces(doc: Doc, from: number, to: number, insert: string): Promise<void> {
	await edits(doc, ({ text: { ids } }, bunch) => {
		const mutations: Mutation[] = [];
		if (to > from) mutations.push(deleteOf(ids, from, to));
		if (insert !== "") {
			const after = from === 0 ? undefined : ids.at(from - 1);
			mutations.push([2, after?.bunchId ?? null, after?.counter ?? 0, bunch(), 0, insert]);
		}
		return mutations;
	});
}

/** Another client types `insert` at `doc`'s end. */
export async function types(doc: Doc, insert: string): Promise<void> {
	const { length } = await textOf(doc);
	await replaces(doc, length, length, insert);
}

/** Characters typed and deleted at once: as many mutations as make the owner measure the ids again, all runs of their own. */
const TYPED = 160;

/** Has `doc`'s ids folded, its text as it was: another client types at its end and deletes it. Answers the new lineage. */
export async function folds(doc: Doc): Promise<string> {
	const before = (await stateOf(doc)).lineage;
	await edits(doc, ({ text: { ids, text } }, bunch) => {
		const last = text.length === 0 ? undefined : ids.at(text.length - 1);
		return Array.from({ length: TYPED }, bunch).flatMap((id): Mutation[] => [
			[2, last?.bunchId ?? null, last?.counter ?? 0, id, 0, "~"],
			[4, id, 0, id, 0, 1],
		]);
	});
	const { lineage } = await stateOf(doc);
	if (lineage === before) throw new Error("folds: the owner kept the text's ids");
	return lineage;
}

/** The lineage `doc`'s ids are of now. */
export async function lineageOf(doc: Doc): Promise<string> {
	return (await stateOf(doc)).lineage;
}

/** The words `anchor` names in `doc`'s text now (`deleted` once all of them went), as the server's quote reads them. */
export async function quoted(doc: Doc, anchor: TextAnchor | null): Promise<string> {
	if (anchor === null) return "deleted";
	const { lineage, text } = await stateOf(doc);
	if (anchor.lineage !== lineage) throw new Error("quoted: an anchor of a lineage the text has left");
	const from = text.ids.indexOf({ bunchId: anchor.start[0], counter: anchor.start[1] }, "right");
	const to = text.ids.indexOf({ bunchId: anchor.end[0], counter: anchor.end[1] }, "left") + 1;
	return to > from ? text.text.sliceString(from, to) : "deleted";
}

/** `doc`'s text and ids now. */
function stateOf(doc: Doc): Promise<LogState> {
	return asOwner(async (ctx) =>
		stateOfSnapshot((await (await ctx.get(DocumentKind.contract, doc)).textOpen!({}, ctx)).snapshot),
	);
}

/** A new client's batch: what `made` makes of the text it opened, `bunch` naming its new ids. */
async function edits(doc: Doc, made: (now: LogState, bunch: () => string) => Mutation[]): Promise<void> {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(DocumentKind.contract, doc);
		const { client, snapshot } = await ref.textOpen!({}, ctx);
		let bunches = 0;
		const mutations = made(stateOfSnapshot(snapshot), () => `${client.toString(36)}.${(bunches++).toString(36)}`);
		const edited = await ref.textEdit!({ lineage: snapshot.lineage, client, seq: 1, mutations }, ctx);
		if (edited.kind !== "applied") throw new Error(`the edit was answered ${edited.kind}`);
	});
}

async function asOwner<T>(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const server = caseServer();
	return server.host.root(run, context, { principal: await owner(server, context) });
}
