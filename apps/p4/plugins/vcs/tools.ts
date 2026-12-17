// The agents' review tools, behind code mode in the namespace `review`: the session's comments, a new comment on lines
// of a file, a reply, a resolve. Each call holds `Vcs { session }` as the session's worker, so the server checks the
// machine rule (Work) where the call reaches a machine.

import { arr, bool, type Context, described, int, invalid, obj, opt, type SessionId, str } from "@earendil-works/p4/v1";
import type { Location } from "@earendil-works/p4/v1/harness";
import { type ConversationId, chord } from "@earendil-works/p4/v1/worker";
import { answered, defineTool, type HarnessTool } from "@earendil-works/p4/v1/worker/harness";
import { type Comment, CommentBody, CommentId, RepoPath, Side, Vcs } from "./contract.ts";

/** The tools' namespace; their installed names are `<namespace>__<verb>` (names.md). */
export const REVIEW_TOOLS = "review";

/** Where a conversation works now (`OpenHarness.location`); none when it works nowhere. */
export type LocationOf = (conversation: ConversationId, context: Context) => Promise<Location | undefined>;

/** The four tools for session `session`'s agents; `locationOf` finds the repository a new comment is in. */
export function reviewTools(session: SessionId, locationOf: LocationOf): readonly HarnessTool[] {
	return [commentsTool(session), commentTool(session, locationOf), replyTool(session), resolveTool(session)];
}

/** A comment as the tools answer it (see `toolComment`). */
const ToolComment = obj({
	comment: CommentId,
	thread: opt(CommentId),
	path: str(),
	side: Side,
	line: int(),
	endLine: int(),
	quote: str(),
	body: str(),
	author: str(),
	state: str(),
});

/** What a new comment or a reply answers: its id. */
const Made = obj({ comment: CommentId });

/** `review__comments`: the session's comments, the open ones by default. */
function commentsTool(session: SessionId) {
	return defineTool({
		name: "review__comments",
		description:
			"The session's review comments, oldest first: { comments: [{ comment, thread?, path, side, line, endLine, " +
			"quote, body, author, state }] }. A thread starts with a comment without `thread`; its replies name it. " +
			"`state` is open or resolved; people's drafts are theirs until they send them. Pass `all: true` for resolved " +
			"ones too.",
		parameters: obj({ all: opt(described(bool(), "Include resolved threads.")) }),
		structuredOutputSchema: obj({ comments: arr(ToolComment) }),
		execute: async ({ all }, _api, context) => {
			const rows = await chord(async (ctx) => (await ctx.get(Vcs, { session })).list({}, ctx), context);
			const shown = rows.filter((row) => row.state === "open" || (all === true && row.state === "resolved"));
			return answered({ comments: shown.map(toolComment) });
		},
	});
}

/** A comment as the tools answer it. */
function toolComment({ comment, parent, anchor, body, author, authorName, state }: Comment) {
	return {
		comment,
		// A reply's parent is its thread's start, a comment's id.
		...(parent === "" ? {} : { thread: parent as CommentId }),
		path: anchor.path,
		side: anchor.side,
		line: anchor.line,
		endLine: anchor.endLine,
		quote: anchor.quote.join("\n"),
		body,
		author: author.kind === "person" ? authorName : "agent",
		state,
	};
}

/** `review__comment`: a new comment on lines of a file, in the repository the calling conversation works in. */
function commentTool(session: SessionId, locationOf: LocationOf) {
	return defineTool({
		name: "review__comment",
		description:
			"Leave a review comment people see in the Changes pane, on lines `line` to `endLine` (1-based, both " +
			"included; `endLine` defaults to `line`) of file `path` (relative to the repository's root) as it is on disk " +
			"now (side new), or of the text before the changes (side old: line numbers of the old text, the diff's " +
			"left side). Point at code worth a person's attention: a risk, a question, an explanation of a change. " +
			"Answers { comment }.",
		parameters: obj({
			path: described(RepoPath, "The file, relative to the repository's root."),
			line: described(int({ min: 1 }), "The first line."),
			endLine: opt(described(int({ min: 1 }), "The last line (defaults to `line`).")),
			side: opt(described(Side, "new (the default): the file as it is now; old: the text before the changes.")),
			body: described(CommentBody, "What you say: Markdown."),
		}),
		structuredOutputSchema: Made,
		execute: async ({ path, line, endLine, side, body }, api, context) => {
			const location = await locationOf(api.conversationId, context);
			if (location === undefined)
				throw invalid("args", "vcs: this conversation works in no folder, so it has no repository to comment on");
			if ((side ?? "new") === "old")
				throw invalid(
					"args",
					"vcs: comment on side old from the Changes pane's diff; tools place comments on the new side",
				);
			const made = await chord(
				async (ctx) =>
					(await ctx.get(Vcs, { session })).comment(
						{ at: location, anchor: { path, side: "new", line, endLine: endLine ?? line }, body },
						ctx,
					),
				context,
			);
			return answered(made);
		},
	});
}

/** `review__reply`: a reply in a comment's thread. */
function replyTool(session: SessionId) {
	return defineTool({
		name: "review__reply",
		description: "Reply in the thread of comment `comment` (any comment of it). Answers { comment }.",
		parameters: obj({
			comment: described(CommentId, "A comment of the thread, from review__comments."),
			body: described(CommentBody, "What you say: Markdown."),
		}),
		structuredOutputSchema: Made,
		execute: async ({ comment, body }, _api, context) => {
			const made = await chord(
				async (ctx) => (await ctx.get(Vcs, { session })).reply({ comment, body }, ctx),
				context,
			);
			return answered(made);
		},
	});
}

/** `review__resolve`: resolves a thread, or opens it again. */
function resolveTool(session: SessionId) {
	return defineTool({
		name: "review__resolve",
		description:
			"Resolve the thread of comment `comment` once it is dealt with (`resolved: false` opens it again). " +
			"Answers {}.",
		parameters: obj({
			comment: described(CommentId, "A comment of the thread, from review__comments."),
			resolved: opt(described(bool(), "false opens the thread again; leave out to resolve.")),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ comment, resolved }, _api, context) => {
			await chord(
				async (ctx) => (await ctx.get(Vcs, { session })).resolve({ comment, resolved: resolved !== false }, ctx),
				context,
			);
			return answered({});
		},
	});
}
