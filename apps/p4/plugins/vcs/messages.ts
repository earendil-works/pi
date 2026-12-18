// The version control plugin's texts people read: the Changes pane's, its comments', and the server's refusals.

import { vcsPlugin } from "./plugin.ts";

/** The version control plugin's texts, by key. */
export const messages = vcsPlugin.messages({
	en: {
		title: "Changes",
		loading: "Loading…",
		refresh: "Refresh",
		nowhere: "This conversation works in no folder, so it has no changes to show.",
		noRepository: (folder: string) => `${folder} is in no repository this Pi can read.`,
		noBackend: "No version control plugin is turned on: turn on Git in Plugins.",
		/** The branch and the base it is compared with: "main ← feature". */
		branchOnBase: (branch: string, base: string) => `${branch} → ${base}`,
		detached: "Detached",
		noBase: "No base branch found",
		/** The range picker's entries. */
		allChanges: "All changes",
		uncommitted: "Uncommitted changes",
		commits: (count: number) => (count === 1 ? "1 commit" : `${count} commits`),
		stackCut: "Older commits are not listed.",
		pickHint: "Click a revision to see it alone, Shift-click another to see a span.",
		/** The summary line over the files. */
		filesChanged: (count: number) => (count === 1 ? "1 file changed" : `${count} files changed`),
		filesCut: "More files changed than are listed.",
		/** The navigator's name, and a folder's count of changed files in the file list. */
		files: "Files",
		fileCount: (count: number) => (count === 1 ? "1 file" : `${count} files`),
		manyFiles: "Many files changed: pick one in the file list to see its diff.",
		foldersInList: "New folders of many files are in the file list: pick a file there to see its diff.",
		allFiles: "All files",
		/** A patch too large to draw unasked, by its size in KB. */
		largeDiff: (size: number) => `This diff is large (${size} KB).`,
		showDiff: "Show diff",
		noChanges: "Nothing changed in this range.",
		unified: "Unified",
		split: "Split",
		layout: "Layout",
		allLines: "All lines",
		allLinesFor: (path: string) => `All lines in ${path}`,
		collapse: "Collapse",
		expand: "Expand",
		viewed: "Viewed",
		binary: "Binary file: no text to show.",
		patchCut: "This diff is too large to show whole: it ends here.",
		renamedFrom: (path: string) => `Renamed from ${path}`,
		noTextChange: "No change of the text (mode or name only).",
		/** The status letters of the file list. */
		statusAdded: "Added",
		statusModified: "Modified",
		statusDeleted: "Deleted",
		statusRenamed: "Renamed",
		statusCopied: "Copied",
		statusTypechange: "Type changed",
		/** Comments. */
		commentOn: (lines: string) => `Comment on ${lines}`,
		lineOne: (line: number) => `line ${line}`,
		lineSpan: (from: number, to: number) => `lines ${from}–${to}`,
		commentLabel: "Your comment",
		cancel: "Cancel",
		save: "Save",
		reply: "Reply",
		showMore: "Show more",
		showLess: "Show less",
		replyLabel: "Your reply",
		edit: "Edit",
		remove: "Remove",
		resolve: "Resolve",
		reopen: "Reopen",
		draft: "Draft",
		resolved: "Resolved",
		outdated: "Outdated",
		agent: "Agent",
		you: "You",
		send: (count: number) => (count === 1 ? "Send 1 comment" : `Send ${count} comments`),
		sendHint: "Your comments are drafts until you send them to the agent.",
		elsewhere: "Comments on files not in this range",
		openFile: "Open file",
		/** The transcript's row of sent comments. */
		sentComments: (count: number) => (count === 1 ? "1 review comment" : `${count} review comments`),
		/** Refusals. */
		noComment: "This comment is gone.",
		notYours: "Only its author can change this comment.",
		mayNotSend: "You may not send messages to this session's agent.",
		nothingToSend: "You have no comments to send.",
		tooLong: "These comments are too long to send at once: send fewer.",
		notPresent: "You are not in this session.",
		unreachable: "The machine can't be reached now.",
		// Its tools kind's title in Settings (`switchesPage`).
		toolsTitle: "Review tools",
		// Its tools kind's Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote:
			"Agents read the comments people leave in the Changes pane, comment on lines themselves, reply and resolve threads.",
		toolsHidden: "Disabled here: agents here and below get no review tools.",
		toolComments: "Read comments",
		toolComment: "Comment on lines",
		toolReply: "Reply to comments",
		toolResolve: "Resolve threads",
		toolResolveLine: "Also opens them again.",
	},
});
