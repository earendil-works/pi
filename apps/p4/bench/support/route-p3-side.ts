// The p3 side of the route bench (`bench/route.ts`, `--app p3`): p3's address parse and format, copied from
// `apps/p3/src/api/v1/web.ts` (`routeOf`, `innerTarget`, `targetPath`, `targetSegments`; at 2449a6a0e) because p3 keeps
// `routeOf` to its module, which also imports React and the page. Frozen as p3 has them: it goes when p3 does.

/** What p3's page displays (its `Target`). */
type Target =
	| { readonly kind: "workspace"; readonly workspace: string }
	| { readonly kind: "thing"; readonly workspace: string; readonly thing: string }
	| { readonly kind: "person"; readonly workspace: string; readonly person: string }
	| { readonly kind: "group"; readonly workspace: string; readonly group: string };

/** Where p3's page is (its `Route`). */
type Route =
	| { readonly kind: "landing" }
	| { readonly kind: "me" }
	| {
			readonly kind: "target";
			readonly target: Target;
			readonly view: string | undefined;
			readonly settings: boolean;
			readonly rest: readonly string[];
	  }
	| { readonly kind: "unknown" };

/** `at` (a path and its query) as a route. */
export function routeOf(at: string): Route {
	const url = new URL(at, "http://page");
	const segments = url.pathname
		.split("/")
		.filter((segment) => segment !== "")
		.map(decodeURIComponent);
	if (segments.length === 0) return { kind: "landing" };
	if (segments.length === 1 && segments[0] === "me") return { kind: "me" };
	const [w, workspace, ...after] = segments;
	if (w !== "w" || workspace === undefined) return { kind: "unknown" };
	const [inner, id, ...rest] = after;
	const target = innerTarget(workspace, inner, id);
	const tail = target.kind === "workspace" ? after : rest;
	const settings = tail[0] === "settings";
	const view = url.searchParams.get("view") ?? undefined;
	return { kind: "target", target, view, settings, rest: settings ? tail.slice(1) : tail };
}

/** The link of `target`: in `view` (`?view=`), as its Settings view, or with the view's own `rest` after it. */
export function targetPath(
	target: Target,
	options: {
		readonly view?: string | undefined;
		readonly settings?: boolean;
		readonly rest?: readonly string[];
	} = {},
): string {
	const segments = ["w", target.workspace, ...targetSegments(target)];
	if (options.settings === true) segments.push("settings");
	segments.push(...(options.rest ?? []));
	const path = `/${segments.map(encodeURIComponent).join("/")}`;
	return options.view === undefined ? path : `${path}?view=${encodeURIComponent(options.view)}`;
}

/** The target `/w/<workspace>/<inner>/<id>` names: a thing, a person or a group in it, else the workspace itself. */
function innerTarget(workspace: string, inner: string | undefined, id: string | undefined): Target {
	if (id === undefined) return { kind: "workspace", workspace };
	switch (inner) {
		case "t":
			return { kind: "thing", workspace, thing: id };
		case "p":
			return { kind: "person", workspace, person: id };
		case "g":
			return { kind: "group", workspace, group: id };
		default:
			return { kind: "workspace", workspace };
	}
}

/** The segments after `/w/<workspace>` that name `target` inside its workspace. */
function targetSegments(target: Target): string[] {
	switch (target.kind) {
		case "workspace":
			return [];
		case "thing":
			return ["t", target.thing];
		case "person":
			return ["p", target.person];
		case "group":
			return ["g", target.group];
	}
}

/** One navigation as p3's page makes it: the address parsed, then its target's address formatted back. */
export function navigation(at: string): string {
	const route = routeOf(at);
	if (route.kind !== "target") return at;
	return targetPath(route.target, { view: route.view, settings: route.settings, rest: route.rest });
}
