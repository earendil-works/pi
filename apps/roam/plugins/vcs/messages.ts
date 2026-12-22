// The version control plugin's texts people read: the Changes pane's, its comments', and the server's refusals.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { vcsPlugin } from "./plugin.ts";

const SHORT: Intl.NumberFormatOptions = {
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
	useGrouping: false,
};

/** The version control plugin's texts, by key. */
export const messages = vcsPlugin.messages({
	en: {
		title: "Changes",
		loading: "Loading…",
		refresh: "Refresh",
		nowhere: "This conversation has no working folder, so there are no changes to show.",
		noRepository: (folder: string) => `${folder} isn't in a repository this Pi can read.`,
		noBackend: "No version control plugin is turned on: turn on Git in Plugins.",
		/** The comparison target beside the branch: feature → main. */
		branchBase: (base: string) => `→ ${base}`,
		detached: "Detached",
		noBase: "No base branch found",
		/** The range picker's entries. */
		allChanges: "All changes",
		uncommitted: "Uncommitted",
		/** The switch between the uncommitted changes and the branch's. */
		scope: "Changes to show",
		branchScope: "Branch",
		allCommits: (count: number) => `Show all ${count} commits`,
		commits: (count: number) => (count === 1 ? "1 commit" : `${count} commits`),
		stackCut: "Older commits aren't listed.",
		pickHint: "Click a revision to see it alone, or Shift-click another to see a range.",
		/** The summary line over the files. */
		filesChanged: (count: number) => (count === 1 ? "1 file changed" : `${count} files changed`),
		filesCut: "Not every changed file is listed.",
		/** The navigator's name, and a folder's count of changed files in the file list. */
		files: "Files",
		treeNumber: (value: number) => formatNumber(value, SHORT),
		addedLines: (n: number) => `Added: ${formatNumber(n)}`,
		removedLines: (n: number) => `Removed: ${formatNumber(n)}`,
		fileCount: (count: number) => (count === 1 ? "1 file" : `${formatNumber(count)} files`),
		manyFiles: "Many files changed: pick one in the file list to see its diff.",
		foldersInList: "Some new folders hold many files. Pick a file in the file list to see its diff.",
		allFiles: "All files",
		/** A patch too large to draw unasked, by its size in KB. */
		largeDiff: (size: number) => `This diff is large (${formatNumber(size)} KB).`,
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
		patchCut: "This diff is too large to show in full. It ends here.",
		renamedFrom: (path: string) => `Renamed from ${path}`,
		noTextChange: "The text didn't change, only the mode or name.",
		/** The status letters of the file list. */
		statusAdded: "Added",
		statusModified: "Modified",
		statusDeleted: "Deleted",
		statusRenamed: "Renamed",
		statusCopied: "Copied",
		statusTypechange: "Type changed",
		/** Comments: a comment form's heading and a line number's label, commenting on line `from` or lines `from` to `to`. */
		commentOn: (from: number, to: number) =>
			to > from ? `Comment on lines ${from}–${to}` : `Comment on line ${from}`,
		/** Where a comment is, alone (a thread's card, a sent comment). */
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
		notPresent: "You aren't in this session.",
		unreachable: "The machine can't be reached now.",
		// Its tools kind's title in Settings (`switchesPage`).
		toolsTitle: "Review tools",
		// Its tools kind's Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote: "Agents can review changes in the Changes pane. Your draft comments stay private until you send them.",
		toolsHidden: "Disabled here: agents here and below get no review tools.",
		toolComments: "Read comments",
		toolComment: "Comment on lines",
		toolReply: "Reply to comments",
		toolResolve: "Resolve threads",
		toolResolveLine: "Agents can also reopen resolved threads.",
	},
});

/** A line count in the file tree. Keep K and M across languages; localize the decimal separator. */
export function treeLineCount(t: ReturnType<typeof messages.in>, count: number): string {
	if (count < 1_000) return String(count);
	// 999.5K rounds to 1M, not 1000K.
	return count < 999_500 ? `${t("treeNumber", count / 1_000)}K` : `${t("treeNumber", count / 1_000_000)}M`;
}
