// Serves the polls kind's tally (its own copy of the kind, built from the loaded polls plugin).
import { constant, defineFacet } from "@earendil-works/chord";
import { Tally } from "@example/polls/kind";

export default defineFacet((host) => host.serve(Tally, () => ({ votes: constant(Tally.version * 10) })));
