// The terminals plugin's texts people read: its pane's, a machine's kept terminals in Settings, the server's refusals.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { terminalsPlugin } from "./plugin.ts";

/** The terminals plugin's texts, by key. */
export const messages = terminalsPlugin.messages({
	en: {
		title: "Terminals",
		loading: "Loading…",
		/** A terminal whose name another one has too: its name, then its number. */
		numbered: (name: string, number: number) => `${name} · ${number}`,
		/** A terminal with neither a name nor a title. */
		untitled: (number: number) => `Terminal ${number}`,
		/** Marks a terminal the session's agent opened. */
		byAgent: "Opened by the agent",
		terminals: "Terminals",
		/** The switcher's mark: another terminal printed or ended since the person last looked. */
		unseenOthers: "Another terminal has new output or ended",
		/** A terminal of the switcher's menu with output the person hasn't seen. */
		unseen: "new output",
		/** An ended terminal in the switcher's menu. */
		exitedShort: (code: number) => `exited ${code}`,
		endedShort: "ended",
		newTerminal: "New terminal",
		/** Open terminal, the command (`commands.ts`). */
		openTerminal: "Open terminal",
		/** The splitter between the terminal and the desktop's list of terminals. */
		resizeList: "Resize the list of terminals",
		/** New's tooltip: where the terminal opens ("This device · ~/webshop"). */
		newTerminalAt: (where: string) => `New terminal: ${where}`,
		/** The menu button beside New: its menu opens a terminal where the session works or on another machine. */
		newTerminalOn: "New terminal on another machine…",
		/** The empty pane's footer: where New opens. */
		opensAt: (where: string) => `Opens on ${where}`,
		newElsewhere: "On another machine…",
		/** A place in words: the machine's name, then the folder. */
		machineFolder: (machine: string, folder: string) => `${machine} · ${folder}`,
		machineGone: "a machine no longer here",
		empty: "No terminals in this session",
		/** The desktop's list with no terminal in it. */
		noTerminals: "No terminals",
		nowhere: "This session doesn't work on any machine.",
		kill: (number: number) => `Kill terminal ${number}`,
		remove: (number: number) => `Remove terminal ${number}`,
		/** The question before killing a terminal whose shell runs a job. */
		killTitle: (number: number) => `Kill terminal ${number}?`,
		killText: (program: string) => `${program} is running in this terminal. Killing the terminal ends it.`,
		/** Kill where the machine can't tell whether a program runs in front of the shell (Windows). */
		killUnknown: "A program might be running in this terminal. Killing the terminal ends it.",
		killAct: "Kill",
		/** A kill the machine didn't carry out: the program may still run. */
		killRefused: "The machine didn't stop the program; it may still be running. Try again.",
		/** The footer's state of an ended terminal. */
		exited: (code: number) => `Exited with code ${code}`,
		exitedUnknown: "Exited",
		startAgain: "Start again here",
		/** The footer's Fit: the terminal takes this view's size (another page sized it, or this one's box changed). */
		fit: "Fit to window",
		fitTitle: "Size the terminal to this window",
		/** The footer's state of a live terminal. */
		running: "Running",
		/** The footer of a terminal the person may watch but not use (Read alone on its machine), and why. */
		watching: "Watching only",
		watchingWhy: "Only people who can edit this session type in its terminals.",
		/** A machine's terminals in its Settings. */
		noKept: "No terminals of this Pi are running on this machine.",
		keptInSessions: "Terminals in sessions",
		keptLost: "Terminals not in a session",
		keptUnnamed: "A terminal",
		keptHiddenSession: "a session you can't see",
		keptArchived: (session: string) => `${session} (archived)`,
		/** A kept terminal's line: where it opened, then since when it runs or how it ended. */
		keptWhere: (folder: string, state: string) => `${folder} · ${state}`,
		keptSince: (time: string) => `since ${time}`,
		killKept: (name: string) => `Kill ${name}`,
		killKeptTitle: (name: string) => `Kill ${name}?`,
		killKeptText: "The program running in this terminal stops.",
		killKeptSession: (session: string) =>
			`The program running in this terminal stops, and the terminal leaves ${session}.`,
		connecting: "Connecting…",
		/** The footer, once the terminal can't be shown here (the view says why). */
		cantShow: "Can't be shown here.",
		unreachable: "The machine can't be reached now.",
		/** The hidden field that takes the terminal's keys, named for screen readers. */
		input: "Terminal input",
		keys: "Extra keys",
		ctrl: "Ctrl",
		alt: "Alt",
		esc: "Esc",
		tabKey: "Tab",
		up: "Up",
		down: "Down",
		left: "Left",
		right: "Right",
		paste: "Paste",
		/** The command menu's Paste (target §21, "Commands and keys"). */
		pasteCommand: "Paste into terminal",
		/** Reading the clipboard was refused: how to paste anyway. */
		pasteTouch: "The clipboard can't be read. Long-press the terminal to paste.",
		pasteKey: (key: string) => `The clipboard can't be read. Press ${key} in the terminal to paste.`,
		/** The agents' tool cards' words, with the call's line (`send 1: C-c`). */
		cardTerminal: (line: string) => `Terminal ${line}`,
		itemOpened: "Opened",
		/** A turn's terminal tool calls, counted: a part of the run's summary, first or later among its parts. */
		cardTerminals: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Used" : "used"} ${count === 1 ? "a terminal" : `terminals ${formatNumber(count)} times`}`,
		/** A tool card's link to the terminal its call used, by its window number. */
		cardTerminalTitle: (window: number) => `Terminal ${window}`,
		cardOpen: (title: string) => `Open ${title}`,
		/** The server's refusals. */
		restarting: "Terminals are restarting. Try again in a moment.",
		noKeptTerminals: "This machine can't keep terminals. Install or update its pi-env daemon.",
		/** A folder to open at that its machine can't place. */
		folderMissing: (path: string) => `There is no folder ${path} on this machine.`,
		notAFolder: (path: string) => `${path} is a file, not a folder.`,
		folderUnreadable: (path: string, why: string) => `The folder ${path} can't be read: ${why}`,
		noTerminal: "This terminal no longer exists.",
		noSignIn: "Open terminals in a browser where you're signed in.",
		notPresent: "You aren't in this session.",
		tooManyTerminals: (limit: number) => `The agents have ${limit} terminals running here already: close one first.`,
		notWorkedOn: "This session doesn't work on that machine.",
		windowEnded: "The program in this terminal has ended.",
		unknownKey: (key: string) => `${key} isn't a known key name.`,
		badPattern: "The pattern isn't a valid regular expression.",
		noWindow: (name: string) => `There is no terminal ${name} in this session.`,
		interrupted: "A restart interrupted this call, so it may or may not have taken effect.",
		// Its tools kind's title in Settings (`switchesPage`).
		toolsTitle: "Terminal tools",
		// Its tools kind's Settings (`switchesPage`): the note, what hiding it means, a row per switch.
		toolsNote: "Agents use the same terminals you see in the session's Terminals pane.",
		toolsHidden: "Disabled here: agents here and below get no terminal tools.",
		toolOpen: "Open terminals",
		toolOpenLine: "Agents can run a command when they open a terminal.",
		toolSend: "Type into terminals",
		toolSendLine: "Agents can run any command.",
		toolRead: "Read new output",
		toolCapture: "Read the screen and earlier output",
		toolList: "List terminals",
		toolClose: "Close terminals",
		toolCloseLine: "Stops running programs, including ones you started.",
	},
});
