// The owner's Plugins chip (target §21, "Plugins"): the status of `pi.control.plugins` in the title bar, a link to the
// Plugins page. On a phone its words are short ones; the full words are always its accessible name.
// The chrome can't import another plugin's files, so it builds the addresses from the apps' ids and pieces as data.
// A person who isn't an owner never holds the object (the frame's page hold asks only for an owner).

import { Chip, Link } from "@earendil-works/elanor-react";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { ControlPlugins, type PluginsStatus } from "@earendil-works/p4/v1/control";
import {
	ErrorIcon,
	type Hold,
	homePath,
	type Read,
	useHeld,
	useLinkHref,
	useMe,
	useMessages,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { type ChromeWords, messages } from "./messages.ts";

/**
 * The owner's `pi.control.plugins`, the page's one reference, reading what `read` names; loading for anyone else (nothing
 * held).
 */
export function useOwnerPlugins<const R extends Read<typeof ControlPlugins>>(read: R): Hold<typeof ControlPlugins, R> {
	const owner = useOwner();
	// Only an owner asks: the object admits nobody else, and a refused hold would be one more round trip per page.
	return useHeld(ControlPlugins, owner ? {} : undefined, read);
}

/** Whether the person signed in is an owner: the ways into the Plugins page show only for one. */
export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** What the chip reads: the status the server works out. */
const CHIP = ["status"] as const;

/**
 * The chip's state for the page, as the server says it (one object while it says the same: the chrome's bars take it
 * as a prop); none for anyone but an owner, or while it isn't known.
 */
export function usePluginsChip(): PluginsStatus {
	const plugins = useOwnerPlugins(CHIP);
	return plugins.kind === "ready" ? plugins.held.data.status : NO_CHIP;
}

const NO_CHIP: PluginsStatus = { kind: "none" };

/** The coding app's Plugins page, in the home form (the app's id and its piece are the coding app's). */
export const PLUGINS_PAGE = homePath(["~plugins"], CodingApp);

/**
 * The chip, for a state that shows one: its icon and words, on a phone its icon alone; its words its accessible name
 * on both (a status takes its name from its label, not from its text, and the link around it takes the status's);
 * a click opens the Plugins page (a history step).
 */
export function PluginsChip({
	state,
	compact,
}: {
	readonly state: Exclude<PluginsStatus, { readonly kind: "none" }>;
	/** A phone's: its icon and a short word ("1 change", "Restart"); the full words stay its name. */
	readonly compact: boolean;
}) {
	const { t } = useMessages(messages);
	const short = chipShort(state, t);
	const linkHref = useLinkHref();
	const text = chipText(state, t);
	const Icon = state.kind === "failed" || state.kind === "policy" ? ErrorIcon : WarningIcon;
	return (
		<Link data-plugins-link="" href={linkHref(PLUGINS_PAGE)}>
			<Chip.Root
				aria-label={text}
				data-plugins-chip={state.kind}
				density="compact"
				role="status"
				semantic={state.kind === "failed" || state.kind === "policy" ? "negative" : "warning"}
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

/** A status in a phone's short words. */
export function chipShort(state: Exclude<PluginsStatus, { readonly kind: "none" }>, t: ChromeWords): string {
	switch (state.kind) {
		case "failed":
			return t("applyFailedShort");
		case "policy":
			return t("policyShort");
		case "restart":
			return t("restartShort");
		case "changed":
			return t("changesShort", state.count);
		case "updates":
			return t("updatesShort", state.count);
	}
}

/** A status in its full words. */
function chipText(state: Exclude<PluginsStatus, { readonly kind: "none" }>, t: ChromeWords): string {
	switch (state.kind) {
		case "failed":
			return t("applyFailed");
		case "policy":
			return t("policyProblem");
		case "restart":
			return t("restartNeeded");
		case "changed":
			return t("pluginsChanged", state.count);
		case "updates":
			return t("updatesAvailable", state.count);
	}
}

/**
 * The owner's page hold (`pageHold`): `pi.control.plugins` held for the page's life, so the chip shows
 * at once.
 */
export function OwnerPluginsHold() {
	useOwnerPlugins(CHIP);
	return null;
}
