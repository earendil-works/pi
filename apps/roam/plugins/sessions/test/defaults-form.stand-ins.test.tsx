// Session defaults on page stand-ins: model picks overlap, saves and refusals stay with their own field, inherited
// rows are read only, and an override stages the visible suggestions until Make. Browser cases: defaults-form.test.ts.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, memberNames, ordered } from "@earendil-works/pi-roam/v1";
import { MachineRow, Machines, MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { ListedProvider, ModelProviderV2, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, type MakeState, useThing } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, type ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { menuClosed, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import {
	FIRST_DEFAULTS,
	type LocationChoiceInputOrNull,
	type SessionDefaults,
	SessionDefaultsKind,
} from "../contract.ts";
import { DEFAULTS, DefaultsMake, DefaultsSettings } from "../defaults-form.tsx";
import { RecentFolders } from "../own.ts";
import { withPlacedChoice } from "../placed-fields.ts";

const pi = ids.workspace("pi");
const thing = ids.thing("defaults", SessionDefaultsKind);
const provider = ids.thing("test", ModelProviderV2);

/** The models a new session's agents get at Pi: none, the list whole. */
const MODELS: StandIn = (() => {
	const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
	return {
		serve: (host) => {
			listed.serve(host);
			host.serve(
				SessionModels,
				(_params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: constant([]),
					listed: listed.list(self, "listed").value,
					definition: async () => null,
					list: async () => [],
					typed: async () => [],
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
})();

const machine = ids.thing("box", MachineV1);

/** One machine with a home folder but no recent picks. */
const MACHINES: StandIn = (() => {
	const rows = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), [
		{ machine, name: "Box", sortName: "box", access: "use", agentsWork: true, status: "ready" },
	]);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(RecentFolders, () => ({ folders: constant({ rows: [], moreAfter: false }) }), {
				admit: () => constant(allow({})),
			});
			const refused = async () => {
				throw new Error("only the home is read");
			};
			host.serve(
				Files,
				// The picker reads only home. Object.fromEntries loses the keys of the unused methods.
				() =>
					({
						...Object.fromEntries(memberNames(Files).methods.map((name) => [name, refused])),
						access: constant({ kind: "use" }),
						home: constant({ kind: "found", home: "/home/a", scratch: "/home/a/.scratch" }),
					}) as never,
				{ admit: () => constant(allow({ access: "use" })) },
			);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: rows.list(self, "machines").value }),
				{
					admit: () => constant(allow({})),
				},
			);
		},
	};
})();

/** The part, held as its host holds it. */
function Part({ readOnly = false }: { readonly readOnly?: boolean }) {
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

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A folder is sent before placement and read back as a machine path. */
type Change = Pick<Partial<SessionDefaults>, "model" | "shared"> & {
	readonly location?: LocationChoiceInputOrNull | undefined;
};

/** Live defaults and the models offered when editing them, with control of each write's answer. */
async function open(before?: (change: Change) => Promise<void>) {
	const saved = standInValue<SessionDefaults>(FIRST_DEFAULTS);
	const writes: Change[] = [];
	page = await pageStandIns(
		{
			builtIns: ["things", "commands", "preferences", "sessions", "mentions", "transcript"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["edit", "read"] }],
			},
			components: [componentOf(ModelPicker, TwoModels)],
			serve: [
				piKeysStandIn(),
				MACHINES,
				MODELS,
				standIn(SessionDefaultsKind, ({ self }) => ({
					defaults: () => saved.watch(self),
					setFields: async (args) => {
						writes.push(args);
						await before?.(args);
						const placed = await withPlacedChoice(args, async ({ machine, folder }) => ({
							machine,
							folder: ids.folder(folder),
						}));
						saved.set({
							...saved.value,
							location: placed.location === undefined ? saved.value.location : placed.location,
							model: args.model === undefined ? saved.value.model : args.model,
							shared: args.shared ?? saved.value.shared,
						});
						return saved.value;
					},
				})),
			],
		},
		context,
	);
	return { p: page, writes, saved };
}

// Astra, ERNDL-1793 round 1: the second pick was refused busy while the first one's write was out.
it("takes a second model picked while the first one's write is out: both go, in order", async () => {
	const answers: (() => void)[] = [];
	const { p, writes } = await open(() => new Promise((resolve) => answers.push(resolve)));
	p.render(<Part />);
	await p.user.click(await p.screen.findByText("alpha"));
	await waitFor(() => assert.equal(writes.length, 1));
	await p.user.click(p.screen.getByText("beta"));
	try {
		assert.deepEqual(
			writes.map((entry) => entry.model?.model),
			["alpha", "beta"],
			"the second pick went with the first still out",
		);
	} finally {
		for (const answer of answers) answer();
	}
	assert.deepEqual(p.errors, []);
});

