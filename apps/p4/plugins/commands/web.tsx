// The commands plugin's web facet (target §21, "Commands and keys"): its own commands (`pi.commands.open`, the menu;
// `pi.commands.log-keys`, the key log), handled by the menu's page hold at the page level; the key changes in effect
// merged into the base's `KeyRules` (`key-rules.ts`); the command menu as the base's `CommandMenu` (where a handler's
// `{ page }` answer goes) and the key log as its `KeyLog`; the menu's parts and its button for other plugins
// (`CommandGroup`, `CommandItem`, `CommandMenuButton`, which the chrome places); the keys editor, a row in the person's
// settings (their Preferences, under Keyboard) and its sheet over any page (`keys-preference.tsx`,
// `keys-editor-hold.tsx`); and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { Components, command, componentOf, pageHold, pluginTitle, SearchIcon } from "@earendil-works/p4/v1/web";
import { CommandMenu } from "@earendil-works/p4/v1/web/kit";
import { preferenceView } from "@earendil-works/p4/v1/web/preferences";
import { CommandGroup, CommandItem, CommandMenuButton, LogKeys, OpenMenu } from "./contract.web.ts";
import { contributeKeyLog } from "./key-log.ts";
import { contributeKeyRules } from "./key-rules.ts";
import { KeysEditorHold } from "./keys-editor-hold.tsx";
import { KeysPreference } from "./keys-preference.tsx";
import { MenuButton } from "./menu-button.tsx";
import { menuChannel } from "./menu-channel.ts";
import { MenuHold } from "./menu-hold.tsx";
import { CommandGroupPart, CommandItemPart } from "./menu-parts.tsx";
import { messages } from "./messages.ts";
import { Keys } from "./own.ts";
import { commandsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: commandsPlugin.name, title: messages.message("plugin"), icon: SearchIcon });
	command(self, OpenMenu);
	command(self, LogKeys);
	contributeKeyRules(host);
	// The menu's hold, its phone button and the base's `CommandMenu` meet through one channel, the facet's.
	const channel = menuChannel();
	self.contribute(CommandMenu, {
		open: (page) => channel.ask({ kind: "page", page }),
		failed: (command, error) => channel.ask({ kind: "failed", command, error }),
	});
	contributeKeyLog(host);
	pageHold(self, function CommandMenuHold() {
		return <MenuHold channel={channel} />;
	});
	self.contribute(Components, [
		componentOf(CommandGroup, CommandGroupPart),
		componentOf(CommandItem, CommandItemPart),
		componentOf(CommandMenuButton, function CommandMenuButtonPart(props: { readonly onPress?: () => void }) {
			return <MenuButton channel={channel} onPress={props.onPress} />;
		}),
	]);
	pageHold(self, KeysEditorHold);
	preferenceView(self, {
		preference: Keys,
		title: messages.message("editorTitle"),
		group: messages.message("keysGroup"),
		component: KeysPreference,
	});
	self.contribute(Translations, messages.translations);
});
