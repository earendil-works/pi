// The model provider Make step (`sign-in-make.tsx`) on page stand-ins, Auth's sign-in form a fake: while the frame
// makes the provider (`blocked`), nothing of the form takes input, so a choice changed then never goes unmade.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { signInMake } from "../sign-in-make.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** Auth's form, faked: one field. */
function FakeForm() {
	return <input data-fake-sign-in="" />;
}

const Make = signInMake("pi.providers.anthropic" as FlowName, "Anthropic");

describe("the model provider make step", () => {
	it("takes no input while the frame makes the provider", async () => {
		page = await pageStandIns({ components: [componentOf(SignInForm, FakeForm)] }, context);
		page.render(<Make blocked onState={() => {}} suggestName={() => {}} workspace={ids.workspace("pi")} />);
		const wrapper = await waitFor(() => {
			const found = document.querySelector('[data-providers-make="blocked"]');
			assert.ok(found !== null, "the form shows");
			return found;
		});
		assert.ok(wrapper.hasAttribute("inert"), "inert while blocked");
		assert.deepEqual(page.errors, []);
	});
});
