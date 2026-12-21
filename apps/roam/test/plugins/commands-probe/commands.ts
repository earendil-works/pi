// The commands probe's commands and the key changes of its person, Anna (the brief's traces, target §21 "Commands and
// keys"): the menu (`mod+k`, and `mod+shift+k` off a Mac), reload (`mod+r`, and Anna's `ctrl+l`), a new terminal (`mod+shift+t`, which
// Anna moves to `mod+t`), a terminal's clear (no default, Anna's `mod+k`), a sheet's save (`mod+enter`), jump (`mod+j`)
// beside save all (`mod+j mod+s`, also `mod+j e` and `mod+j escape`), a page-level two-step key ending in a Ctrl chord
// (`alt+k ctrl+r`), a pane key with a plain second step (`mod+; right`), bigger text (`mod+=`, repeating), smaller text (`mod+-` and `mod+shift+-`, which types Ctrl+_), open a session by its args (Anna's `mod+1` with good args, `mod+2`
// and the two-step `mod+j mod+o` with bad), move (`mod+m`, answering a page), remember (`mod+b`, a
// handler typed `void` whose arrow answers `true`), fail (`mod+u`, its promise
// rejecting), refuse (`mod+i`, a page action's failed `Result`), throw (`mod+y`, a
// synchronous throw), delete (Backspace, a plain key) and send
// (Enter, a widget's own key through `useKeyMatch`, which Anna moves to `mod+enter`). Data and types only.

import { obj, str } from "@earendil-works/pi-roam/v1";
import type { Command } from "@earendil-works/pi-roam/v1/web";
import type { KeyRulesValue } from "@earendil-works/pi-roam/v1/web/kit";
import { commandsProbePlugin } from "./plugin.ts";

/** The probe's texts: one title for all, no test reads them. */
export const messages = commandsProbePlugin.messages({ en: { title: "A probe's command" } });

const title = messages.message("title");

export const Open: Command = {
	id: commandsProbePlugin.id("open"),
	title,
	keys: ["mod+k", { key: "mod+shift+k", platform: "other" }],
};
export const Reload: Command = { id: commandsProbePlugin.id("reload"), title, keys: ["mod+r"] };
export const NewTerminal: Command = { id: commandsProbePlugin.id("new-terminal"), title, keys: ["mod+shift+t"] };
export const Clear: Command = { id: commandsProbePlugin.id("clear"), title };
export const Save: Command = { id: commandsProbePlugin.id("save"), title, keys: ["mod+enter"] };
export const Jump: Command = { id: commandsProbePlugin.id("jump"), title, keys: ["mod+j"] };
export const SaveAll: Command = {
	id: commandsProbePlugin.id("save-all"),
	title,
	keys: ["mod+j mod+s", "mod+j e", "mod+j escape"],
};
export const KeptChord: Command = { id: commandsProbePlugin.id("kept-chord"), title, keys: ["alt+k ctrl+r"] };
export const PaneRight: Command = {
	id: commandsProbePlugin.id("pane-right"),
	title,
	keys: ["mod+; right"],
};
export const Bigger: Command = { id: commandsProbePlugin.id("bigger"), title, keys: ["mod+="], repeats: true };
export const Smaller: Command = { id: commandsProbePlugin.id("smaller"), title, keys: ["mod+-", "mod+shift+-"] };
export const OpenSession: Command<{ readonly session: string }> = {
	id: commandsProbePlugin.id("open-session"),
	title,
	args: obj({ session: str() }),
};
export const Move: Command = { id: commandsProbePlugin.id("move"), title, keys: ["mod+m"] };
export const Remember: Command = { id: commandsProbePlugin.id("remember"), title, keys: ["mod+b"] };
export const Fail: Command = { id: commandsProbePlugin.id("fail"), title, keys: ["mod+u"] };
export const Refuse: Command = { id: commandsProbePlugin.id("refuse"), title, keys: ["mod+i"] };
export const Throw: Command = { id: commandsProbePlugin.id("throw"), title, keys: ["mod+y"] };
export const Delete: Command = { id: commandsProbePlugin.id("delete"), title, keys: ["backspace"] };
export const Send: Command = { id: commandsProbePlugin.id("send"), title, keys: ["enter"] };

/** Every command the probe declares, in its order. */
export const COMMANDS: readonly Command<unknown>[] = [
	Open,
	Reload,
	NewTerminal,
	Clear,
	Save,
	Jump,
	SaveAll,
	KeptChord,
	PaneRight,
	Bigger,
	Smaller,
	OpenSession,
	Move,
	Remember,
	Fail,
	Refuse,
	Throw,
	Delete,
	Send,
];

/** Anna's changes, her preference's; the Pi's file changes nothing. */
export const ANNA: KeyRulesValue = {
	admin: new Map(),
	pi: new Map(),
	person: new Map([
		[Reload.id, { add: ["ctrl+l"] }],
		[NewTerminal.id, { add: ["mod+t"], remove: ["mod+shift+t"] }],
		[Clear.id, { add: ["mod+k"] }],
		[Send.id, { add: ["mod+enter"], remove: ["enter"] }],
		[
			OpenSession.id,
			{
				add: [
					{ key: "mod+1", args: { session: "s1" } },
					{ key: "mod+2", args: { nope: 1 } },
					{ key: "mod+j mod+o", args: { nope: 1 } },
				],
			},
		],
	]),
};
