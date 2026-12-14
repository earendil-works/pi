// The probe's page (`plugins/things/test/thing-as-page.test.ts`; test code, plain elements with `data-` hooks): the
// box registered on the page; the all-workspace view `p4-test-thing-as-probe.answer`, whose piece names a thing and a
// gauge version (`<thing>/<1|2>`) and which shows `useThingAs`'s answer for it (`data-answer`, the refusal's code, the
// reading); and the gauge's interface view `p4-test-thing-as-probe.face`, whose piece is one name and which shows the
// reading and goes to another name.

import { defineFacet, type IdOf, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type InterfaceViewProps,
	interfaceViews,
	type RouteShape,
	thingPage,
	useThingAs,
	type WorkspaceViewProps,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { Box } from "./contract.ts";
import { GaugeV1, GaugeV2, label } from "./crate/interface.ts";
import { thingAsProbePlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	thingPage(self, Box);
	workspaceView(self, {
		id: thingAsProbePlugin.view("answer"),
		title: label("answer"),
		component: Answer,
		route: ASKED,
	});
	interfaceViews(self, GaugeV1, [
		{
			id: thingAsProbePlugin.view("face"),
			title: label("face"),
			area: "main",
			component: Face,
			route: NAME,
			read: READING,
		},
	]);
});

/** What the probe reads of a gauge. */
const READING = ["reading"] as const;

/** What the answer view asks: a thing, and the gauge's version to hold it as. */
type Asked = { readonly thing: string; readonly version: 1 | 2 };

/** A segment the probe's pieces take. */
const SEGMENT = /^[A-Za-z0-9_-]+$/;

/** `<thing>/<1|2>`, nothing inside. */
const ASKED: RouteShape<Asked | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		const [thing, version] = segments;
		if (segments.length !== 2 || !SEGMENT.test(thing!) || (version !== "1" && version !== "2")) return undefined;
		return { value: { thing: thing!, version: version === "1" ? 1 : 2 }, inner: [] };
	},
	format: (value) => (value === undefined ? [] : [value.thing, String(value.version)]),
};

/** One name, nothing inside. */
const NAME: RouteShape<string | undefined> = {
	parse: ([first, ...inner]) =>
		first === undefined ? { value: undefined, inner: [] } : SEGMENT.test(first) ? { value: first, inner } : undefined,
	format: (value) => (value === undefined ? [] : [value]),
};

/** `useThingAs`'s answer for the asked thing and version. */
function Answer({ workspace, route }: WorkspaceViewProps<readonly [], Asked | undefined>) {
	const asked = route.value;
	if (asked === undefined) return <p data-answer="" />;
	return asked.version === 1 ? (
		<Held Interface={GaugeV1} workspace={workspace} thing={asked.thing} />
	) : (
		<Held Interface={GaugeV2} workspace={workspace} thing={asked.thing} />
	);
}

/** Thing `thing` held as `Interface`: the answer's kind, a refusal's code and the reading. */
function Held({
	Interface,
	workspace,
	thing,
}: {
	readonly Interface: typeof GaugeV1 | typeof GaugeV2;
	readonly workspace: string;
	readonly thing: string;
}) {
	// The address's ids, made here.
	const hold = useThingAs(Interface, workspace as WorkspaceId, thing as IdOf<typeof Interface>, READING);
	return (
		<p
			data-answer={hold.kind}
			data-why={hold.kind === "unavailable" ? (hold.why ?? "") : ""}
			data-reading={hold.kind === "ready" ? hold.held.data.reading : ""}
		/>
	);
}

/** The gauge's interface view: the reading and the piece, and a step to another name. */
function Face({ held, route }: InterfaceViewProps<typeof GaugeV1, typeof READING, string | undefined>) {
	const { reading } = held.data;
	return (
		<div data-face={route.value ?? ""} data-reading={reading ?? ""}>
			<button data-face-go type="button" onClick={() => route.go("second")}>
				second
			</button>
		</div>
	);
}
