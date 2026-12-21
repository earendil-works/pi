// The review store on the server (`CommentsStore`): every session's review comments, keyed by (session, comment). It
// checks no caller: `Vcs` admits them and decides whose comment a change may touch.

import {
	and,
	arr,
	Caller,
	EpochMs,
	epochNow,
	epochPlus,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	type Tx,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Anchor, Comment, CommentId, CommentState } from "./contract.ts";
import { messages } from "./messages.ts";
import { vcsPlugin } from "./plugin.ts";

/** Every session's comments; their named query and every write. */
export const CommentsStore = vcsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Session `session`'s comments, oldest first. */
		comments: queries(Comment, { ofSession: obj({ session: SessionId }) }),
		/**
		 * A new comment in `session` (a thread's start without `parent`, else a reply on its thread's anchor), its state
		 * `state`; answers its id. A reply to a comment the session doesn't have is refused.
		 */
		add: method(
			obj({
				session: SessionId,
				parent: opt(CommentId),
				anchor: opt(Anchor),
				body: str(),
				author: Caller,
				authorName: str(),
				state: CommentState,
			}),
			obj({ comment: CommentId }),
		),
		/** Session `session`'s comments now, oldest first (index `by_time`: a session's comments, tens). */
		list: method(obj({ session: SessionId }), arr(Comment)),
		/** Comment `comment` of `session` as stored, refused when it is gone. */
		get: method(obj({ session: SessionId, comment: CommentId }), Comment),
		/** Changes what comment `comment` says. */
		edit: method(obj({ session: SessionId, comment: CommentId, body: str() })),
		/** Sets the state of `comment`'s whole thread: its start and every reply but drafts. */
		setThread: method(obj({ session: SessionId, comment: CommentId, state: CommentState })),
		/** Removes `comment` and, when it starts a thread, its replies. Safe to repeat. */
		remove: method(obj({ session: SessionId, comment: CommentId })),
		/** Opens `comments` (drafts sent). */
		open: method(obj({ session: SessionId, comments: arr(CommentId, { max: 500 }) })),
		/** Removes every comment of `session`. Safe to repeat. */
		clear: method(obj({ session: SessionId })),
	},
});

/** One row per comment. Index `by_time`: a session's comments in the order they were written. */
const Comments = vcsPlugin.table("comments", {
	version: 1,
	columns: {
		session: SessionId,
		comment: str<CommentId>(),
		parent: str(),
		anchor: json(Anchor, { version: 1 }),
		body: str(),
		author: json(Caller, { version: 1 }),
		authorName: str(),
		at: EpochMs,
		state: str<CommentState>(),
	},
	key: ["session", "comment"],
	indexes: { by_time: ["session", "at"] },
});

/** Serves `CommentsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CommentsStore, (_params, self) => {
		const comments = self.table(Comments);
		// Index `by_time`: the session fixed, then `at`.
		const ofSession = ({ session }: { session: SessionId }) =>
			query(Comments)
				.where((c) => eq(c.session, session))
				.orderBy((c) => c.at, "asc");
		/** When a comment of `session` written now was written: now, or just after its newest, so the order is kept. */
		const nextAt = async (tx: Tx, session: SessionId): Promise<EpochMs> => {
			const last = query(Comments)
				.where((c) => eq(c.session, session))
				.orderBy((c) => c.at, "desc");
			const [newest] = (await tx.page(comments, last, 1)).items;
			const now = epochNow();
			return newest === undefined || now > newest.at ? now : epochPlus(newest.at, 1);
		};
		const stored = async (tx: Tx, session: SessionId, comment: CommentId) => {
			const row = await tx.get(comments, { session, comment });
			if (row === undefined) throw noComment(comment);
			return row;
		};
		return {
			comments: self.queries(comments, { map: ({ session: _session, ...row }) => row }, { ofSession }),
			add: ({ session, parent, anchor, body, author, authorName, state }, ctx) =>
				self.tx(async (tx) => {
					const comment = uuidv7() as CommentId;
					let where = anchor;
					let thread = "";
					if (parent !== undefined) {
						const start = await stored(tx, session, parent);
						// A reply joins its thread's start: threads are one level deep.
						thread = start.parent === "" ? start.comment : start.parent;
						where = start.anchor;
					}
					// The contract's methods give one of the two: a thread's anchor, or the comment it answers.
					if (where === undefined) throw invalid("args", "vcs: a new thread needs an anchor");
					tx.put(comments, {
						session,
						comment,
						parent: thread,
						anchor: where,
						body,
						author,
						authorName,
						at: await nextAt(tx, session),
						state,
					});
					return { comment };
				}, ctx),
			list: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const found: Comment[] = [];
					for await (const { session: _session, ...row } of tx.rows(comments, ofSession({ session })))
						found.push(row);
					return found;
				}, ctx),
			get: ({ session, comment }, ctx) =>
				self.tx(async (tx) => {
					const { session: _session, ...row } = await stored(tx, session, comment);
					return row;
				}, ctx),
			edit: ({ session, comment, body }, ctx) =>
				self.tx(async (tx) => {
					await stored(tx, session, comment);
					tx.update(comments, { session, comment }, { body });
					return null;
				}, ctx),
			setThread: ({ session, comment, state }, ctx) =>
				self.tx(async (tx) => {
					const row = await stored(tx, session, comment);
					const start = row.parent === "" ? row.comment : (row.parent as CommentId);
					const ids = [start, ...(await repliesOf(tx, session, start))];
					for (const id of ids) {
						const each = await tx.get(comments, { session, comment: id });
						// A person's draft stays theirs: resolving a thread never sends it.
						if (each !== undefined && each.state !== "draft")
							tx.update(comments, { session, comment: id }, { state });
					}
					return null;
				}, ctx),
			remove: ({ session, comment }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(comments, { session, comment });
					if (row === undefined) return null;
					const replies = row.parent === "" ? await repliesOf(tx, session, comment) : [];
					for (const id of [comment, ...replies]) tx.delete(comments, { session, comment: id });
					return null;
				}, ctx),
			open: ({ session, comments: ids }, ctx) =>
				self.tx(async (tx) => {
					for (const comment of ids) {
						const row = await tx.get(comments, { session, comment });
						if (row?.state === "draft") tx.update(comments, { session, comment }, { state: "open" });
					}
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(comments, (c) => eq(c.session, session));
					return null;
				}, ctx),
		};

		/** The replies of thread `start` in `session` (index `by_time`: the session's comments, tens). */
		async function repliesOf(tx: Tx, session: SessionId, start: CommentId): Promise<CommentId[]> {
			const found: CommentId[] = [];
			for await (const row of tx.rows(
				comments,
				query(Comments).where((c) => and(eq(c.session, session), eq(c.parent, start))),
			))
				found.push(row.comment);
			return found;
		}
	});
}

/** The refusal of a comment the session doesn't have. */
export function noComment(comment: CommentId) {
	return invalid("args", `vcs: no comment ${comment}`, { message: messages.message("noComment") });
}
