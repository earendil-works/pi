// The skill mention type on the page (target §18, "Mentions on the page"): the composer's `@` source of skills.
// Only in the composer's own place (a chip's place adds none; cmd+K opens none). The list is held as the person: the
// machine rule decides. Skills whose file keeps them out of the agent's prompt are offered too: a person may name one.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { BuildIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceItem, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import {
	type ListedProps,
	LocatedSource,
	NothingFound,
	useListed,
	useReportListed,
	useSwitchesInEffect,
} from "./composer-place.tsx";
import { SkillsKind } from "./contract.ts";
import { matchingSkills, offeredSkills } from "./found-search.ts";
import { messages } from "./messages.ts";
import { SkillMention, type SkillSubject } from "./skill-mention.ts";
import { SkillsList } from "./skills-list.ts";

/** Registers the skill mention type's page side: its source. */
export function skillMentionPage(self: FacetSelf): void {
	mentionType(self, SkillMention, {
		title: messages.message("skillsTitle"),
		icon: BuildIcon,
		source: SkillSource,
		describe: () => messages.message("skillMention"),
	});
}

/** The skills matching the query in the composer's own place (see the file's head); elsewhere nothing. */
function SkillSource(props: SourceProps<SkillSubject>) {
	if (!props.base || props.purpose === "open") return <NothingFound query={props.query} report={props.report} />;
	return <LocatedSource {...props} Listed={ListedSkills} />;
}

/** The skills the server finds at `at`, kept by the switches in effect at the scope's workspace. */
function ListedSkills(props: ListedProps<SourceItem<SkillSubject>>) {
	const { scope, at } = props;
	const { t } = useMessages(messages);
	const hold = useHeld(SkillsList, { workspace: scope.workspace, machine: at.machine, folder: at.folder }, SKILLS);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const switches = useSwitchesInEffect(scope.workspace, SkillsKind);
	const listed = useListed(hold, data?.status, data?.skills.rows, switches, offeredSkills, t("skillsFailed"));
	useReportListed(props, listed, matchingSkills);
	return null;
}

/** What the source reads of the list: how the look stands, and the skills. */
const SKILLS = ["status", "skills"] as const;
