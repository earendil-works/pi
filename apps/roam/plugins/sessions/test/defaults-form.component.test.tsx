// Session defaults on a page: model picks overlap, saves and refusals stay with their own field, inherited
// rows are read only, and an override stages the visible suggestions until Make. Browser cases: defaults-form.test.ts.

// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { Machine, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, type MakeState, useThing } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, type ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { menuClosed, pickRow } from "../../../test/command-menu.ts";
import { modelProvider } from "../../../test/component-world.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import {
	FIRST_DEFAULTS,
	type LocationChoiceInputOrNull,
	type SessionDefaults,
	type SessionDefaultsId,
	SessionDefaultsKind,
} from "../contract.ts";
import { DEFAULTS, DefaultsMake, DefaultsSettings } from "../defaults-form.tsx";

/** The part, held as its host holds it. */
function Part({ pi, thing, readOnly = false }: { pi: WorkspaceId; thing: SessionDefaultsId; readOnly?: boolean }) {
	const hold = useThing(SessionDefaultsKind, pi, thing, DEFAULTS);
	return hold.kind === "ready" ? (
		<DefaultsSettings
			held={hold.held}
			readOnly={readOnly}
			kept={null}
			route={{ value: undefined, inner: [], go: () => {}, replace: () => {} }}
			thing={thing}
			workspace={pi}
		/>
	) : null;
}

/** A folder is sent before placement and read back as a machine path. */
type Change = Pick<Partial<SessionDefaults>, "model" | "shared"> & {
	readonly location?: LocationChoiceInputOrNull | undefined;
};

/** Pi's fixed defaults, as read beside the form and written through the page, the reader an Editor. */
async function open(start: "alpha" | "override" | "first" = "first") {
	let provider: ProviderId;
	/** A model picker that picks `alpha` or `beta` on its two buttons. */
	function TwoModels({ value, onChange }: ModelPickerProps) {
		return (
			<>
				{value === null ? null : (
					<button
						disabled={onChange === undefined}
						type="button"
						onClick={() => onChange?.({ ...value, thinking: "high" })}
					>
						{value.model} high
					</button>
				)}
				{["alpha", "beta"].map((model) => (
					<button
						disabled={onChange === undefined}
						key={model}
						type="button"
						onClick={() => onChange?.({ provider, model: ids.model(model), thinking: "medium" })}
					>
						{model}
					</button>
				))}
			</>
		);
	}

	const {
		page: p,
		thing,
		machine,
		role,
	} = await worldPage(
		{
			as: "viewer",
			builtIns: ["things", "commands", "preferences", "sessions", "mentions", "transcript"],
			components: [componentOf(ModelPicker, TwoModels)],
		},
		async ({ pi, things, person, role }) => {
			await role(pi, "editor");
			const rows = await things.placesIn(pi);
			const thing = ids.thing(rows.find((row) => row.kind === SessionDefaultsKind.name)!.thing, SessionDefaultsKind);
			const machine = ids.thing(rows.find((row) => row.kind === ThisDevice.name)!.thing, Machine);
			provider = ids.thing(await modelProvider(pi, person, "Test"), ModelProvider);
			if (start !== "first")
				await ownerCalls(
					SessionDefaultsKind.name,
					{ workspace: pi, thing },
					"setFields",
					start === "alpha"
						? { model: { provider, model: ids.model("alpha"), thinking: "medium" } }
						: { opensWith: ids.view("test.inherited") },
				);
			return { thing, machine, role };
		},
	);
	const saved = withTicks(
		await p.host.get(SessionDefaultsKind.contract, { workspace: p.pi, thing }, context),
		"read",
	)!.defaults;
	const writes = () =>
		p.calls.log
			.filter((call) => call.contract === SessionDefaultsKind.name && call.method === "setFields")
			.map((call) => call.args[0] as Change);
	const hold = () => p.calls.hold(SessionDefaultsKind, "setFields");
	return { p, thing, machine, saved, role, writes, hold, provider: provider! };
}

/** The row sharing new sessions, beside the one letting agents change the defaults. */
const SHARED = { name: "Shared with people here" };

// Astra, ERNDL-1793 round 1: the second pick was refused busy while the first one's write was out.
it("takes a second model picked while the first one's write is out: both go, in order", async () => {
	const { p, thing, writes, hold } = await open();
	const first = hold();
	const second = hold();
	p.render(<Part pi={p.pi} thing={thing} />);
	await p.user.click(await p.screen.findByText("alpha"));
	await waitFor(() => assert.equal(writes().length, 1));
	await p.user.click(p.screen.getByText("beta"));
	try {
		assert.deepEqual(
			writes().map((entry) => entry.model?.model),
			["alpha", "beta"],
			"the second pick went with the first still out",
		);
	} finally {
		first.release();
		second.release();
	}
});

