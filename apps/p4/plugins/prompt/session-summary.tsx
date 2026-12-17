// The prompt settings that apply at the main conversation's current location.

import { idOf, type SessionId } from "@earendil-works/p4/v1";
import { useHeld, useMessages, useThing } from "@earendil-works/p4/v1/web";
import { FILE_SWITCHES } from "./agents-files-form.tsx";
import { useListed, useSwitchesInEffect } from "./composer-place.tsx";
import { AgentsFilesKind, SkillsKind, TemplatesKind } from "./contract.ts";
import type { SessionPromptValue } from "./contract.web.ts";
import { offeredSkills, offeredTemplates } from "./found-search.ts";
import { messages } from "./messages.ts";
import { useConversationHere, useInEffect } from "./place-location.tsx";
import { SkillsList } from "./skills-list.ts";
import { TemplatesList } from "./templates-list.ts";

/** A compact value for a prompt setting in the session's overview. */
export function SessionPromptSummary({
	session,
	field,
}: {
	readonly session: SessionId;
	readonly field: SessionPromptValue;
}) {
	switch (field) {
		case "agents-files":
			return <AgentsFilesSummary session={session} />;
		case "skills":
			return <SkillsSummary session={session} />;
		case "templates":
			return <TemplatesSummary session={session} />;
	}
}

const SCOPE_SUMMARY = {
	serverGlobal: "agentsFilesPiSummary",
	machineGlobal: "agentsFilesSessionSummary",
	workingFolder: "agentsFilesFolderSummary",
} as const;

function AgentsFilesSummary({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const effective = useInEffect(session, AgentsFilesKind);
	const thing =
		effective.kind === "ready" && effective.row !== null ? idOf(AgentsFilesKind, effective.row) : undefined;
	const own = useThing(AgentsFilesKind, session, thing, FILE_SWITCHES);
	if (own.kind !== "ready") return null;
	const scopes = FILE_SWITCHES.filter((field) => own.held.data[field]);
	const first = scopes[0];
	if (first === undefined) return t("agentsFilesOff");
	if (scopes.length === 1) return t(SCOPE_SUMMARY[first]);
	if (scopes.length === FILE_SWITCHES.length) return t("agentsFilesAllLocations");
	return t("agentsFilesLocationCount", scopes.length);
}

function SkillsSummary({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const at = useConversationHere(session, undefined);
	const switches = useSwitchesInEffect(session, SkillsKind);
	const on = switches.kind === "ready" && (switches.switches.user || switches.switches.project);
	const hold = useHeld(
		SkillsList,
		on && at.kind === "at" ? { workspace: session, machine: at.machine, folder: at.folder } : undefined,
		["status", "skills"],
	);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const listed = useListed(hold, data?.status, data?.skills.rows, switches, offeredSkills, t("skillsFailed"));
	if (at.kind === "nowhere" || switches.kind === "none" || (switches.kind === "ready" && !on))
		return (0).toLocaleString(locale);
	return listed.kind === "ready" ? listed.entries.length.toLocaleString(locale) : null;
}

function TemplatesSummary({ session }: { readonly session: SessionId }) {
	const { t, locale } = useMessages(messages);
	const at = useConversationHere(session, undefined);
	const switches = useSwitchesInEffect(session, TemplatesKind);
	const on = switches.kind === "ready" && (switches.switches.user || switches.switches.project);
	const hold = useHeld(
		TemplatesList,
		on && at.kind === "at" ? { workspace: session, machine: at.machine, folder: at.folder } : undefined,
		["status", "templates"],
	);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const listed = useListed(hold, data?.status, data?.templates.rows, switches, offeredTemplates, t("templatesFailed"));
	if (at.kind === "nowhere" || switches.kind === "none" || (switches.kind === "ready" && !on))
		return (0).toLocaleString(locale);
	return listed.kind === "ready" ? listed.entries.length.toLocaleString(locale) : null;
}
