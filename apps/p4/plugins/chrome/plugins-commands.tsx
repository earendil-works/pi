// The owner's plugin commands (target §21, "Commands and keys"; "Plugins"), handled at the page level by a page hold
// over the owner's `pi.control.plugins` (`PluginsCommandsHold`, beside the chip's), so only an owner has them: a person
// who isn't one never holds the object, and the hold mounts no handler. Plugins opens the Plugins page, as the chip
// does. Apply plugin changes has a handler only while the chip says plugins changed or one failed (what an apply would
// take): it runs the Plugins page's call (its refusal said in the base's failure notice), and the chip then says what
// is left or that the apply failed. Restart server has one only while a supervisor runs the server (where the Plugins
// page offers Restart): it asks first, in the Plugins page's confirm (`ConfirmSheet`), whose Restart restarts the
// server through the same call. The confirm opens from the hold's state once the handler ran: a pick in the command
// menu closes the menu before it runs the handler, so the confirm's sheet opens after the menu's closed and never
// closes with it. No default keys.

import type { FacetSelf } from "@earendil-works/p4/v1";
import type { ControlPlugins } from "@earendil-works/p4/v1/control";
import {
	type Command,
	ConfirmSheet,
	command,
	type Held,
	navigate,
	RestartAltIcon,
	ShapesIcon,
	UploadFileIcon,
	useAction,
	useCommand,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { chromePlugin } from "./plugin.ts";
import { PLUGINS_PAGE, useOwnerPlugins } from "./plugins-chip.tsx";

/** Plugins: opens the Plugins page (an owner's). */
export const OpenPlugins: Command = {
	id: chromePlugin.id("plugins"),
	title: messages.message("plugins"),
	icon: ShapesIcon,
};

/** Apply plugin changes: the Plugins page's apply (an owner's, while there is something to apply). */
export const ApplyPlugins: Command = {
	id: chromePlugin.id("apply-plugins"),
	title: messages.message("applyPluginChanges"),
	icon: UploadFileIcon,
};

/** Restart server: asks, then restarts (an owner's, while a supervisor runs the server). */
export const RestartServer: Command = {
	id: chromePlugin.id("restart-server"),
	title: messages.message("restartServer"),
	icon: RestartAltIcon,
};

/** Declares the owner's plugin commands from the chrome's web facet. */
export function pluginsCommands(self: FacetSelf): void {
	command(self, OpenPlugins);
	command(self, ApplyPlugins);
	command(self, RestartServer);
}

/** What the commands read of the owner's plugins: the chip's status and whether supervised. */
const COMMANDS_READ = ["status", "supervised"] as const;

/** The page hold (`pageHold`): the owner's plugins for the page's life, their commands' handlers once held. */
export function PluginsCommandsHold() {
	const plugins = useOwnerPlugins(COMMANDS_READ);
	return plugins.kind === "ready" ? <PluginsCommands held={plugins.held} /> : null;
}

/** The commands' handlers over the owner's held plugins, and Restart's confirm while asked. */
function PluginsCommands({ held }: { readonly held: Held<typeof ControlPlugins, typeof COMMANDS_READ> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [asked, setAsked] = useState(false);
	const { status, supervised } = held.data;
	const { apply, restart } = held.plain;
	const changed = status.kind === "changed" || status.kind === "failed";
	useCommand(OpenPlugins, () => navigate(PLUGINS_PAGE));
	useCommand(ApplyPlugins, changed ? () => action.run((ctx) => apply({}, ctx)) : undefined);
	useCommand(RestartServer, supervised ? () => setAsked(true) : undefined);
	return asked && supervised ? (
		<ConfirmSheet
			act={t("restart")}
			danger={false}
			data={{ "data-chrome-restart-confirm": "" }}
			onClose={() => setAsked(false)}
			onConfirm={(ctx) => restart({}, ctx)}
			text={t("restartWhat")}
			title={t("restartAsk")}
		/>
	) : null;
}