it("applies Thinking to the pending model and ignores an earlier refusal after the newer pick succeeds", async () => {
	const { p, thing, writes, saved, hold, provider } = await open("alpha");
	const pending = hold();
	p.render(<Part pi={p.pi} thing={thing} />);
	await p.user.click(await p.screen.findByText("beta"));
	try {
		await p.user.click(p.screen.getByText("beta high"));
		await waitFor(() => assert.equal(saved.value.model?.thinking, "high"));
		assert.deepEqual(writes()[1], { model: { provider, model: ids.model("beta"), thinking: "high" } });
	} finally {
		pending.refuse(new Error("Earlier model refused"));
	}
	await p.user.click(p.screen.getByRole("switch", SHARED));
	await waitFor(() => assert.equal(saved.value.shared, false));
	await p.loaded();
	assert.ok(document.querySelector("[data-error-line]") === null, "the earlier refusal stays gone");
});

/** Pick a real row from the folder menu. */
async function chooseFolder(p: ComponentPage, label: string) {
	const folder = "[data-sessions-location]";
	await waitFor(() => assert.ok(document.querySelector(folder)));
	await p.user.click(document.querySelector<HTMLElement>(folder)!);
	await pickRow(p, label);
	await waitFor(menuClosed);
}

for (const reopen of [false, true]) {
	it(`keeps a scratch pick after a slow folder placement without blocking sharing (${reopen ? "reopened" : "same visit"})`, async () => {
		const { p, thing, writes, saved, hold, machine } = await open();
		const placing = hold();
		p.render(<Part pi={p.pi} thing={thing} />);
		await chooseFolder(p, "Home");
		try {
			await waitFor(() => assert.equal(writes()[0]?.location?.kind, "folder"));
			if (reopen) {
				p.render(<Part pi={p.pi} thing={thing} key="reopened" />);
				await waitFor(() =>
					assert.ok(document.querySelector("[data-sessions-location]")?.textContent?.includes("Scratch")),
				);
			}
			await chooseFolder(p, "Scratch folder");
			await p.user.click(p.screen.getByRole("switch", SHARED));
			await waitFor(() => assert.equal(saved.value.shared, false));
			assert.deepEqual(
				writes().map((entry) => Object.keys(entry)),
				[["location"], ["shared"]],
				"scratch waits for placement",
			);
		} finally {
			placing.release();
		}
		await waitFor(() => assert.deepEqual(saved.value.location, { kind: "scratch", machine }));
	});
}

it("rolls a refused model back before Thinking is picked while folder placement continues", async () => {
	const { p, thing, writes, saved, hold } = await open("alpha");
	const placing = hold();
	p.calls.refuse(SessionDefaultsKind, "setFields", new Error("Refused"));
	p.render(<Part pi={p.pi} thing={thing} />);
	await chooseFolder(p, "Home");
	try {
		await waitFor(() => assert.equal(writes()[0]?.location?.kind, "folder"));
		await p.user.click(p.screen.getByText("beta"));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]")));
		assert.ok(p.screen.queryByText("alpha high"), "a failed model rolls back independently");
		await p.user.click(p.screen.getByText("alpha high"));
		await waitFor(() => assert.equal(saved.value.model?.thinking, "high"));
		assert.equal(saved.value.model?.model, "alpha");
	} finally {
		placing.release();
	}
	await waitFor(() => assert.equal(saved.value.location?.kind, "folder"));
});

it("saves sharing during a model change and keeps the model refusal through an unrelated save", async () => {
	const { p, thing, writes, saved, hold } = await open();
	const pending = hold();
	p.render(<Part pi={p.pi} thing={thing} />);
	await p.user.click(await p.screen.findByText("alpha"));
	await waitFor(() => assert.equal(writes().length, 1));
	const sharing = p.screen.getByRole("switch", SHARED);
	try {
		assert.equal(sharing.hasAttribute("data-disabled"), false, "only a sharing save blocks sharing");
		await p.user.click(sharing);
		await waitFor(() => assert.equal(saved.value.shared, false));
		assert.deepEqual(writes()[1], { shared: false });
	} finally {
		pending.refuse(new Error("Model refused"));
	}
	await waitFor(() => assert.ok(document.querySelector("[data-sessions-defaults] [data-error-line]")));
	assert.equal(saved.value.model, null);
	await p.user.click(sharing);
	await waitFor(() => assert.equal(saved.value.shared, true));
	assert.ok(
		document.querySelector("[data-sessions-defaults] [data-error-line]"),
		"a sharing change does not clear the model refusal",
	);
	await p.user.click(p.screen.getByText("beta"));
	await waitFor(() => assert.equal(saved.value.model?.model, "beta"));
	await p.loaded();
	assert.ok(document.querySelector("[data-error-line]") === null);
});

