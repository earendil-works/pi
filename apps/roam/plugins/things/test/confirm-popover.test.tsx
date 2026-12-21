// `ConfirmPopover` (`confirm-popover.tsx`) on page stand-ins: a row's act asked in place. It opens from its trigger,
// Cancel focused; with nothing out, Cancel, Escape, a press outside and Back close it, the act never run, the focus back
// on the trigger without opening its tooltip. A skipped focus return leaves the next Tab alone.
// While its act is out it stays open (Cancel waits, Escape and a press outside are refused); Back still
// closes it and aborts the act's context, so the code after the act's call sees it. A double press on the act runs it
// once. Refused, it says why inside and stays open; done, it closes and the act's context was never aborted.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Tooltip } from "@earendil-works/elanor-react";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ComponentProps } from "react";
import { ConfirmPopover } from "../confirm-popover.tsx";

/** How many times the act ran. */
let ran = 0;
/** Whether the act's context was aborted once its call answered (`undefined`: it hasn't answered). */
let after: boolean | undefined;
/** Answers the act's call: done, or refused with `why`. */
let answer: (why?: string) => void = () => {};

/** An act that waits for the test's answer. */
async function act(ctx: Context): Promise<void> {
	ran++;
	const why = await new Promise<string | undefined>((resolve) => {
		answer = resolve;
	});
	after = ctx.abortSignal?.aborted === true;
	if (why !== undefined) throw new Error(why);
}

/** A trigger with its own Base UI focus handler, as on a sign-in's Sign out. */
function Trigger(props: ComponentProps<"button">) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={<button {...props} data-trigger="" type="button" />}>Delete Plan</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup data-tip="">Delete Plan</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** A row's act asking in place, and a control beside it. */
function Row() {
	return (
		<>
			<button data-elsewhere="" type="button">
				Elsewhere
			</button>
			<ConfirmPopover
				act="Delete"
				data={{ "data-asked": "" }}
				onConfirm={act}
				text="It goes."
				title="Delete Plan?"
				trigger={<Trigger />}
			/>
		</>
	);
}

/** The element `selector` finds, or `null`. */
const find = (selector: string) => document.querySelector<HTMLElement>(selector);

/** Whether the question shows. */
const asking = () => find("[data-asked]") !== null;

describe("ConfirmPopover", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		ran = 0;
		after = undefined;
		answer = () => {};
		page = await pageStandIns({ builtIns: ["things"] }, context);
		// A step to go Back from.
		navigate("/?row=1");
		page.render(<Row />);
		await waitFor(() => assert.ok(find("[data-trigger]") !== null));
	});

	afterEach(async () => {
		try {
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	/** Opens the question from its trigger, once it shows. */
	async function open(): Promise<void> {
		await page.user.click(find("[data-trigger]")!);
		await waitFor(() => assert.ok(asking(), "the question shows"));
	}

	it("opens from its trigger with its words, Cancel focused", async () => {
		await open();
		assert.equal(find("[data-asked] h2")?.textContent, "Delete Plan?");
		assert.equal(find("[data-asked] p")?.textContent, "It goes.");
		assert.equal(find("[data-things-confirm-go]")?.textContent, "Delete");
		await waitFor(() => assert.ok(document.activeElement?.hasAttribute("data-things-confirm-cancel") === true));
	});

	it("closes at Cancel, the act never run, the focus back on its trigger", async () => {
		await open();
		await page.user.click(find("[data-things-confirm-cancel]")!);
		await waitFor(() => assert.ok(!asking(), "closed"));
		assert.equal(ran, 0);
		await waitFor(() =>
			assert.ok(document.activeElement?.hasAttribute("data-trigger") === true, "the trigger focused"),
		);
		assert.ok(find("[data-tip][data-open]") === null, "no tooltip on return");
	});

	it("leaves the trigger's tooltip on Tab when the focus return was skipped", async () => {
		await open();
		await waitFor(() => assert.ok(document.activeElement?.hasAttribute("data-things-confirm-cancel")));
		const trigger = find("[data-trigger]")!;
		// The trigger stays mounted but can't take the focus back as the question closes.
		trigger.setAttribute("disabled", "");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(!asking(), "closed"));
		assert.ok(document.activeElement !== trigger);
		trigger.removeAttribute("disabled");
		find("[data-elsewhere]")!.focus();
		await page.user.tab();
		assert.ok(document.activeElement === trigger);
		assert.ok(find("[data-tip][data-open]") !== null, "Tab still opens the tooltip");
	});

	it("closes at Escape, the act never run", async () => {
		await open();
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(!asking(), "closed"));
		assert.equal(ran, 0);
	});

	it("closes at a press outside, the act never run", async () => {
		await open();
		await page.user.click(find("[data-elsewhere]")!);
		await waitFor(() => assert.ok(!asking(), "closed"));
		assert.equal(ran, 0);
	});

	it("closes at Back, the act never run", async () => {
		await open();
		page.back();
		await waitFor(() => assert.ok(!asking(), "closed"));
		assert.equal(ran, 0);
	});

	it("stays open while its act is out: Cancel waits, Escape and a press outside are refused", async () => {
		await open();
		await page.user.click(find("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(find("[data-things-confirm-cancel]")?.hasAttribute("disabled") === true));
		await page.user.keyboard("{Escape}");
		await page.user.click(find("[data-elsewhere]")!);
		assert.ok(asking(), "still asking");
		answer();
		await waitFor(() => assert.ok(!asking(), "closed once done"));
		assert.equal(after, false, "its context never aborted");
	});

	it("closes at Back while its act is out, the act's context aborted", async () => {
		await open();
		await page.user.click(find("[data-things-confirm-go]")!);
		await waitFor(() => assert.equal(ran, 1));
		page.back();
		await waitFor(() => assert.ok(!asking(), "closed"));
		answer();
		await waitFor(() => assert.equal(after, true, "the act sees its question ended"));
	});

	it("runs its act once for a double press", async () => {
		await open();
		// Two presses in one turn, before the button can show the first one out.
		const go = find("[data-things-confirm-go]")!;
		go.click();
		go.click();
		answer();
		await waitFor(() => assert.ok(!asking(), "closed once done"));
		assert.equal(ran, 1);
	});

	it("says a refusal inside and stays open; asked again, it starts without it", async () => {
		await open();
		await page.user.click(find("[data-things-confirm-go]")!);
		await waitFor(() => assert.equal(ran, 1));
		answer("The plan is in use.");
		await waitFor(() =>
			assert.match(find("[data-asked] [data-error-line]")?.textContent ?? "", /The plan is in use\./),
		);
		assert.ok(asking(), "still asking");
		await page.user.click(find("[data-things-confirm-cancel]")!);
		await waitFor(() => assert.ok(!asking(), "closed"));
		await open();
		assert.ok(find("[data-asked] [data-error-line]") === null, "no refusal of an earlier asking");
	});
});
