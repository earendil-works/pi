// The plugin whose commands the keys editor's tests change, search and record keys for (test code): five commands, two
// of them on one key off a Mac, one with args. The tests draw this facet in their own page; the server has its manifest.

import { defineFacet, int, opt, plugin, type Schema, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, command } from "@earendil-works/pi-roam/v1/web";

/** The plugin's maker and its texts. */
const tools = plugin("roam-test-keys-tools");
const toolMessages = tools.messages({
	en: { terminal: "New terminal", clear: "Clear screen", find: "Find", save: "Save all", slot: "Go to slot" },
});

export const NewTerminal: Command = {
	id: tools.id("terminal"),
	title: toolMessages.message("terminal"),
	keys: ["mod+shift+t"],
};
// Written `ctrl`, where New terminal's is `mod`: off a Mac one press, so one key for the conflicts and the search.
export const Clear: Command = { id: tools.id("clear"), title: toolMessages.message("clear"), keys: ["ctrl+shift+t"] };
export const Find: Command = { id: tools.id("find"), title: toolMessages.message("find") };
export const Save: Command = { id: tools.id("save"), title: toolMessages.message("save") };
// Its args a slot, 1 to 5, or none (it asks), as Go to tab's: five keys, each handing its number.
export const Slot: Command<number | undefined> = {
	id: tools.id("slot"),
	title: toolMessages.message("slot"),
	args: opt(int({ min: 1, max: 5 })) as unknown as Schema<number | undefined>,
	keys: Array.from({ length: 5 }, (_, at) => ({ key: `mod+${at + 1}`, args: at + 1 })),
};

export default defineFacet((_host, self) => {
	for (const each of [NewTerminal, Clear, Find, Save]) command(self, each);
	command(self, Slot);
	self.contribute(Translations, toolMessages.translations);
});
