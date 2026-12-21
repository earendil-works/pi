// The transcript's command menu commands (target §21, "Commands and keys"). Stop run: the session's composer, which
// holds its conversation's feed, handles it while its agent works and the reader may stop it (the feed's `abort`, as
// the composer's own Stop), in its command scope, so with the focus in a session that isn't working Stop run isn't
// offered for another that is. It is not the composer's Stop (`composer-keys.ts`): that one is the field's Escape,
// listened for by the field alone; Stop run has no default key, since Escape everywhere else belongs to sheets, menus
// and popups (one bound here would stop a run where a person meant to close something); a person may add one. Detail
// level…: handled at the page level by the plugin's page hold (`DetailCommandHold`), a page of the four detail levels,
// the current one checked, a pick writing the person's `DetailLevel`. Compact context…: as Stop run, the composer's
// while the reader has Configure on its conversation, a page whose query is the instructions (pi's `/compact
// [instructions]`): its one item compacts, with what is typed as the instructions, through the composer's action on the
// feed, which keeps the feed held while the compaction is out (10-60 s), so leaving the session meanwhile cuts nothing.

import type { Context, FacetSelf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { Compact } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckIcon,
	type Command,
	CompressIcon,
	command,
	type Result,
	StopCircleIcon,
	useAction,
	useCommand,
	useMessages,
	VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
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

/** Compact context…: a page whose query is what the summary should keep. */
export const CompactContext: Command = {
	id: transcriptPlugin.id("compact"),
	title: messages.message("compactCommand"),
	icon: CompressIcon,
};

/** Declares the transcript's menu commands from its web facet. */
export function menuCommands(self: FacetSelf): void {
	command(self, StopRun);
	command(self, ChangeDetail);
	command(self, CompactContext);
}

/**
 * Stop run's handler for a composer: mounted with `stop`, the feed's `abort`, while the agent works and the reader may
 * stop it; none otherwise.
 */
export function useStopRun(stop: ((context: Context) => Promise<unknown>) | undefined): void {
	const action = useAction();
	useCommand(StopRun, stop === undefined ? undefined : () => action.run(stop));
}

/**
 * A compaction run through its holder's action on the feed (`useAction(feed.can.configure).overlap`), which keeps the
 * feed held while the call is out: its result.
 */
export type Compacting = (args: Compact) => Promise<Result<unknown>>;

/**
 * Compact context…'s handler for a composer: mounted with `compact` while the reader has Configure; none otherwise. A
 * refusal ("Nothing to compact yet") goes to `refused`, for the composer to say: the menu is closed by then. Every pick
 * calls `compact`, a second one while one is out too (the worker refuses it: "A compaction is already running"), so
 * `compact` runs through `overlap`, never `run`, which would drop it unsaid.
 */
export function useCompactContext(compact: Compacting | undefined, refused: (error: string) => void): void {
	useCommand(
		CompactContext,
		compact === undefined
			? undefined
			: () => ({
					page: (
						<CompactPage
							compact={(args) =>
								void compact(args).then((result) => {
									if (result.kind === "failed") refused(result.error);
								})
							}
						/>
					),
				}),
	);
}

/** Compact context…'s page: one item, compacting with the query as the instructions (none typed: none). */
function CompactPage({ compact }: { readonly compact: (args: Compact) => void }) {
	const { t } = useMessages(messages);
	const instructions = useCommandMenuQuery().trim();
	return (
		<CommandGroup title={messages.message("compactTitle")}>
			<CommandItem
				icon={CompressIcon}
				onPick={() => compact(instructions === "" ? {} : { instructions })}
				title={instructions === "" ? t("compactNow") : t("compactWith", instructions)}
			/>
		</CommandGroup>
	);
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
