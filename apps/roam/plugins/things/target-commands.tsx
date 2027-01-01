// The commands on a hosted view's target (target §21, "Commands and keys"; §10, §18), handled by every registered view
// the host shows (`HostedShown` mounts `TargetCommands` in the view's command scope; a host drawing a view itself, the
// coding app's session frame, renders it there too), so they act on the view the focus is in: the session in the right
// pane, the thing open on the page. Copy link puts the target's link, absolute (under a framing host's link base, the
// host's; else at the Pi's public base, `usePublicHref`), on the clipboard, for any target, offered once the page
// knows that origin (the menu, open meanwhile, offers it then: it lists the handlers anew at each change). Share…
// opens the target's Share in its sheet (`ManageDialog`, as the rail's Share… and a row's sheet open it), for a place
// but Global (its people are the owners' overviews) or a thing, only where those menus have it: the reader may share the
// place, or the thing there, and its kind is shared on its own (its face's `share`, `useSharedAlone`);
// it opens from this component's state once the handler ran, and a pick in the command menu closes the menu before it
// runs the handler, so Share's sheet opens after the menu's closed and never closes with it. Copy invite link… answers
// a menu page of the roles a link may give (the invite sheet's four rungs); a pick makes an invite link with the
// invite sheet's defaults (unlimited uses, one for an Admin link, which the sheet would warn about; valid a day:
// `Workspace.invite`, Share's) to the place, or to the thing there, and
// copies it, absolute (the server's when the Pi has a public address); it has a handler only where Share… has one, so it isn't offered
// to anyone else. Pi Roam has no reset of a link: each invite is a link of its own, shown again and ended by Revoke in
// Share's open links.
// Copy link and an invite's pick each answer their call's promise (its own action, so one still out never makes the
// other busy): a refused clipboard write or invite is said in the base's failure notice, as nothing here draws the
// menu's closed page. No default keys.

import {
	type FacetSelf,
	type KindName,
	PI_WORKSPACE,
	RUNGS,
	type Rung,
	ThingKindsView,
} from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	type Command,
	type CommandResult,
	command,
	GroupIcon,
	LinkIcon,
	locatedThing,
	ManageDialog,
	PersonAddIcon,
	type Target,
	useAction,
	useCommand,
	useHeld,
	useLinks,
	useLocate,
	useMessages,
	usePublicHref,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { headingOf, InterfaceHeadings, ThingPages, thingFaceOf } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { LINK_VALID_MS, linkUses } from "./invite-dialog.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** Copy link: the target's link, absolute, to the clipboard. */
export const CopyLink: Command = { id: thingsPlugin.id("copy-link"), title: page.message("copyLink"), icon: LinkIcon };

/** Share…: the target's Share, in its sheet (a place but Global, or a thing). */
export const ShareTarget: Command = {
	id: thingsPlugin.id("share"),
	title: page.message("shareCommand"),
	icon: GroupIcon,
};

/** Copy invite link…: a menu page of the roles; a pick copies an invite link as that role (where the reader shares). */
export const CopyInviteLink: Command = {
	id: thingsPlugin.id("invite-link"),
	title: page.message("copyInviteLink"),
	icon: PersonAddIcon,
};

/** Declares the commands on a hosted view's target from the things plugin's web facet. */
export function targetCommands(self: FacetSelf): void {
	command(self, CopyLink);
	command(self, ShareTarget);
	command(self, CopyInviteLink);
}

/** What the invite reads of the place: nothing, only its ticks (Share invites). */
const NO_READ = [] as const;

/** `TargetCommands`' implementation: the handlers on `target`, and Share's sheet while asked (see the file's head). */
export function TargetCommandsView({ target }: { readonly target: Target }) {
	const links = useLinks();
	const publicHref = usePublicHref();
	const [sharing, setSharing] = useState(false);
	const hold = useWorkspace(target.workspace, NO_READ);
	// Each command's calls their own, so an invite still out never answers Copy link `busy`; an invite keeps the place
	// held while it is out (the menu page that picked it is gone by then).
	const copying = useAction();
	const inviting = useAction(hold.kind === "ready" ? hold.held : undefined);
	const share = hold.kind === "ready" ? hold.held.can.share : undefined;
	const thing = target.kind === "thing" ? target.thing : undefined;
	const shared = target.kind === "thing" || (target.kind === "workspace" && target.workspace !== PI_WORKSPACE);
	// The view this acts on shows the thing, so the page holds where it is already.
	const row = locatedThing(useLocate(target.kind === "thing" ? target : undefined));
	const sharedAlone = useSharedAlone(row?.kind);
	const mayShare = target.kind === "thing" ? row?.shares === true && sharedAlone : share !== undefined;
	// Offered once the Pi's public base is known (`usePublicHref`): before, a link could name the page's local address.
	useCommand(
		CopyLink,
		publicHref === undefined
			? undefined
			: () => {
					const href = publicHref(links.href(target));
					return copying.run(() => navigator.clipboard.writeText(href));
				},
	);
	useCommand(ShareTarget, shared && mayShare ? () => setSharing(true) : undefined);
	useCommand(
		CopyInviteLink,
		shared && mayShare && share !== undefined
			? () => ({
					page: (
						<InvitePage
							invite={(role) =>
								inviting.run(async (ctx) => {
									const link = await share.invite(
										{
											role,
											uses: linkUses(role),
											expires: LINK_VALID_MS,
											...(thing === undefined ? {} : { target: { thing } }),
										},
										ctx,
									);
									await navigator.clipboard.writeText(new URL(link.url, location.origin).href);
								})
							}
						/>
					),
				})
			: undefined,
	);
	return sharing ? (
		<ManageDialog onClose={() => setSharing(false)} thing={thing} workspace={target.workspace} />
	) : null;
}

/** What a kind's Share may need of the kinds' data: the plugin that owns its interface. */
const OWNERS = ["interfaces"] as const;

/**
 * Whether things of `kind` are shared on their own (`thingFaceOf`'s `share`). Every view shown mounts this, so the
 * kinds' data, large and a wave of its own, is held only for a kind whose interface may decide it, never for a
 * document (`useThingFaces` always holds it).
 */
function useSharedAlone(kind: KindName | undefined): boolean {
	const shown = useRegistry(ThingPages)?.get(kind ?? "")?.value;
	const headings = useRegistry(InterfaceHeadings);
	const named = shown?.face?.share === undefined ? shown?.info.interface?.name : undefined;
	const kinds = useHeld(ThingKindsView, named === undefined ? undefined : {}, OWNERS);
	const owner = named !== undefined && kinds.kind === "ready" ? kinds.held.data.interfaces[named]?.plugin : undefined;
	const heading = named === undefined || headings === undefined ? undefined : headingOf(headings, named, owner);
	return kind !== undefined && thingFaceOf(shown, heading).share;
}

/** Copy invite link…'s page: the roles a link may give, matching the menu's query; a pick runs `invite` with one. */
function InvitePage({ invite }: { readonly invite: (role: Rung) => CommandResult }) {
	const { t } = useMessages(page);
	const query = useCommandMenuQuery();
	return (
		<CommandGroup title={page.message("inviteAs")}>
			{RUNGS.filter((role) => rankLabel(query, t(RUNG_WORD[role])) > 0).map((role) => (
				<CommandItem
					hint={t(role === "admin" ? "inviteDefaultsAdmin" : "inviteDefaults")}
					icon={PersonAddIcon}
					key={role}
					onPick={() => invite(role)}
					title={t(RUNG_WORD[role])}
				/>
			))}
		</CommandGroup>
	);
}
