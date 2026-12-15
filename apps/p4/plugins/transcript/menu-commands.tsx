// The transcript's command menu commands (target §21, "Commands and keys"). Stop run: the session's composer, which
// holds its conversation's feed, handles it while its agent works and the reader may stop it (the feed's `abort`, as
// the composer's own Stop), in its command scope, so with the focus in a session that isn't working Stop run isn't
// offered for another that is. It is not the composer's Stop (`composer-keys.ts`): that one is the field's Escape,
// listened for by the field alone; Stop run has no default key, since Escape everywhere else belongs to sheets, menus
// and popups (one bound here would stop a run where a person meant to close something); a person may add one. Detail
// level…: handled at the page level by the plugin's page hold (`DetailCommandHold`), a page of the four detail levels,
// the current one checked, a pick writing the person's `DetailLevel`.

import type { Context, FacetSelf } from "@earendil-works/p4/v1";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import {
	CheckIcon,
	type Command,
	command,
	StopCircleIcon,
	useAction,
	useCommand,
	useMessages,
	VisibilityIcon,
} from "@earendil-works/p4/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/p4/v1/web/commands";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { type Detail, DetailLevel } from "./detail.ts";
import { messages } from "./messages.ts";
import { transcriptPlugin } from "./plugin.ts";

/** Stop run: the agent's run in the session around the focus. */
export const StopRun: Command = {
	id: transcriptPlugin.id("stop-run"),
	title: messages.message("stopRun"),
	icon: StopCircleIcon,
};

/** Detail level…: a page of the detail levels. */
export const ChangeDetail: Command = {
	id: transcriptPlugin.id("detail"),
	title: messages.message("detailCommand"),
	icon: VisibilityIcon,
};

/** Declares the transcript's menu commands from its web facet. */
export function menuCommands(self: FacetSelf): void {
	command(self, StopRun);
	command(self, ChangeDetail);
}

/**
 * Stop run's handler for a composer: mounted with `stop`, the feed's `abort`, while the agent works and the reader may
 * stop it; none otherwise.
 */
export function useStopRun(stop: ((context: Context) => Promise<unknown>) | undefined): void {
	const action = useAction();
	useCommand(StopRun, stop === undefined ? undefined : () => action.run(stop));
}

/** The page hold: Detail level…'s handler, for the page's life. */
export function DetailCommandHold() {
	useCommand(ChangeDetail, () => ({ page: <DetailPage /> }));
	return null;
}

const LEVELS: readonly Detail[] = [1, 2, 3, 4];

/** Detail level…'s page: the levels matching the query, the current one checked; a pick writes the detail level. */
function DetailPage() {
	const [detail, set] = usePreference(DetailLevel);
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const action = useAction();
	return (
		<CommandGroup title={messages.message("detail")}>
			{LEVELS.filter((level) => rankLabel(query, t("detailLevel", level)) > 0).map((level) => (
				<CommandItem
					icon={level === detail ? CheckIcon : undefined}
					key={level}
					onPick={() => action.run((ctx) => set(level, ctx))}
					title={t("detailLevel", level)}
				/>
			))}
		</CommandGroup>
	);
}
