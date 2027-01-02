// What the page has before anything is drawn: the list chosen and the chat's server.

import PLUGS from "bench:lists";
import { FakeServer } from "./fake-server.ts";
import { PARAMS } from "./params.ts";
import type { ListPlug } from "./plug.ts";
import { mark } from "./record.ts";

export const LISTS: Readonly<Record<string, ListPlug>> = PLUGS;
export const PLUG: ListPlug | undefined = LISTS[PARAMS.list];

export const SERVER = new FakeServer(
	{ ...PARAMS, repeat: PARAMS.ids === "repeat", all: PLUG?.all === true },
	mark,
);
SERVER.speed = PARAMS.speed;

/** The rows the list was given last, for what the bench says of it. */
export const GIVEN: { rows: readonly { readonly key: string }[] } = { rows: [] };
