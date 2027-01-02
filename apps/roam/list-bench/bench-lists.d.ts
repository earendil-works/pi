// The lists of `lists/`, by name (`build.mjs` makes the module).

declare module "bench:lists" {
	const lists: Readonly<Record<string, import("./plug.ts").ListPlug>>;
	export default lists;
}