it("applies Thinking to the pending model and ignores an earlier refusal after the newer pick succeeds", async () => {
	const pending = Promise.withResolvers<void>();
	const { p, writes, saved } = await open(async (change) => {
		if (change.model?.thinking === "medium") await pending.promise;
	});
	saved.set({ ...FIRST_DEFAULTS, model: { provider, model: ids.model("alpha"), thinking: "medium" } });
	p.render(<Part />);
	await p.user.click(await p.screen.findByText("beta"));
	try {
		await p.user.click(p.screen.getByText("beta high"));
		await waitFor(() => assert.equal(saved.value.model?.thinking, "high"));
		assert.deepEqual(writes[1], { model: { provider, model: ids.model("beta"), thinking: "high" } });
	} finally {
		pending.reject(new Error("Earlier model refused"));
	}
	await p.user.click(p.screen.getByRole("switch"));
	await waitFor(() => assert.equal(saved.value.shared, false));
	assert.ok(document.querySelector("[data-error-line]") === null, "the earlier refusal stays gone");
	assert.deepEqual(p.errors, []);
});

/** Pick a real row from the folder menu. */
async function chooseFolder(p: PageStandIns, label: string) {
	const folder = "[data-sessions-location]";
	await waitFor(() => assert.ok(document.querySelector(folder)));
	await p.user.click(document.querySelector<HTMLElement>(folder)!);
	await pickRow(p, label);
	await waitFor(menuClosed);
}

for (const reopen of [false, true]) {
	it(`keeps a scratch pick after a slow folder placement without blocking sharing (${reopen ? "reopened" : "same visit"})`, async () => {
		const placing = Promise.withResolvers<void>();
		const { p, writes, saved } = await open(async ({ location }) => {
			if (location?.kind === "folder") await placing.promise;
		});
		p.render(<Part />);
		await chooseFolder(p, "Home");
		try {
			await waitFor(() => assert.equal(writes[0]?.location?.kind, "folder"));
			if (reopen) {
				p.render(<Part key="reopened" />);
				await waitFor(() =>
					assert.ok(document.querySelector("[data-sessions-location]")?.textContent?.includes("Scratch")),
				);
			}
			await chooseFolder(p, "Scratch folder");
			await p.user.click(p.screen.getByRole("switch"));
			await waitFor(() => assert.equal(saved.value.shared, false));
			assert.deepEqual(
				writes.map((entry) => Object.keys(entry)),
				[["location"], ["shared"]],
				"scratch waits for placement",
			);
		} finally {
			placing.resolve();
		}
		await waitFor(() => assert.deepEqual(saved.value.location, { kind: "scratch", machine }));
		assert.deepEqual(p.errors, []);
	});
}

it("rolls a refused model back before Thinking is picked while folder placement continues", async () => {
	const placing = Promise.withResolvers<void>();
	const { p, writes, saved } = await open(async ({ location, model }) => {
		if (location?.kind === "folder") await placing.promise;
		if (model?.model === "beta") throw new Error("Refused");
	});
	saved.set({ ...FIRST_DEFAULTS, model: { provider, model: ids.model("alpha"), thinking: "medium" } });
	p.render(<Part />);
	await chooseFolder(p, "Home");
	try {
		await waitFor(() => assert.equal(writes[0]?.location?.kind, "folder"));
		await p.user.click(p.screen.getByText("beta"));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]")));
		assert.ok(p.screen.queryByText("alpha high"), "a failed model rolls back independently");
		await p.user.click(p.screen.getByText("alpha high"));
		await waitFor(() => assert.equal(saved.value.model?.thinking, "high"));
		assert.equal(saved.value.model?.model, "alpha");
	} finally {
		placing.resolve();
	}
	await waitFor(() => assert.equal(saved.value.location?.kind, "folder"));
	assert.deepEqual(p.errors, []);
});

