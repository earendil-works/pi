// The prompt plugin's page component for a host that gives instructions their own screen.

import type { SessionId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";

/** An instruction's text, editable wherever the host shows it as a local setting and the reader holds Edit. */
export const InstructionText = plugin("pi.prompt").component<{
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly readOnly: boolean;
}>("instruction-text");

/** A file-derived prompt setting a session's overview can summarize. */
export type SessionPromptValue = "agents-files" | "skills" | "templates";

/** The current session's AGENTS.md scopes or the count of offered skills or templates. */
export const SessionPromptSummary = plugin("pi.prompt").component<{
	readonly session: SessionId;
	readonly field: SessionPromptValue;
}>("session-prompt-summary");

/** The same values for new sessions starting at a workspace. */
export const DefaultsPromptSummary = plugin("pi.prompt").component<{
	readonly workspace: WorkspaceId;
	readonly field: SessionPromptValue;
}>("defaults-prompt-summary");
