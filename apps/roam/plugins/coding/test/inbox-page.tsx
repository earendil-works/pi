// What the Inbox's and the request cards' component tests share (`requests-inbox.component.test.tsx`,
// `requests-cards.test.tsx`, `requests-make.test.tsx`): the coding app over the session Deploy fix (`codingPage`), requests
// asked and answered on its server (`test/requests.node.ts`), the Inbox's rows, and what the page sent.

import assert from "node:assert/strict";
import { Question, Request, type RequestId, type Rung, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { at, type CodingPlaces, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { asked } from "../../../test/requests.node.ts";
import { gone, present } from "../../../test/world-page.tsx";
import { pieceAt } from "./rail-page.tsx";

export const ENTRY = "[data-coding-inbox-entry]";
export const FOOT_ENTRY = `[data-coding-rail-foot] ${ENTRY}`;
export const DETAIL = "[data-coding-inbox-detail]";
export const QUESTION = "Proceed?";
export const rowOf = (request: RequestId) => `[data-coding-inbox-row="${request}"]`;
export const itemOf = (request: RequestId) => `[data-coding-inbox-item="${request}"]`;

/** The session's address in the coding app, the Inbox's over it, and a request's own there. */
export const startOf = ({ pi, p3, deployFix }: CodingPlaces) => at([pi, p3, deployFix]);
export const listOf = ({ pi, p3, deployFix }: CodingPlaces) => pieceAt([pi, p3, deployFix], "/-/~inbox");
export const directOf = ({ pi, p3, deployFix }: CodingPlaces, request: string) =>
	pieceAt([pi, p3, deployFix], `/-/~inbox/${request}`);

/** Asks a question at `workspace` for a plugin. */
export const question = (workspace: WorkspaceId, text = QUESTION, choices?: string[]) =>
	asked({
		workspace,
		type: Question.name,
		input: { question: text, ...(choices === undefined ? {} : { choices }) },
	});

/**
 * The coding app at Deploy fix unless `tree` says an address; what `tree` answers comes back beside the page. Its person
 * is an Admin of Pi, or has `role` there, by a role someone gave them: an owner's own is only asked where nobody else is.
 */
export const inboxPage = <T extends object>(
	{ role = "admin", ...options }: Omit<Parameters<typeof codingPage>[0], "as"> & { readonly role?: Rung },
	tree: (world: CodingTree) => Promise<T> | T,
) =>
	codingPage({ ...options, as: "outsider" }, async (world) => {
		await world.role(world.pi, role);
		return { address: startOf(world), role: world.role, ...(await tree(world)) };
	});

/** Presses the Inbox in the rail, once its foot has all that is in it: a count that comes moves it. */
export async function openInbox(page: ComponentPage): Promise<void> {
	const entry = await present(ENTRY);
	await page.loaded();
	await page.user.click(entry);
}

/** Opens the menu of `request`'s row, whose button shows under the mouse. */
export async function openMenu(page: ComponentPage, request: RequestId): Promise<HTMLElement> {
	await page.user.hover(await present(rowOf(request)));
	await page.user.click(await present(`${itemOf(request)} [data-coding-inbox-more]`));
	return present("[data-coding-inbox-menu]");
}

/** The page's answers and declines of requests, in order: which request, and what was sent. */
export const replies = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract, method }) => contract === Request.name && method !== "read")
		.map(({ params, method, args }) => ({ ...(params as { readonly request: RequestId }), [method]: args[0] }));

/** The Inbox's label in the rail, which says how many wait. */
export const inboxLabel = () => document.querySelector(ENTRY)?.getAttribute("aria-label");

/** Waits until the Inbox's label says that `count` requests wait. */
export const waiting = (count: number) =>
	waitFor(() => assert.equal(inboxLabel(), `Inbox, ${count} ${count === 1 ? "request" : "requests"} waiting`));

/** Waits until the Inbox says it is empty, no request open over it. */
export async function caughtUp(page: ComponentPage): Promise<void> {
	const empty = await present("[data-coding-inbox] [data-coding-inbox-empty]");
	assert.ok(within(empty).getByText("All caught up"));
	await gone(`[data-request-pane], [data-sheet-frame], ${DETAIL}`);
	assert.equal(document.querySelectorAll("[data-coding-inbox-empty]").length, 1);
	// The sheet disappears before the browser finishes returning to the list's history entry.
	await waitFor(() => assert.equal(page.moves.at(-1)?.kind, "traverse"));
}

/** The answer's field in the open request. */
export const answerField = (page: ComponentPage) =>
	page.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });

export const submit = (page: ComponentPage) => page.screen.findByRole<HTMLButtonElement>("button", { name: "Submit" });

/** Whether nothing in the page reads `words`. */
export const unsaid = (page: ComponentPage, words: string | RegExp) => page.screen.queryByText(words) === null;
