// The polls plugin's kind: data only, imported by other plugins by package name (`@example/polls/kind`). It declares
// the contract its tallies are served with and the kind's title.
import { int, local } from "@earendil-works/chord";
import { title } from "./title.ts";

export const Tally = local("polls.tally", { version: 1, params: {}, members: { votes: int() } });

export const PollsKind = { name: "polls.poll", title };
