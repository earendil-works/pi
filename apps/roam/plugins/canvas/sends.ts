// What a person's view of a board shows, sent on the server (`BoardKind.send`): delivered to the main agent of the
// session the board lives in, by the person who sent it. Who sent it is the call's principal (the person's signed-in
// link), never anything the request says. An entry kept from before names items (`CanvasSendData`); one sent now a
// region. It is placed as the server through the sessions plugin's `SessionControl` as an input of the plugin's own
// entry kind (`CanvasSend`); the model reads the person's sender block, then the selection in a `canvas-send` element
// naming the board.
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
	type PiRoamPrincipal,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type BoardId, CanvasSend, type CanvasSendData, type SendArgsV4 } from "./contract.ts";
import { messages } from "./messages.ts";

/** Where a send goes and what it reads: the board as its caller sees it, and the objects the kind's factory got. */
export type SendTarget = {
	/** The server's host: the send is delivered as the server, which alone `SessionControl` admits. */
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly workspace: WorkspaceId;
	readonly board: BoardId;
	/** What the caller gets where they see the board (`Gives`' answers): whether it lives there, and its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	/** The workspace kind of where they see it (`WorkspaceKindOf`): whether that is a session. */
	readonly place: Watchable<KindName | null>;
};

/**
 * Delivers what a person's view of board `board` shows (a region) and their note to the main agent of the session the
 * board lives in, by that person: refused for anyone but a person, for a board that lives in no session (or is seen
 * from elsewhere than where it lives), and for a person who may not send to that session's agents (also once Send goes
 * before the input is placed).
 */
export async function sent(
	{ host, workspace, board, given, place }: SendTarget,
	{ region, note, requestId }: SendArgsV4,
	ctx: Ctx<PiRoamPrincipal>,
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
			selection: { kind: "region", region },
			note: note ?? null,
		};
		await host.root(
			async (root) =>
				(await root.get(SessionControl, { session })).send(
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
