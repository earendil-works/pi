// The prompt settings that apply at the main conversation's current location.

import { idOf, type SessionId, type WorkspaceId } from "@earendil-works/p4/v1";
import { useHeld, useMessages, useThing } from "@earendil-works/p4/v1/web";
import { FILE_SWITCHES } from "./agents-files-form.tsx";
import { useListed, useSwitchesInEffect } from "./composer-place.tsx";
import { AgentsFilesKind, SkillsKind, TemplatesKind } from "./contract.ts";
import type { SessionPromptValue } from "./contract.web.ts";
import { offeredSkills, offeredTemplates } from "./found-search.ts";
import { messages } from "./messages.ts";
import { type PlaceLocation, useConversationHere, useInEffect, useNewSessionHere } from "./place-location.tsx";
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
	return field === "agents-files" ? (
		<AgentsFilesSummary workspace={session} />
	) : (
		<SessionListSummary field={field} session={session} />
	);
}

/** The scope and file counts at the workspace's defaults for new sessions. */
export function DefaultsPromptSummary({
	workspace,
	field,
}: {
	readonly workspace: WorkspaceId;
	readonly field: SessionPromptValue;
}) {
	return field === "agents-files" ? (
		<AgentsFilesSummary workspace={workspace} />
	) : (
		<DefaultsListSummary field={field} workspace={workspace} />
	);
}

type ListField = Exclude<SessionPromptValue, "agents-files">;

function SessionListSummary({ session, field }: { readonly session: SessionId; readonly field: ListField }) {
	const at = useConversationHere(session, undefined);
	return field === "skills" ? (
		<SkillsSummary at={at} workspace={session} />
	) : (
		<TemplatesSummary at={at} workspace={session} />
	);
}

function DefaultsListSummary({ workspace, field }: { readonly workspace: WorkspaceId; readonly field: ListField }) {
	const at = useNewSessionHere(workspace);
	return field === "skills" ? (
		<SkillsSummary at={at} workspace={workspace} />
	) : (
		<TemplatesSummary at={at} workspace={workspace} />
	);
}

const SCOPE_SUMMARY = {
	serverGlobal: "agentsFilesPiSummary",
	machineGlobal: "agentsFilesSessionSummary",
	workingFolder: "agentsFilesFolderSummary",
} as const;

function AgentsFilesSummary({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const effective = useInEffect(workspace, AgentsFilesKind);
	const thing =
		effective.kind === "ready" && effective.row !== null ? idOf(AgentsFilesKind, effective.row) : undefined;
	const own = useThing(AgentsFilesKind, workspace, thing, FILE_SWITCHES);
	if (own.kind !== "ready") return null;
	const scopes = FILE_SWITCHES.filter((field) => own.held.data[field]);
	const first = scopes[0];
	if (first === undefined) return t("agentsFilesOff");
	if (scopes.length === 1) return t(SCOPE_SUMMARY[first]);
	if (scopes.length === FILE_SWITCHES.length) return t("agentsFilesAllLocations");
	return t("agentsFilesLocationCount", scopes.length);
}

function SkillsSummary({ workspace, at }: { readonly workspace: WorkspaceId; readonly at: PlaceLocation }) {
	const { t, locale } = useMessages(messages);
	const switches = useSwitchesInEffect(workspace, SkillsKind);
	const on = switches.kind === "ready" && (switches.switches.user || switches.switches.project);
	const hold = useHeld(
		SkillsList,
		on && at.kind === "at" ? { workspace, machine: at.machine, folder: at.folder } : undefined,
		["status", "skills"],
	);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const listed = useListed(hold, data?.status, data?.skills.rows, switches, offeredSkills, t("skillsFailed"));
	if (at.kind === "nowhere" || switches.kind === "none" || (switches.kind === "ready" && !on))
		return (0).toLocaleString(locale);
	return listed.kind === "ready" ? listed.entries.length.toLocaleString(locale) : null;
}

function TemplatesSummary({ workspace, at }: { readonly workspace: WorkspaceId; readonly at: PlaceLocation }) {
	const { t, locale } = useMessages(messages);
	const switches = useSwitchesInEffect(workspace, TemplatesKind);
	const on = switches.kind === "ready" && (switches.switches.user || switches.switches.project);
	const hold = useHeld(
		TemplatesList,
		on && at.kind === "at" ? { workspace, machine: at.machine, folder: at.folder } : undefined,
		["status", "templates"],
	);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const listed = useListed(hold, data?.status, data?.templates.rows, switches, offeredTemplates, t("templatesFailed"));
	if (at.kind === "nowhere" || switches.kind === "none" || (switches.kind === "ready" && !on))
		return (0).toLocaleString(locale);
	return listed.kind === "ready" ? listed.entries.length.toLocaleString(locale) : null;
}
