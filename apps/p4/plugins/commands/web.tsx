// The commands plugin's web facet (target §21, "Commands and keys"): its own commands (`pi.commands.open`, the menu;
// `pi.commands.log-keys`, the key log), handled by the menu's page hold at the page level; the key changes in effect
// merged into the base's `KeyRules` (`key-rules.ts`); the command menu as the base's `CommandMenu` (where a handler's
// `{ page }` answer goes) and the key log as its `KeyLog`; the menu's opener (`CommandMenuOpener`: a control opening
// it on a titled page), its parts and its button for other plugins (`CommandGroup`, `CommandItem`,
// `CommandMenuButton`, which an app places); the keys editor, a section of its own
// in the person's settings, Keyboard shortcuts (`keys-section.tsx`); and its texts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	Components,
	command,
	componentOf,
	KeyboardIcon,
	pageHold,
	pluginTitle,
	SearchIcon,
} from "@earendil-works/p4/v1/web";
import { CommandMenu } from "@earendil-works/p4/v1/web/kit";
import { preferenceSection } from "@earendil-works/p4/v1/web/preferences";
import {
	CommandGroup,
	CommandItem,
	CommandMenuButton,
	CommandMenuOpener,
	LogKeys,
	type OpenCommandMenu,
	OpenMenu,
} from "./contract.web.ts";
import { contributeKeyLog } from "./key-log.ts";
import { contributeKeyRules } from "./key-rules.ts";
import { KEYS_SECTION, KeysSection } from "./keys-section.tsx";
import { MenuButton } from "./menu-button.tsx";
import { menuChannel } from "./menu-channel.ts";
import { MenuHold } from "./menu-hold.tsx";
import { CommandGroupPart, CommandItemPart } from "./menu-parts.tsx";
import { messages } from "./messages.ts";
import { commandsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	pluginTitle(self, { plugin: commandsPlugin.name, title: messages.message("plugin"), icon: SearchIcon });
	command(self, OpenMenu);
	command(self, LogKeys);
	contributeKeyRules(host);
	// The menu's hold, its phone button and the base's `CommandMenu` meet through one channel, the facet's.
	const channel = menuChannel();
	self.contribute(CommandMenu, {
		open: (page) => channel.ask({ kind: "page", page, title: undefined }),
		failed: (command, error) => channel.ask({ kind: "failed", command, error }),
	});
	host.serve(CommandMenuOpener, { compose: (table) => table[0]?.value });
	self.contribute<OpenCommandMenu>(CommandMenuOpener, ({ title, page }) => channel.ask({ kind: "page", page, title }));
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
	preferenceSection(self, {
		name: KEYS_SECTION,
		title: messages.message("editorTitle"),
		icon: KeyboardIcon,
		component: KeysSection,
	});
	self.contribute(Translations, messages.translations);
});
