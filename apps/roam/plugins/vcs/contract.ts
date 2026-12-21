// The version control plugin's contract (`@earendil-works/pi-roam/v1/vcs`): a repository's stack of revisions, ranges of it,
// changed files and patches as every backend answers them, a session's review comments, and `Vcs { session }`, the
// object people and the session's agents reach them through. Data only: every facet imports it.
//
// Nothing here is a backend's own word: a revision's id is opaque (a git commit's hash, a jj change id), the working
// copy is the stack's entry marked `working` (git's uncommitted changes, jj's `@`), and a range is two entries of the
// stack. The page parses patches itself (`patch.ts`): a unified diff is what every backend writes.

import {
	agentKind,
	arr,
	type Brand,
	bool,
	Caller,
	EpochMs,
	FolderPath,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { LocationInput, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { vcsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations.
export { messages } from "./messages.ts";

/** A revision's id as its backend writes it: opaque to everything but the backend. */
export const RevisionId = str({ min: 1, max: 200 });

/**
 * One entry of a stack: a commit, or the working copy (`working`: what is not committed yet); its short id as people
 * read it (`""` for the working copy), its title (a commit's first line), its author and when it was made (the
 * working copy: when the stack was read).
 */
export const Revision = obj({
	revision: RevisionId,
	kind: oneOf("commit", "working"),
	short: str({ max: 40 }),
	title: str({ max: 500 }),
	author: str({ max: 200 }),
	at: EpochMs,
});

/** One entry of a stack (see `Revision`). */
export type Revision = Static<typeof Revision>;

/** The most revisions a stack lists: a branch further from its base lists its newest ones and says so. */
export const STACK_MAX = 200;

/**
 * A repository as a review shows it: its root, the backend that reads it, the branch (`""`: none, a detached head),
 * the base it is compared against (the default branch where the branch left it; `null`: none found, the stack then
 * reaches back to the root commit or `STACK_MAX`), and its revisions from the working copy to the base, newest first
 * (the working copy first while it has changes); `cut`: older revisions left out past `STACK_MAX`.
 */
export const Stack = obj({
	root: FolderPath,
	backend: str({ min: 1, max: 60 }),
	branch: str({ max: 300 }),
	base: union([obj({ name: str({ max: 300 }), revision: RevisionId }), nul()]),
	revisions: arr(Revision, { max: STACK_MAX + 1 }),
	cut: bool(),
});

/** A repository as a review shows it (see `Stack`). */
export type Stack = Static<typeof Stack>;

/** What a folder is: in no repository a backend knows, or in one. */
export const StackRead = union([obj({ kind: lit("none") }), obj({ kind: lit("repository"), stack: Stack })]);

/** What a folder is (see `StackRead`). */
export type StackRead = Static<typeof StackRead>;

/**
 * A range of a stack: the changes from `from` to `to`, both entries of it and both included (`from` the older or the
 * same), as a pull request shows one commit, a span or all of them. Its diff goes from the revision before `from` (the
 * base for the oldest) to `to` (the working copy as it is on disk).
 */
export const VcsRange = obj({ from: RevisionId, to: RevisionId });

/** A range of a stack (see `VcsRange`). */
export type VcsRange = Static<typeof VcsRange>;

/** How a file changed. */
export const FileStatus = oneOf("added", "modified", "deleted", "renamed", "copied", "typechange");

/** How a file changed (see `FileStatus`). */
export type FileStatus = Static<typeof FileStatus>;

/** A path in a repository: relative to its root, `/`-separated whatever the machine's system. */
export const RepoPath = str({ min: 1, max: 4096 });

/**
 * A file a range changed: its path (after the change), its path before for a rename or copy, how it changed, its added
 * and removed lines (0 for a binary file), whether it is binary.
 */
export const ChangedFile = obj({
	path: RepoPath,
	previous: opt(RepoPath),
	status: FileStatus,
	additions: int({ min: 0 }),
	deletions: int({ min: 0 }),
	binary: bool(),
});

/** A file a range changed (see `ChangedFile`). */
export type ChangedFile = Static<typeof ChangedFile>;

/** The most files a range lists. */
export const FILES_MAX = 3000;

/** The fewest added files under a folder new in a range that make it one entry (`NewFolder`) instead of its files. */
export const NEW_FOLDER_FILES = 100;

/**
 * A folder a range made (none of it before the range) holding at least `NEW_FOLDER_FILES` files: one entry with its
 * count, in place of its files (generated output, a copied tree), which `files` with `folder` lists on demand.
 */
export const NewFolder = obj({ path: RepoPath, files: int({ min: 1 }) });

/** A folder a range made (see `NewFolder`). */
export type NewFolder = Static<typeof NewFolder>;

/**
 * The files a range changed and the new folders standing for theirs, each in path order; `cut`: more than `FILES_MAX`
 * files.
 */
export const ChangedFiles = obj({
	files: arr(ChangedFile, { max: FILES_MAX }),
	folders: arr(NewFolder, { max: FILES_MAX }),
	cut: bool(),
});

/** The files a range changed (see `ChangedFiles`). */
export type ChangedFiles = Static<typeof ChangedFiles>;

/** The most bytes of a file's patch: a longer one is cut at a line and says so. */
export const PATCH_MAX = 1024 * 1024;

/**
 * One file's patch for a range: a unified diff (git's form: `diff --git`, `---`, `+++`, hunks) with all its context
 * when `full`, else three lines; `cut`: longer than `PATCH_MAX`, cut at a line.
 */
export const FilePatch = obj({ text: str(), cut: bool() });

/** One file's patch for a range (see `FilePatch`). */
export type FilePatch = Static<typeof FilePatch>;

/** A comment's id, the plugin's own. */
export const CommentId = str<CommentId>({ min: 1, max: 64, pattern: "^[0-9a-f-]+$" });

/** A comment's id (see `CommentId`). */
export type CommentId = Brand<string, "pi.vcs.comment">;

/** The side of a diff a comment is on: the old text (removed lines and context) or the new one (added and context). */
export const Side = oneOf("old", "new");

/** The side of a diff (see `Side`). */
export type Side = Static<typeof Side>;

/** The most lines a comment quotes: its anchor's text, which finds it again. */
export const QUOTE_LINES_MAX = 50;

/** The most characters a comment says. */
export const COMMENT_MAX = 8000;

/** What a comment says: one to `COMMENT_MAX` characters. */
export const CommentBody = str({ min: 1, max: COMMENT_MAX });

/**
 * Where a comment is: a file of a repository on a machine, lines `line` to `endLine` (1-based, both included) of its
 * `side`, and their text (`quote`, as the commenter saw them: what finds the comment again when the lines moved), on
 * the range it was made on.
 */
export const Anchor = obj({
	machine: MachineId,
	root: FolderPath,
	path: RepoPath,
	side: Side,
	line: int({ min: 1 }),
	endLine: int({ min: 1 }),
	quote: arr(str({ max: 4000 }), { max: QUOTE_LINES_MAX }),
	range: VcsRange,
});

/** Where a comment is (see `Anchor`). */
export type Anchor = Static<typeof Anchor>;

/**
 * Where a comment stands: a person's `draft` (theirs until Send delivers it to the agent), `open` (sent, or the
 * agent's), `resolved`.
 */
export const CommentState = oneOf("draft", "open", "resolved");

/** Where a comment stands (see `CommentState`). */
export type CommentState = Static<typeof CommentState>;

/**
 * One comment of a session's review: its id, the comment it answers (`""`: none, it starts a thread; a reply shares
 * its thread's anchor), its anchor, what it says, who wrote it (and their name then), when, and its state.
 */
export const Comment = obj({
	comment: CommentId,
	parent: str({ max: 64 }),
	anchor: Anchor,
	body: str(),
	author: Caller,
	authorName: str({ max: 200 }),
	at: EpochMs,
	state: CommentState,
});

/** One comment of a session's review (see `Comment`). */
export type Comment = Static<typeof Comment>;

/**
 * A new thread's anchor as a person or an agent asks for it: its lines' place and text, on a range. Without `quote` the
 * server reads the lines of the new side from the file on disk (an agent's comment on the code as it is); without
 * `range`, it is on all of the stack's changes.
 */
export const NewAnchor = obj({
	path: RepoPath,
	side: Side,
	line: int({ min: 1 }),
	endLine: int({ min: 1 }),
	quote: opt(arr(str({ max: 4000 }), { min: 1, max: QUOTE_LINES_MAX })),
	range: opt(VcsRange),
});

/** A new thread's anchor (see `NewAnchor`). */
export type NewAnchor = Static<typeof NewAnchor>;

/**
 * A session's review, for a person or an agent present in the session: `comments`, every comment of the session,
 * oldest first (whole: a review holds tens); a repository's stack, a range's files and a file's patch, read anew on the
 * machine at each call where the caller may use it (the machine rule: Use for a person, Work for an agent); writes of
 * comments. `at` is where the review looks (a conversation's location as typed: the server places it, finds the
 * repository holding it and answers its root).
 */
export const Vcs = vcsPlugin.remote("review", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	// A present caller's admission carries no data.
	admission: obj({}),
	state: { comments: listOf(Comment) },
	methods: {
		/** The session's comments now, oldest first: the agents' read (a page follows `comments`). */
		list: method(obj({}), arr(Comment)),
		/** The repository holding `at`'s folder, as its backend reads it now; `none` outside any. */
		stack: method(obj({ at: LocationInput }), StackRead),
		/** The files `range` of `at`'s repository changed (`folder`: those under that folder alone). */
		files: method(obj({ at: LocationInput, range: VcsRange, folder: opt(RepoPath) }), ChangedFiles),
		/**
		 * File `path`'s patch for `range` (`previous`: its path before a rename or copy, as `files` answered it; `full`:
		 * every line of the file as context).
		 */
		patch: method(
			obj({ at: LocationInput, range: VcsRange, path: RepoPath, previous: opt(RepoPath), full: opt(bool()) }),
			FilePatch,
		),
		/**
		 * A new thread on `anchor` in `at`'s repository: a person's starts as a draft, an agent's open. Answers its id.
		 */
		comment: method(obj({ at: LocationInput, anchor: NewAnchor, body: CommentBody }), obj({ comment: CommentId })),
		/** A reply to comment `comment`'s thread, on its anchor: a draft or open as `comment` would be. */
		reply: method(obj({ comment: CommentId, body: CommentBody }), obj({ comment: CommentId })),
		/** Changes what the caller's own comment `comment` says. */
		edit: method(obj({ comment: CommentId, body: CommentBody })),
		/** Resolves comment `comment`'s thread (`resolved: false`: opens it again). Drafts stay drafts. */
		resolve: method(obj({ comment: CommentId, resolved: bool() })),
		/** Removes the caller's own comment `comment` (with its replies when it starts a thread). */
		remove: method(obj({ comment: CommentId })),
		/**
		 * Delivers the calling person's drafts to the session's main agent as their one message, each quoting its lines;
		 * they are open from then on. `requestId` makes a retry of the same send land once. Answers how many went.
		 */
		send: method(obj({ requestId: str({ min: 1, max: 100 }) }), obj({ sent: int({ min: 0 }) })),
	},
});

/** A comment as the agent reads it in a person's sent comments: its place, its lines' text, what it says. */
export type SentComment = {
	readonly comment: CommentId;
	readonly path: string;
	readonly side: Side;
	readonly line: number;
	readonly endLine: number;
	readonly quote: string[];
	readonly body: string;
	readonly reply?: true;
};

/**
 * A person's review comments in the transcript (`send`): the repository's root and the comments. Placed as an input by
 * the person who sent them; the main agent reads it as their message.
 */
export type ReviewCommentsData = {
	readonly root: string;
	// Mutable: an entry's data is a `JsonValue`, whose arrays are.
	readonly comments: SentComment[];
};

/** A person's review comments in a session's transcript (see `ReviewCommentsData`). */
export const ReviewComments = vcsPlugin.entry<ReviewCommentsData>("comments");

/** The review tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const REVIEW_SWITCHES = ["comments", "comment", "reply", "resolve"] as const;

/**
 * The review tools (`pi.vcs.tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents those
 * switched on (`toolSwitches`).
 */
export const ReviewToolsKind = vcsPlugin.thing("tools", toolSwitches(REVIEW_SWITCHES, "Review tools"));

/** The review tools' namespace: the review tools kind's; their installed names are `<namespace>__<verb>`. */
export const REVIEW_TOOLS = agentKind(ReviewToolsKind.name);
