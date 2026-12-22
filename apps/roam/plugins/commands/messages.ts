// The commands plugin's texts people see: its own commands' titles, the command menu's and the keys editor's texts.

import { formatTime } from "@earendil-works/pi-roam/v1";
import { commandsPlugin } from "./plugin.ts";

const RESULT_FORMATS = {
	time: { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
	date: { month: "short", day: "numeric" },
	year: { month: "short", day: "numeric", year: "numeric" },
} as const;

/** The English list of commands ("A, B, and C"): one formatter, made once. */
const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** The commands plugin's texts, by key. */
export const messages = commandsPlugin.messages({
	en: {
		// The command menu (`menu.tsx`, `menu-parts.tsx`, `go-to.tsx`, `menu-button.tsx`).
		open: "Command menu",
		logKeys: "Log key presses",
		search: "Search commands and places",
		searchPi: "Search Pi",
		searchShort: "Search Pi…",
		searchRoot: "Search commands, sessions, and documents…",
		placeholder: "Search…",
		close: "Close",
		commands: "Commands",
		resultTime: (at: number, format: keyof typeof RESULT_FORMATS) => formatTime(at, RESULT_FORMATS[format]),
		nothingFound: "Nothing found",
		searching: "Searching…",
		more: (title: string) => `More for ${title}`,
		changeKeys: "Change keys…",
		removeChip: (label: string) => `Back from ${label}`,
		// A command that failed (`failure-notices.tsx`): its title, then why.
		failed: (title: string, why: string) => `${title} didn't work: ${why}`,
		// The keys editor (`keys-section.tsx`, `keys-editor.tsx`, `command-list.tsx`, `command-keys.tsx`,
		// `key-recorder.tsx`, `keys-json.tsx`).
		editorTitle: "Keyboard shortcuts",
		editorSummary: (count: number) => (count === 1 ? "1 command changed by you" : `${count} commands changed by you`),
		editorSkipped: (count: number) => (count === 1 ? "1 change skipped" : `${count} changes skipped`),
		editorSearch: "Search commands",
		editorByKeys: "Search by pressing keys",
		editorPressKeys: "Press keys…",
		editorNoKey: "No key",
		editorFromPi: "From this Pi",
		editorFromPolicy: "From device policy",
		editorYours: "Yours",
		editorRemoveKey: (key: string) => `Remove ${key}`,
		editorAlso: (titles: readonly string[]) => `Also on: ${LIST.format(titles)}`,
		editorRemoved: (key: string) => `Removed: ${key}`,
		editorRestore: "Restore",
		editorRestoreKey: (key: string) => `Restore ${key}`,
		editorReset: "Reset",
		editorResetCommand: (command: string) => `Reset shortcuts for ${command}`,
		editorAdd: "Add a key",
		editorNewKey: "New key",
		editorRecordHint: "Press the keys, or type their names (mod+k s, escape). Pressing Escape cancels.",
		editorNotAKey: (reason: string) => `Not a key: ${reason}`,
		editorAddShort: "Add",
		editorCancel: "Cancel",
		editorSave: "Save",
		editorPiProblem: (reason: string) => `This Pi's keybindings.json is skipped: ${reason}`,
		editorPolicyProblem: (reason: string) => `The device policy's keybindings.json is skipped: ${reason}`,
		editorYourProblem: (reason: string) => `Your change is skipped: ${reason}`,
		editorFileHeld: (path: string, problems: string) =>
			`${path} can't be read: ${problems}. Its last good keys are in effect.`,
		editorFileUnread: (path: string, problems: string) => `${path} can't be read: ${problems}.`,
		editorFileKept: (path: string) => `${path} has an edit that can't be used; its last good keys are in effect.`,
		editorPiSkipped: (path: string, command: string, reason: string) =>
			`The keys for ${command} in ${path} are skipped: ${reason}`,
		editorUnknown: "No plugin provides this command",
		editorUnknownGroup: "Not provided by any plugin",
		editorOnly: (title: string) => `Showing ${title}`,
		editorShowAll: "Show all commands",
		editorNoMatch: "No command matches.",
		editorTools: "Import, export, edit as JSON",
		editorEditJson: "Edit as JSON",
		editorExport: "Export",
		editorImport: "Import",
		editorCopy: "Copy as JSON",
		editorUnreadable: (reason: string) => `That isn't a list of keys: ${reason}`,
		editorImportTitle: "Import keyboard shortcuts",
		editorImportNothing: "This import changes nothing.",
		editorReplace: "Replace",
		editorBackToDefaults: "back to its defaults",
		editorAdds: (keys: string) => `adds ${keys}`,
		editorRemoves: (keys: string) => `removes ${keys}`,
		editorWithArgs: (value: string) => `→ ${value}`,
		editorArgs: "Value",
		editorArgsNone: "None (the command asks)",
		editorArgsJson: "The JSON value the key passes to the command.",
		editorArgsJsonOptional: "The JSON value the key passes to the command. Leave it empty for none.",
		editorArgsNeeded: "This command needs a value",
		editorArgsRefused: (reason: string) => `The command doesn't take this value: ${reason}`,
		editorShowAllKeys: (count: number) => `Show all ${count} keys`,
		editorShowFewerKeys: "Show fewer keys",
	},
});