it("holds a second switch press until sharing settles, but lets model picks through", async () => {
	const { p, thing, writes, saved, hold } = await open();
	const pending = hold();
	p.render(<Part pi={p.pi} thing={thing} />);
	const sharing = await p.screen.findByRole("switch", SHARED);
	await p.user.click(sharing);
	try {
		await waitFor(() => assert.ok(sharing.hasAttribute("data-disabled")));
		await p.user.click(p.screen.getByText("alpha"));
		await waitFor(() => assert.equal(saved.value.model?.model, "alpha"));
		assert.equal(saved.value.shared, true);
		assert.deepEqual(
			writes().map((entry) => Object.keys(entry)),
			[["shared"], ["model"]],
		);
	} finally {
		pending.release();
	}
	await waitFor(() => assert.equal(saved.value.shared, false));
	await waitFor(() => assert.equal(sharing.hasAttribute("data-disabled"), false));
});

it("shows the saved values without edit controls when Edit goes away", async () => {
	const { p, thing, role, writes } = await open();
	p.render(<Part pi={p.pi} thing={thing} />);
	await waitFor(() => assert.ok(document.querySelector("[data-sessions-location]")));
	await role(p.pi, "viewer", { thing });
	await waitFor(() => assert.ok(p.screen.getByText("alpha").hasAttribute("disabled")));
	assert.ok(p.screen.getByRole("switch", SHARED).hasAttribute("data-disabled"));
	assert.ok(document.querySelector("[data-sessions-location]") === null);
	await ownerCalls(SessionDefaultsKind.name, { workspace: p.pi, thing }, "setFields", { shared: false });
	await waitFor(() => assert.ok(p.screen.getByRole("switch", SHARED).hasAttribute("data-unchecked")));
	await role(p.pi, "editor", { thing });
	await waitFor(() => assert.ok(document.querySelector("[data-sessions-location]")));
	assert.equal(p.screen.getByText("alpha").hasAttribute("disabled"), false);
	await p.loaded();
	assert.deepEqual(writes(), []);
});

it("shows inherited defaults without edit controls", async () => {
	const { p, writes, thing } = await open();
	p.render(<Part pi={p.pi} thing={thing} readOnly />);
	assert.ok((await p.screen.findByText("alpha")).hasAttribute("disabled"));
	assert.ok(p.screen.getByRole("switch", SHARED).hasAttribute("data-disabled"));
	assert.ok(document.querySelector("[data-sessions-location]") === null);
	await p.loaded();
	assert.deepEqual(writes(), []);
});

it("prefills only visible fields of an override, stages changes and locks the draft during Make", async () => {
	const { p, writes, thing, provider } = await open("override");
	const opensWith = ids.view("test.inherited");

	const prefill = { defaults: { ...FIRST_DEFAULTS, shared: false, opensWith: ids.view("test.suggested") } };
	type State = MakeState<{ readonly defaults: SessionDefaults }>;
	const states: State[] = [];
	const onState = (state: State) => {
		states.push(state);
	};
	const make = (blocked: boolean) => (
		<DefaultsMake blocked={blocked} workspace={p.team} overrides={thing} prefill={prefill} onState={onState} />
	);
	p.render(make(false));
	const sharing = await p.screen.findByRole("checkbox", SHARED);
	assert.equal(sharing.hasAttribute("data-checked"), false, "the sharing suggestion is visible");
	await p.user.click(sharing);
	await p.user.click(p.screen.getByText("alpha"));
	p.render(make(true));
	await waitFor(() =>
		assert.ok(p.screen.getByRole("checkbox", SHARED).closest("[inert]"), "the draft is blocked while making"),
	);
	assert.ok(p.screen.getByText("beta").closest("[inert]"));
	assert.ok(document.querySelector("[inert] [data-sessions-location]"), "the folder trigger stays in place");
	p.render(make(false));
	await waitFor(() => assert.ok(p.screen.getByRole("checkbox", SHARED).closest("[inert]") === null));
	const state = states.at(-1);
	assert.ok(state?.kind === "ready");
	assert.deepEqual(state.input.defaults, {
		...FIRST_DEFAULTS,
		opensWith,
		model: { provider, model: ids.model("alpha"), thinking: "medium" },
	});
	await p.loaded();
	assert.deepEqual(writes(), []);
});
