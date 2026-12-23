// The texts of the things plugin's page components (Settings, Share, Add, Invite, Move): the
// plugin's own catalog, apart from the base's `messages.ts` (which `/v1` exports), so a live apply of the things
// plugin changes them with the components.

import { formatNumber, formatTime, type Rung } from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";

/** How `linkUntil` shows a link's expiry: one options object, so Chord keeps one formatter per reader's language. */
const UNTIL: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const SHORT_TIME: Intl.DateTimeFormatOptions = { timeStyle: "short" };
/** How a message joins a list of names: as English does ("A, B, and C"); each catalog joins in its own language. */
const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** The page components' messages, by key. */
export const page = thingsPlugin.messages(
	{
		en: {
			requestReviewRole: "Give role…",
			requestRoleTitle: (role: string) => `${role} access for an agent`,
			requestRoleBeneficiary: (asker: string) => `Role recipient: ${asker}`,
			requestRoleBeneficiaryHidden: "Role recipient: Agent (session name unavailable)",
			requestGiveRole: "Give role",
			requestRoleElectorate: "Who may answer: Admins of the requested workspace (or the owner if there are none).",
			requestRoleApproved: (role: string, place: string, name: string, at: number) => {
				const grant = place ? `${role} at ${place}` : role;
				return `${name ? `${name} approved ${grant}` : `Approved ${grant}`} · ${formatTime(at, SHORT_TIME)}`;
			},
			requestReviewElevation: "Review…",
			requestElevationTitle: "Admin for an agent",
			requestElevationLabel: "Admin",
			requestElevationAsks: (asker: string, place: string) => `${asker} asks for Admin at ${place}`,
			requestElevationAsksHidden: (place: string) =>
				`An agent (session name unavailable) asks for Admin at ${place}`,
			requestElevationEnds: "Ends",
			requestElevationHour: "In 1 hour",
			requestElevationTakeBack: "When I take it back",
			requestElevationMinutes: "In 15 minutes",
			requestElevationHours: "In 4 hours",
			requestElevationDay: "In a day",
			requestElevationWeek: "In a week",
			requestElevationRenewal: (lasted: string) => `Asked again: last time Admin was given ${lasted}.`,
			requestElevationLastedTakeBack: "until taken back",
			requestElevationLastedFor: (minutes: number) => {
				const span = (count: number, unit: string, one: string) =>
					count === 1 ? `for ${one}` : `for ${count} ${unit}s`;
				if (minutes < 60) return span(minutes, "minute", "a minute");
				if (minutes < 24 * 60) return span(Math.round(minutes / 60), "hour", "an hour");
				if (minutes < 7 * 24 * 60) return span(Math.round(minutes / (24 * 60)), "day", "a day");
				return span(Math.round(minutes / (7 * 24 * 60)), "week", "a week");
			},
			requestApprove: "Approve",
			requestElevationApproved: (place: string, name: string, until: number | null) => {
				const grant = place ? `Admin at ${place}` : "Admin";
				const end = until === null ? "until taken back" : `until ${formatTime(until, SHORT_TIME)}`;
				return `${name ? `${name} approved ${grant}` : `Approved ${grant}`} ${end}`;
			},
			requestReviewMake: "Make…",
			requestMakeTitle: (name: string) => (name ? `Make ${name}` : "Make a thing"),
			requestWhere: "Where",
			requestKind: "Kind",
			requestAnswered: "You already answered",
			requestSettled: "Settled",
			requestReadOnly: "Unavailable to answer",
			requestOtherType: "You can't answer this type of request from the Inbox yet.",
			questionCard: "Question",
			requestLoading: "Loading…",
			requestAgent: "Agent",
			requestTitle: "Request",
			requestAsked: "Agent sent a request",
			requestOpen: "Waiting for an answer",
			requestResolved: "Answered",
			requestDeclined: "Declined",
			requestExpired: "Expired",
			requestClosed: "Closed",
			requestAllow: "Allow",
			requestYes: "Yes",
			requestNo: "No",
			// Under a settled request's words: who declined it, who answered it (and what, when the card can say).
			requestDeclinedBy: (name: string) => `Declined by ${name}`,
			requestAnsweredBy: (name: string) => `Answered by ${name}`,
			requestAnsweredWith: (name: string, answer: string) => `${name} answered: ${answer}`,
			requestAnswerFailed: "Couldn't send your answer. Check the request and try again.",
			requestInvalidAnswer: "Enter an answer of 1 to 4,000 characters or select one of the offered answers.",
			questionAnswer: "Your answer",
			questionSubmit: "Submit",
			questionSubmitting: "Submitting…",
			requestDecline: "Decline",
			requestSendFailed: "Couldn't send your response. Check the request and try again.",
			name: "Name",
			rename: "Rename",
			opensWith: "Opens with",
			opensWithDefault: "Its default view",
			// Opens with's default where an Opens with above names an app (it holds below), and its two groups.
			opensWithAbove: (app: string) => `Inherited: ${app}`,
			// The Settings face's way up: the Settings of the place it is seen from, or of a place's parent.
			settingsUp: (place: string) => `${place} Settings`,
			archive: "Archive",
			setHere: "set here",
			fromNamed: (name: string) => `from ${name}`,
			fromAbove: "inherited",
			// An override thing living here that isn't the one in effect (the reader only manages it).
			notInEffect: "not in effect",
			showsThings: "Inherit things",
			showsThingsLine: (place: string) => `Off: nothing from ${place} is inherited here.`,
			// A workspace's Settings face (`workspace-settings.tsx`).
			searchPeople: "Search people and agents",
			/** A party's row in Share: the reader's own, and the mark of someone who has the place open now. */
			partyYou: (name: string) => `${name} (you)`,
			hereNow: "Here now",
			newHere: "New here",
			disabledHere: "Disabled here",
			hiddenHere: (count: number) => `Disabled here (${count})`,
			showHere: "Enable",
			showHereNamed: (name: string, source: string) => `Enable: ${name} (${source})`,
			thisPi: "This Pi",
			ownersOnly: "owners only",
			noneFoundHere: "Nothing matches.",
			topFixed: "The top of this Pi: it can't be moved or archived.",
			// A fixed thing's Settings line when its workspace kind words none (target §8, "Things a workspace is made
			// with").
			fixedLine: "Part of this workspace: it can't be removed or moved.",
			// A kept thing's line (target §8, "Kept things"), by the layer of its config file's entry.
			keptPi: (file: string) => `Set in this Pi's ${file}. Edit the file to change or remove it.`,
			keptAdmin: (file: string) => `Set by this machine's administrator in ${file}.`,
			keptOrganization: (file: string) => `Set by your organization in ${file}.`,
			// A thing device policy holds back (target §4, "Device policy"): a manager's row says why, beside Delete.
			blockedByPolicy: (by: string): string =>
				by === "organization" ? "Not allowed by your organization's policy" : "Not allowed by device policy",
			blockedChecking: "Being checked",
			blockedApplying: "Being applied",
			blockedUnapplied: (by: string): string =>
				by === "organization" ? "Your organization's policy can't be applied" : "Device policy can't be applied",
			blockedNotAppliedHere: (by: string): string =>
				by === "pi"
					? "Not applied here: set in pi.json"
					: by === "organization"
						? "Not applied here: set by your organization's policy"
						: "Not applied here: set by device policy",
			// What the config files fix on a seeded kind's thing (target §4, "a seeded kind's values and locks").
			lockedBy: (by: string): string =>
				by === "pi"
					? "Set in pi.json"
					: by === "organization"
						? "Set by your organization's policy"
						: "Set by device policy",
			defaultsFrom: (by: string, fields: readonly string[]): string =>
				by === "pi"
					? `Default from pi.json: ${LIST.format(fields)}`
					: by === "organization"
						? `Default from your organization's policy: ${LIST.format(fields)}`
						: `Default from device policy: ${LIST.format(fields)}`,
			notAvailable: "Not available",
			// An app drawing a place it can't show (`app-cannot-show.tsx`): its line and the ways on.
			appCannotShow: (app: string, place: string) => `${app} can't show ${place}.`,
			openDefault: "Open with its default",
			orOpenIn: "Or open it in:",
			more: "Load more",
			newIn: (name: string) => `New in ${name}`,
			// "+ New" (target §18): its button, the add sheet's parts, an override kind's row.
			recommendedHere: "Recommended here",
			places: "Places",
			things: "Things",
			// Where a place folds configuration kinds (a session): the fold's row, and a folded kind's row a search shows.
			configuration: "Configuration",
			configurationLine: "Usually set on a place above, so everything below gets it",
			configurationAside: (end: string) => `Configuration · ${end}`,
			make: "Make",
			nameMissing: "Give it a name.",
			nameTooLong: (max: number) => `Use at most ${max} characters for the name.`,
			// The make step's back control to the list of kinds, and a kind this reader may not make here.
			allKinds: "All kinds",
			notOffered: "You may not make this here.",
			// A make form's Private choice (`private-choice.tsx`).
			privateChoice: "Private",
			privateChoiceHint: "Only you and people you add see it.",
			search: "Search",
			// A place's things from above and an override's words.
			overrideHere: "Override here",
			nothingToAdd: "Nothing to add here.",
			remove: "Remove from here",
			removeFromThing: "Remove from this thing",
			delete: "Delete",
			cancel: "Cancel",
			invite: "Invite",
			makeGroup: "Make group",
			roleViewer: "Viewer",
			roleParticipant: "Participant",
			roleEditor: "Editor",
			roleAdmin: "Admin",
			inviteTitle: "Invite to",
			inviteNoteLabel: "Name",
			inviteNotePlaceholder: "Leo",
			inviteNoteLine:
				"The link's name for Admins here. A one-use link also suggests it to the newcomer as their name.",
			inviteOptions: "Options",
			inviteOptionsLine: (uses: string, valid: string) => `${uses} · valid for ${valid}`,
			inviteOptionsGroup: (line: string, group: string) => `${line} · into ${group}`,
			usesLine: (count: number) => (count === 1 ? "One use" : `${count} uses`),
			usesUnlimitedLine: "Unlimited uses",
			usesUnsetLine: "Number of uses not set",
			usesOne: "One use",
			expiresIn: "Valid for",
			days: (count: number) => (count === 1 ? "1 day" : `${count} days`),
			inviteGroup: "Also into a group",
			groupNone: "None",
			createLink: "Create link",
			inviteLinkAgain: "Its row under Share by link shows it again.",
			inviteLinkLocal: "This link works only on this device: this Pi has no address others can reach.",
			inviteLink: "The invite link",
			inviteLinkFor: (note: string) => `The invite link (${note})`,
			copy: "Copy",
			qrCodeLabel: "The invite link as a QR code",
			// Share (target §11, §18): its people, role menus, Why?, Add people, the links, Private.
			share: "Share",
			// The commands on a hosted view's target (`target-commands.tsx`).
			copyLink: "Copy link",
			/** Hands the link to the phone's share sheet; "Share…" gives people access here. */
			sendLink: "Send link…",
			shareCommand: "Share…",
			copyInviteLink: "Copy invite link…",
			inviteAs: "Copy a link that invites as",
			inviteDefaults: "unlimited uses, valid 1 day",
			inviteDefaultsAdmin: "one person, valid 1 day",
			shareOf: (name: string) => `Share ${name}`,
			peopleWithAccess: "People with access",
			shareByLink: "Share by link",
			shareByLinkNote: "For people not in this Pi yet: anyone with the link joins with its role.",
			inviteByLink: (name: string) => (name === "" ? "Invite someone new by link" : `Invite “${name}” by link`),
			newGroupNamed: (name: string) => (name === "" ? "New group" : `New group “${name}”`),
			addPeople: "Add access",
			addPeopleBack: "Back to Share",
			grantAccess: "Grant access",
			pickerRecipientType: "Recipient type",
			pickerPeople: "People",
			pickerAgents: "Agents",
			pickerSearchPeople: "Search people",
			pickerSearchGroups: "Search groups",
			pickerSearchSessions: "Search sessions",
			pickerSearchWorkspaces: "Search sessions or workspaces",
			pickerBrowseWorkspaces: "Browse by workspace",
			pickerAllSessions: "All sessions",
			pickerOtherSessions: "Other sessions",
			pickerBackToTab: (tab: string) => `Back to ${tab}`,
			pickerBackWorkspaces: "Back to workspaces",
			pickerBackSessions: "Back to sessions",
			pickerSessionStarted: (at: number) => `Started ${formatTime(at, UNTIL)}`,
			pickerSessionContext: (place: string, time: string) => `${place} · ${time}`,
			pickerMemberCount: (count: number) => (count === 1 ? "1 member" : `${formatNumber(count)} members`),
			pickerAgentScope: "Access applies to this session's main agent and subagents.",
			clearRecipientSearch: "Clear recipient search",
			addAgentPrivate:
				"Pi makes this session Private to limit who can use the agents' new access. Only Admins keep inherited access.",
			inviteLinkOpen: "Invite link",
			// Use inherited, with the role from above and where it is set (`useInheritedAbove` while that place loads).
			useInheritedFrom: (role: string, place: string) => `Use inherited (${role} from ${place})`,
			useInheritedAbove: (role: string) => `Use inherited (${role})`,
			// A role's words: its rung, then the plugin roles its row adds.
			roleList: (roles: readonly string[]) => roles.join(", "),
			// Share's Why? (`share-why.tsx`): the row that decides a party's role, by where it is set (here, on the thing
			// itself, at a place above) and whether an invite link set it.
			whyHere: (role: string, by: string) => `${role}, set here by ${by}`,
			whyThing: (role: string, by: string) => `${role}, set on this thing by ${by}`,
			whyAt: (role: string, place: string, by: string) => `${role}, set at ${place} by ${by}`,
			whyLinkHere: (role: string, maker: string) => `${role}, set here through an invite link from ${maker}`,
			whyLinkThing: (role: string, maker: string) =>
				`${role}, set on this thing through an invite link from ${maker}`,
			whyLinkAt: (role: string, place: string, maker: string) =>
				`${role}, set at ${place} through an invite link from ${maker}`,
			// An elevation giving the role (`elevated` is `elevatedHere` or `elevatedAbove`), and one beside a row's line.
			whyElevated: (role: string, elevated: string) => `${role}, ${elevated}`,
			whyAlsoElevated: (line: string, elevated: string) => `${line}; ${elevated}`,
			whyLimited: (line: string, role: string) => `${line}, limited to ${role} here`,
			elevatedHere: (by: string, until: number | null) =>
				`elevated here by ${by} ${until === null ? "until taken back" : `until ${formatTime(until, SHORT_TIME)}`}`,
			elevatedAbove: (place: string, by: string) => `elevated at ${place} by ${by}`,
			elevatedShort: "elevated",
			placeAbove: "a place above",
			takeBackElevation: "Take back Admin",
			// Who set a row or made a link, as the words after "by" (`useSetterText`): languages that inflect take that case.
			byAgent: "an agent",
			byRemoved: "someone removed",
			bySystemOwner: "the system, as an owner",
			bySystemMaker: "the system, as its maker",
			bySystemOwnAgents: "the system, as this place's own agents",
			byPlugin: (name: string) => `the plugin ${name}`,
			privateLabel: "Private",
			privateHint: "Inherited roles stop here; inherited Admins still come in.",
			privateTitle: "Make this place private?",
			privateLeaving: "These stop coming in:",
			privateNobody: "Nobody stops coming in.",
			privateAdmins: "Inherited Admins still come in.",
			privateGo: "Make private",
			// Share's open invite links and a link's sheet (`link-rows.tsx`).
			openLinks: "Open invite links",
			// Links used up or expired that brought people still here: kept so a revoke can take back what they gave.
			usedLinks: "Used invite links",
			linkThisPlace: "this place",
			linkUsed: (used: number, uses: number) => `${used} of ${uses}`,
			linkUnlimited: "unlimited",
			linkUsedUnlimited: (used: number) => `${used} of unlimited`,
			linkExpiresOn: (at: number) => `expires ${formatTime(at, UNTIL)}`,
			linkSheetLine: (target: string) => `Invite link · ${target}`,
			linkPointsTo: "Points to",
			linkExpires: "Expires",
			linkExpiresAt: (at: number) => formatTime(at, UNTIL),
			linkMadeBy: "Made by",
			linkJoins: "Joins group",
			linkCame: "Came through it",
			linkShow: "Show link",
			linkNotKept: "This link was made before links were kept to show again. Make a new one to share it again.",
			revoke: "Revoke",
			revokeOpen: "Revoke…",
			revokeLink: (name: string) => `Revoke “${name}”…`,
			revokeTitle: (name: string) => `Revoke “${name}”?`,
			revokeText: "Nobody can use it any more.",
			revokePeople: (count: number) =>
				count === 1 ? "Also revoke access for 1 person" : `Also revoke access for ${count} people`,
			revokePeopleLine: (names: readonly string[]) =>
				`${LIST.format(names)} ${names.length === 1 ? "loses" : "lose"} only what this link added: a role they have otherwise stays.`,
			revokePeopleGroupLine: (names: readonly string[], group: string) =>
				`${LIST.format(names)} ${names.length === 1 ? "loses" : "lose"} only what this link added (its role, the ${group} membership): what they have otherwise stays.`,
			revokeGoesLine: (names: readonly string[]) =>
				`${LIST.format(names)} came in only through this link and ${names.length === 1 ? "is" : "are"} removed from this Pi, ${names.length === 1 ? "their" : "with their"} sign-ins ended.`,
			// A row's sheet on a place's Settings face (`thing-row-sheet.tsx`, `share-rows.tsx`).
			open: "Open",
			hideHere: "Disable here",
			kindLivesIn: (kind: string, place: string) => `${kind} · lives in ${place}`,
			livesIn: (place: string) => `lives in ${place}`,
			deleteTitle: (name: string) => `Delete “${name}”?`,
			deleteOpen: "Delete…",
			deletePlaceText:
				"It goes with everything in it: the places below, and every thing living there, including ones you can't see. This can't be undone.",
			deleteNote: "Delete removes it for everyone, everywhere.",
			hideNote: (place: string) => `Disable here turns it off at this place and below; it stays in ${place}.`,
			hiddenOverride: "Disabled here: none of these apply here and below.",
			hiddenHereLine: (place: string) => `Inherited things disabled in ${place} and below`,
			showNote: "Enable brings it back here and below.",
			// A party's sheet in Share (`share-rows.tsx`).
			openPage: (name: string) => `Open ${name}'s page`,
			roleLabel: "Role",
			roleIn: (role: string, place: string) => `${role} in ${place}`,
			notHere: "Not here",
			removeNote: (name: string) =>
				`Removes the role here; ${name} stays in the Pi, with whatever they have elsewhere.`,
			removeThingNote: (name: string) => `Removes the role on this thing; ${name} keeps what they have elsewhere.`,
			notHereNote: (name: string, place: string, from: string) =>
				`${name} stops coming in to ${place} and keeps ${from}.`,
			ownerNote: "Owners reach every place.",
			// This Pi's overviews for its owners (`pi-overviews.tsx`).
			allGroups: "All groups",
			loadingGroups: "Loading groups…",
			noGroupsYet: "No groups yet. Create a group in Share.",
			allLinks: "All invite links",
			loadingLinks: "Loading invite links…",
			allLinksLine: "Open links by place, soonest to expire first.",
			noLinksYet: "No open invite links. Create one in Share.",
			allPeople: "All people",
			allPeopleLine: "Manage access and sign-ins for this Pi.",
			noPeopleYet: "Nobody but the owners yet.",
			noRoles: "No roles",
			rolesCount: (role: string, count: number) => (count === 1 ? `${role}` : `${role} · +${count - 1}`),
			signInsLastUsed: (at: number) => `Last used ${formatTime(at, UNTIL)}`,
			signInsCount: (count: number) => (count === 1 ? "1 sign-in" : `${formatNumber(count)} sign-ins`),
			signIns: "Sign-ins",
			noSignIns: "Not signed in",
			personSheetLine: (what: string) => `Person · ${what}`,
			roles: "Roles",
			roleNone: "Kept out",
			roleOnThing: (place: string, thing: string) => `${thing} in ${place}`,
			removeFromPlace: (name: string, place: string) => `Remove ${name} from ${place}?`,
			removeFromPlaceText: (name: string) =>
				`Removes the role there; ${name} stays in this Pi with whatever they have elsewhere.`,
			endSignIns: "End sign-ins",
			endSignInsTitle: (name: string) => `End ${name}'s sign-ins?`,
			endSignInsText: (name: string) =>
				`Every device signed in as ${name} is signed out at once. They stay in this Pi and can sign in again through an invite link.`,
			endSignInsAct: "End sign-ins",
			removeFromPi: "Remove from this Pi",
			removeFromPiTitle: (name: string) => `Remove ${name} from this Pi?`,
			removeFromPiText: (name: string) =>
				`${name}'s roles and group memberships go, their open invite links are revoked and their sign-ins end. What they made stays, and so do the roles they gave others.`,
			removeAct: "Remove",
			removeFromPiNote: "Remove takes them out of every place; what they made stays.",
			revokeDirectAccess: "Revoke direct access",
			revokeDirectAccessTitle: (name: string) => `Revoke direct access for ${name}?`,
			revokeDirectAccessText: (provider: string) =>
				`This removes the roles given to them directly across this Pi, on single things too. They may still have access through groups. Manage synced memberships in ${provider}.`,
			managedRosterPerson: (provider: string) => `Managed by ${provider}. Change organization membership there.`,
			managedRosterGroup: (provider: string) => `Managed by ${provider}. Change this group and its members there.`,
			ownerNotManaged: "Owners can't be removed or signed out. Remove them as owner first.",
			// Making a person an owner and removing one (`person-manage.tsx`, `OwnerAct`).
			makeOwner: "Make owner",
			makeOwnerTitle: (name: string) => `Make ${name} an owner?`,
			makeOwnerText: (name: string) =>
				`Owners can do everything on this machine, including its sign-ins and keys. ${name} will see every person and place, and can change all of it.`,
			makeOwnerAct: "Make owner",
			removeOwner: "Remove as owner",
			removeOwnerTitle: (name: string) => `Remove ${name} as owner?`,
			removeOwnerText: (name: string) =>
				`${name} loses the owner's powers and the Admin role in Global that comes with them. Their roles in places stay.`,
			removeOwnerAct: "Remove as owner",
			machineOwnerLine: "The owner of this machine: always an owner.",
			// The group page (`group-view.tsx`).
			removeFromGroup: (group: string) => `Remove from ${group}`,
			removeMemberNote: (name: string, group: string) =>
				`Removes ${name} from ${group}; they keep whatever they have elsewhere.`,
			// A member another source (a provider, a thing's share) keeps in: the removal takes only what was added here.
			removeMemberKeptNote: (name: string, group: string) =>
				`Takes out the membership added by hand; ${name} stays in ${group} through another source.`,
			// A member's sheet with nothing to do: their page isn't located from the place the group is seen from.
			memberNoPage: "Their page opens from a place you share with them.",
			usedIn: "Used in",
			roleInPlace: (place: string) => `Role in ${place}`,
			noRole: "No role",
			// Make group (`make-group.tsx`).
			groupName: "Group",
			groupManagedBy: (place: string) => `Group · managed by ${place}`,
			groupNote: (place: string) =>
				`${place}'s Admins add and remove its members. Give it a role here, or join it through an invite link.`,
			roleHere: "Role here",
			// Made, its role here refused: the group's page, where its role row sets one.
			openGroup: "Open the group",
			// A role's removal where the reader has no Share (`person-manage.tsx`).
			noShareHere: "You can't change roles there.",
			// The invite sheet (target §10, §18).
			inviteRole: "Their role",
			inviteTargetGone: "Not available any more",
			inviteUses: "Uses",
			usesNumber: "A number",
			usesUnlimited: "Unlimited",
			usesCount: "How many uses",
			hour: "1 hour",
			inviteAdminMany: "Everyone who opens this link becomes an Admin here.",
			inviteAdminManyThing: "Everyone who opens this link becomes an Admin of this thing.",
			previewAgentMachines: (names: readonly string[]) => `This session's agent works on: ${LIST.format(names)}`,
			// A thing's Settings face: its head's line, an inherited part's line, its groups.
			kindIn: (kind: string, place: string) => `${kind} · in ${place}`,
			kindFrom: (kind: string, place: string) => `${kind} · from ${place}`,
			inPlace: (place: string) => `in ${place}`,
			fromPlace: (place: string) => `from ${place}`,
			readOnlyFrom: (place: string) => `From ${place} · read only here`,
			hideFrom: (place: string) => `From ${place} · Disable here`,
			editWhereItLives: "Edit where it lives ›",
			manage: "Manage",
			moveOpen: "Move…",
			move: "Move",
			// The person and group pages (target §10) and the details in the person's own modal route.
			personView: "Person",
			groupView: "Group",
			owner: "Owner",
			you: "You",
			throughGroup: (name: string) => `through ${name}`,
			groups: "Groups",
			noGroups: "Not in any group.",
			members: "Members",
			noMembers: "Nobody in this group yet.",
			membersHidden: "You can't see who is in this group.",
			addMember: "Add member",
			// The group page's Delete question.
			deleteGroupText: (name: string, members: number) =>
				`${members === 0 ? `Nobody is in ${name}.` : members === 1 ? `Its member leaves ${name} and stays in this Pi.` : `Its ${members} members leave ${name} and stay in this Pi.`} The roles and open invite links of ${name} go. This can't be undone.`,
			// The reader's account rows (`account-rows.tsx`): Pi's Settings face's You group, their own page, their own
			// party sheet's way there.
			account: "Account",
			profile: "Profile",
			preferences: "Preferences",
			yourAccount: "Your account",
			managedByNamed: (name: string) => `Managed by ${name}`,
			managedElsewhere: "Managed by a workspace elsewhere",
			managedByOwners: "Managed by the owners",
			managedByProvider: (name: string) => `From ${name}`,
			addedByHand: "Added by hand",
			throughShare: "Through a share",
			fromSource: (name: string) => `From ${name}`,
			moveTitle: (name: string) => `Move ${name}`,
			moveTo: "Where it goes",
			moveHere: (name: string) => `Move to ${name}`,
			moveUp: "Up",
			moveConfirm: "Move",
			moveNothingLost: "What is inherited here and who is here stay as they are.",
			moveLostThings: (names: readonly string[]) => `Stops coming here: ${LIST.format(names)}`,
			moveUnseenThings: (count: number) =>
				count === 1 ? "1 more thing you can't see" : `${count} more things you can't see`,
			moveLostPeople: (names: readonly string[]) => `No longer here: ${LIST.format(names)}`,
			moveUnseenPeople: (count: number) => (count === 1 ? "1 more person" : `${count} more people`),
			moveGroupUses: (count: number) =>
				count === 1
					? "1 use of a group that can't be used there is removed"
					: `${count} uses of groups that can't be used there are removed`,
			moveChoices: (count: number, what: string, thing: string) => `${what}: ${count} here use ${thing}`,
			moveUnseenThing: "a thing you can't see",
			moveArchivedLeftOut: "Archived places below aren't counted.",
			// A thing row's ⋯, opening its sheet (its tap opens its Settings face or the thing).
			rowActions: (name: string) => `Actions for ${name}`,
		},
	},
	"page",
);

/** The page's word for each rung (`page`'s keys). */
export const RUNG_WORD = {
	viewer: "roleViewer",
	participant: "roleParticipant",
	editor: "roleEditor",
	admin: "roleAdmin",
} as const satisfies Record<Rung, string>;
