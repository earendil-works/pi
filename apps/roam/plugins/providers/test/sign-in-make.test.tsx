// The model provider Make step (`sign-in-make.tsx`) on page stand-ins, Auth's sign-in form a fake: while the frame
// makes the provider (`blocked`), nothing of the form takes input, so a choice changed then never goes unmade.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { AttemptId, FlowName } from "@earendil-works/pi-roam/v1/auth";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, type MakeState } from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { compatibleMake } from "../compatible-make.tsx";
import { signInMake } from "../sign-in-make.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** Auth's form, faked: one field. */
function FakeForm() {
	return <input data-fake-sign-in="" />;
}

const Make = signInMake("pi.providers.anthropic" as FlowName, "Anthropic");

describe("the model provider make step", () => {
	it("starts with a suggested address and API but still requires the person's sign-in", async () => {
		page = await pageStandIns({ builtIns: ["things"], components: [componentOf(SignInForm, FakeForm)] }, context);
		const Compatible = compatibleMake("pi.providers.compatible" as FlowName);
		const connection = { api: "openai-responses", baseUrl: "https://example.org/v1" } as const;
		const states: MakeState<unknown>[] = [];
		page.render(
			<Compatible
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				prefill={{ connection, attempt: "untrusted" as AttemptId }}
				workspace={ids.workspace("pi")}
			/>,
		);
		await waitFor(() => assert.ok(document.querySelector(`[data-providers-make-api="${connection.api}"]`)));
		assert.ok(page.screen.getByDisplayValue(connection.baseUrl));
		await page.user.click(await page.screen.findByRole("combobox"));
		await page.user.click(await page.screen.findByRole("option", { name: "anthropic-messages" }));
		await waitFor(() => assert.ok(document.querySelector('[data-providers-make-api="anthropic-messages"]')));
		assert.equal(states.at(-1)?.kind, "missing");
	});

	it("takes no input while the frame makes the provider", async () => {
		page = await pageStandIns({ components: [componentOf(SignInForm, FakeForm)] }, context);
		page.render(<Make blocked onState={() => {}} workspace={ids.workspace("pi")} />);
		const wrapper = await waitFor(() => {
			const found = document.querySelector('[data-providers-make="blocked"]');
			assert.ok(found !== null, "the form shows");
			return found;
		});
		assert.ok(wrapper.hasAttribute("inert"), "inert while blocked");
		assert.deepEqual(page.errors, []);
	});
});