it("saves sharing during a model change and keeps the model refusal through an unrelated save", async () => {
	const pending = Promise.withResolvers<void>();
	let first = true;
	const { p, writes, saved } = await open(async (change) => {
		if (first && change.model !== undefined) {
			first = false;
			await pending.promise;
		}
	});
	p.render(<Part />);
	await p.user.click(await p.screen.findByText("alpha"));
	await waitFor(() => assert.equal(writes.length, 1));
	const sharing = p.screen.getByRole("switch");
	try {
		assert.equal(sharing.hasAttribute("data-disabled"), false, "only a sharing save blocks sharing");
		await p.user.click(sharing);
		await waitFor(() => assert.equal(saved.value.shared, false));
		assert.deepEqual(writes[1], { shared: false });
	} finally {
		pending.reject(new Error("Model refused"));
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
	assert.ok(document.querySelector("[data-error-line]") === null);
	assert.deepEqual(p.errors, []);
});

it("holds a second switch press until sharing settles, but lets model picks through", async () => {
	const pending = Promise.withResolvers<void>();
	const { p, writes, saved } = await open(async (change) => {
		if (change.shared !== undefined) await pending.promise;
	});
	p.render(<Part />);
	const sharing = await p.screen.findByRole("switch");
	await p.user.click(sharing);
	try {
		await waitFor(() => assert.ok(sharing.hasAttribute("data-disabled")));
		await p.user.click(p.screen.getByText("alpha"));
		await waitFor(() => assert.equal(saved.value.model?.model, "alpha"));
		assert.equal(saved.value.shared, true);
		assert.deepEqual(
			writes.map((entry) => Object.keys(entry)),
			[["shared"], ["model"]],
		);
	} finally {
		pending.resolve();
	}
	await waitFor(() => assert.equal(saved.value.shared, false));
	await waitFor(() => assert.equal(sharing.hasAttribute("data-disabled"), false));
	assert.deepEqual(p.errors, []);
});

it("shows the saved values without edit controls when Edit goes away", async () => {
	const { p, writes, saved } = await open();
	p.render(<Part />);
	await waitFor(() => assert.ok(document.querySelector("[data-sessions-location]")));
	p.behavior.setTicks(thing, ["read"]);
	await waitFor(() => assert.ok(p.screen.getByText("alpha").hasAttribute("disabled")));
	assert.ok(p.screen.getByRole("switch").hasAttribute("data-disabled"));
	assert.ok(document.querySelector("[data-sessions-location]") === null);
	saved.set({ ...FIRST_DEFAULTS, shared: false });
	await waitFor(() => assert.ok(p.screen.getByRole("switch").hasAttribute("data-unchecked")));
	p.behavior.setTicks(thing, ["read", "edit"]);
	await waitFor(() => assert.ok(document.querySelector("[data-sessions-location]")));
	assert.equal(p.screen.getByText("alpha").hasAttribute("disabled"), false);
	assert.deepEqual(writes, []);
	assert.deepEqual(p.errors, []);
});

it("shows inherited defaults without edit controls", async () => {
	const { p, writes } = await open();
	p.render(<Part readOnly />);
	assert.ok((await p.screen.findByText("alpha")).hasAttribute("disabled"));
	assert.ok(p.screen.getByRole("switch").hasAttribute("data-disabled"));
	assert.ok(document.querySelector("[data-sessions-location]") === null);
	assert.deepEqual(writes, []);
	assert.deepEqual(p.errors, []);
});

it("prefills only visible fields of an override, stages changes and locks the draft during Make", async () => {
	const { p, writes, saved } = await open();
	const opensWith = ids.view("test.inherited");
	saved.set({ ...FIRST_DEFAULTS, opensWith });
	const prefill = { defaults: { ...FIRST_DEFAULTS, shared: false, opensWith: ids.view("test.suggested") } };
	type State = MakeState<{ readonly defaults: SessionDefaults }>;
	const states: State[] = [];
	const onState = (state: State) => {
		states.push(state);
	};
	const make = (blocked: boolean) => (
		<DefaultsMake blocked={blocked} workspace={pi} overrides={thing} prefill={prefill} onState={onState} />
	);
	p.render(make(false));
	const sharing = await p.screen.findByRole("checkbox");
	assert.equal(sharing.hasAttribute("data-checked"), false, "the sharing suggestion is visible");
	await p.user.click(sharing);
	await p.user.click(p.screen.getByText("alpha"));
	p.render(make(true));
	await waitFor(() =>
		assert.ok(p.screen.getByRole("checkbox").closest("[inert]"), "the draft is blocked while making"),
	);
	assert.ok(p.screen.getByText("beta").closest("[inert]"));
	assert.ok(document.querySelector("[inert] [data-sessions-location]"), "the folder trigger stays in place");
	p.render(make(false));
	await waitFor(() => assert.ok(p.screen.getByRole("checkbox").closest("[inert]") === null));
	const state = states.at(-1);
	assert.ok(state?.kind === "ready");
	assert.deepEqual(state.input.defaults, {
		...FIRST_DEFAULTS,
		opensWith,
		model: { provider, model: ids.model("alpha"), thinking: "medium" },
	});
	assert.deepEqual(writes, []);
	assert.deepEqual(p.errors, []);
});
