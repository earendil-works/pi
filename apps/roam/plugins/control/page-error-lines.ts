// The lines the agents' tools show of the errors pages hit (`page-errors.ts`): the errors tool's text, an error a head
// line and its mapped stack, and an apply's line of the plugins it touched that have some.

import type { AgentPageError, AgentPageErrors, AppliedPageErrors } from "./agent-contract.ts";
import { ERRORS_TOOL } from "./tool-names.ts";

/** An apply's line of the plugins it touched with page errors (none: no line). */
export function appliedPageErrorsLine(pageErrors: AppliedPageErrors): string | undefined {
	if (pageErrors.length === 0) return undefined;
	const each = pageErrors.map(({ plugin, errors }) => `${plugin} ${errors}`).join(", ");
	return `page errors: ${each} (${ERRORS_TOOL})`;
}

/** The errors tool's text: each error's head line, then its stack, indented. */
export function pageErrorLines({ errors, dropped }: AgentPageErrors): string[] {
	const lines = errors.flatMap((error) => [headOf(error), ...error.stack.map((line) => `    ${line}`)]);
	if (lines.length === 0) lines.push("No page errors.");
	if (dropped > 0) lines.push(`${dropped} more dropped by the pages' and the server's bounds`);
	return lines;
}

/**
 * An error's head line: `acme.x: TitleBarView threw (render) TypeError: … at web.tsx:41:22, ×3 in 1 page (Ann, owner),
 * last 12:04:11Z`.
 */
function headOf(error: AgentPageError): string {
	const who = `${error.name === "" ? error.by.kind : error.name}${error.owner ? ", owner" : ""}`;
	const thrower = error.component === null ? "" : `${error.component} threw `;
	const where = error.where === null ? "" : ` at ${error.where}`;
	const pages = error.pages === 1 ? "1 page" : `${error.pages} pages`;
	const last = new Date(error.last).toISOString().slice(11, 19);
	const what = error.message.split("\n", 1)[0];
	return `${error.plugin ?? "the page"}: ${thrower}(${error.kind}) ${what}${where}, ×${error.count} in ${pages} (${who}), last ${last}Z`;
}
