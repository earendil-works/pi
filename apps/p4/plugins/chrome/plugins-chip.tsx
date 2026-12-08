// The owner's Plugins chip (target §21 "Super Admin", Plugins): a status in the top bar, its words shown ("1 plugin
// changed", "Restart needed", "Apply failed"; on a phone, compact, short ones: "1 change", "Restart", "Failed"; the
// full words always its accessible name), from the owner's `p4.control.plugins`, in the state `chipState` says, inside
// a link to the Plugins page: in Super Admin its Plugins tab (`/-/plugins?app=p4.admin.app`), anywhere else the coding
// app's (`/-/~plugins?app=p4.coding.app`, the chrome's `PluginsPage` under the app's header). The chrome can't import
// another plugin's files, so it builds the addresses from the apps' ids and pieces as data. A person who isn't an
// owner never holds the object (the frame's page hold asks only for an owner).

import { Chip, Link } from "@earendil-works/elanor-react";
import { AdminApp, CodingApp, ControlPlugins, type Reference } from "@earendil-works/p4/v1";
import {
	ErrorIcon,
	homePath,
	useDrawingApp,
	useHeld,
	useLinkHref,
	useLive,
	useMe,
	useMessages,
	useWatch,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { type ChipState, chipState } from "./chip-state.ts";
import { messages } from "./messages.ts";

/**
 * The owner's `p4.control.plugins`, the page's one reference; `undefined` for anyone else and while it
 * loads.
 */
export function useOwnerPlugins(): Reference<typeof ControlPlugins> | undefined {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Only an owner asks: the object admits nobody else, and a refused hold would be one more round trip per page.
	const ref = useHeld(ControlPlugins, owner ? {} : undefined);
	return useLive(ref);
}

/** The chip's state for the page: none for anyone but an owner. */
export function usePluginsChip(): ChipState {
	const plugins = useOwnerPlugins();
	const marks = useWatch(plugins?.marks);
	const failures = useWatch(plugins?.failures);
	if (marks === undefined || failures === undefined) return { kind: "none" };
	return chipState(marks, failures);
}

/** Super Admin's Plugins tab, in the home form (the app's id and the tab's key are Super Admin's, ERNDL-1274). */
const PLUGINS_TAB = homePath(["plugins"], { kind: "app", app: AdminApp });

/** The coding app's Plugins page, in the home form (the app's id and its piece are the coding app's). */
export const PLUGINS_PAGE = homePath(["~plugins"], { kind: "app", app: CodingApp });

/**
 * The chip, for a state that shows one: its icon and words, on a phone its icon alone; its words its accessible name
 * on both (a status takes its name from its label, not from its text, and the link around it takes the status's);
 * a click opens the Plugins page (a history step).
 */
export function PluginsChip({
	state,
	compact,
}: {
	readonly state: Exclude<ChipState, { readonly kind: "none" }>;
	/** A phone's: its icon and a short word ("1 change", "Restart"); the full words stay its name. */
	readonly compact: boolean;
}) {
	const { t } = useMessages(messages);
	const short =
		state.kind === "failed"
			? t("applyFailedShort")
			: state.kind === "restart"
				? t("restartShort")
				: t("changesShort", state.count);
	const linkHref = useLinkHref();
	const text =
		state.kind === "failed"
			? t("applyFailed")
			: state.kind === "restart"
				? t("restartNeeded")
				: t("pluginsChanged", state.count);
	const Icon = state.kind === "failed" ? ErrorIcon : WarningIcon;
	const to = useDrawingApp() === AdminApp ? PLUGINS_TAB : PLUGINS_PAGE;
	return (
		<Link data-plugins-link="" href={linkHref(to)}>
			<Chip.Root
				aria-label={text}
				data-plugins-chip={state.kind}
				density="compact"
				role="status"
				semantic={state.kind === "failed" ? "negative" : "warning"}
				variant="soft"
			>
				<Chip.Icon>
					<Icon />
				</Chip.Icon>
				<Chip.Label>{compact ? short : text}</Chip.Label>
			</Chip.Root>
		</Link>
	);
}

/**
 * The owner's page hold (`pageHold`): `p4.control.plugins` held for the page's life, so the chip shows
 * at once.
 */
export function OwnerPluginsHold() {
	useOwnerPlugins();
	return null;
}
