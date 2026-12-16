// A person's selection on a board, on the server (`BoardKind.send`): delivered to the main agent of the session the
// board lives in, by the person who sent it. Who sent it is the call's principal (the person's signed-in link), never
// anything the request says; which items it names is read from the board itself (only those still there). The harness
// places it (`SessionInputs`, as the server) as an input of the plugin's own entry kind (`CanvasSend`); the model reads
// the person's sender block, then the selection in a `canvas-send` element naming the board.
//
// As a Markdown document's comments (`markdown-documents/sends.ts`): Send on the session's agent is held until the
// input is placed, so Send withdrawn while the session's worker gets ready stops it, and so is the board's living in
// the session (moved out meanwhile, it stops too); a request id is the board's, so one board's send never passes for
// another's retry.

import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type P4Principal,
	type Reference,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { SessionInputs } from "@earendil-works/p4/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { type BoardId, CanvasSend, type CanvasSendData, type SendArgs } from "./contract.ts";
import { messages } from "./messages.ts";
import type { CanvasStore } from "./store.ts";

/** Where a send goes and what it reads: the board as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionInputs` admits. */
	readonly host: Pick<Host<P4Principal>, "root">;
	readonly workspace: WorkspaceId;
	readonly board: BoardId;
	readonly store: Reference<typeof CanvasStore>;
	/** What the caller gets where they see the board (`Gives`' answers): whether it lives there, and its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	/** The workspace kind of where they see it (`WorkspaceKindOf`): whether that is a session. */
	readonly place: Watchable<KindName | null>;
};

/**
 * Delivers a person's selection on board `board` to the main agent of the session the board lives in, by that person:
 * refused for anyone but a person, for a board that lives in no session (or is seen from elsewhere than where it
 * lives), for a person who may not send to that session's agents (also once Send goes before the input is placed), and
 * for a selection of items none of which is on the board any more.
 */
export async function sent(
	{ host, workspace, board, store, given, place }: SendTarget,
	{ selection, note, requestId }: SendArgs,
	ctx: Ctx<P4Principal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("canvas: only a person sends a selection");
	// Living in `workspace` itself, not coming down to it from above, and that a session.
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, board) ? answers[board] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name) throw livesInNoSession();
	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	// Held until the input is placed: Send withdrawn meanwhile (`null`: not let in on the agent thing), or the board
	// moved out of the session, stops it; `lost` says which.
	const lost = new AbortController();
	const watching = new AbortController();
	const stop = (why: "send" | "session") => () => {
		if (!watching.signal.aborted) lost.abort(why);
	};
	try {
		const sends = (now: { readonly ticks: readonly string[] } | null) => now?.ticks.includes("send") === true;
		// Its first answer once loaded (`undefined` until then).
		if (!sends(await until(access.answer, (now) => now !== undefined, ctx))) throw mayNotSend();
		// A watch that ends otherwise: the session's access, or the caller's view of the place, is gone.
		void until(access.answer, (now) => !sends(now), withAbortSignal(watching.signal, ctx)).then(
			stop("send"),
			stop("send"),
		);
		void until(
			given,
			(now) => (Object.hasOwn(now, board) ? now[board]!.depth : -1) !== 0,
			withAbortSignal(watching.signal, ctx),
		).then(stop("session"), stop("session"));
		const data: CanvasSendData = {
			board,
			name: answer.name,
			selection: await onBoard(store, board, selection, ctx),
			note: note ?? null,
		};
		await host.root(
			async (root) =>
				(await root.get(SessionInputs, { session })).submit(
					{
						text: sendText(data),
						author: { kind: "person", person: principal.person, name: principal.name },
						entry: { kind: CanvasSend.kind, data },
						// Per board: one board's send never passes for another's with the same id.
						requestId: `${board}:${requestId}`,
						whenBusy: "followUp",
					},
					root,
				),
			withAbortSignal(lost.signal, ctx),
		);
	} catch (error) {
		if (lost.signal.reason === "send") throw mayNotSend();
		if (lost.signal.reason === "session") throw livesInNoSession();
		throw error;
	} finally {
		watching.abort();
		access.release();
	}
	return null;
}

/**
 * `selection` as it stands on board `board`: a region as it is, items only those still there (refused when none is).
 */
async function onBoard(
	store: Reference<typeof CanvasStore>,
	board: BoardId,
	selection: SendArgs["selection"],
	ctx: Ctx<P4Principal>,
): Promise<CanvasSendData["selection"]> {
	if (selection.kind === "region") return selection;
	const items = await store.present({ board, items: selection.items }, ctx);
	if (items.length === 0) {
		throw invalid("args", `canvas: none of the selected items is on ${board} any more`, {
			message: messages.message("itemsGone"),
		});
	}
	return { kind: "items", items };
}

/** The refusal of a board that lives in no session seen here (moved out of it, also while its send waits). */
function livesInNoSession() {
	return invalid("args", "canvas: this board lives in no session seen here", {
		message: messages.message("noSession"),
	});
}

/** The refusal of a person who may not send to the session's agent. */
function mayNotSend() {
	return forbidden("canvas: you may not send to this session's agent", { message: messages.message("mayNotSend") });
}

/**
 * What the model reads of a selection: one element naming the board, then the items' ids or the region, and the note,
 * all escaped.
 */
function sendText({ board, name, selection, note }: CanvasSendData): string {
	const chosen =
		selection.kind === "items"
			? `<items>${selection.items.map(escaped).join(" ")}</items>`
			: `<region x="${selection.region.x}" y="${selection.region.y}" w="${selection.region.w}" h="${selection.region.h}"/>`;
	const lines = [chosen, ...(note === null ? [] : [`<note>${escaped(note)}</note>`])];
	return `<canvas-send board="${escaped(board)}" name="${escaped(name)}">\n${lines.join("\n")}\n</canvas-send>`;
}

/**
 * `text` safe inside a double-quoted attribute or an element of text the model reads: markup and quotes escaped, so
 * what a person or a board's name says can't close the element it stands in or open one of the harness's.
 */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
