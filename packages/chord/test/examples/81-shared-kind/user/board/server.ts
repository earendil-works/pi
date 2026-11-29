// Shows the polls kind's title and the tally the counter serves: its copy of `Tally` binds the counter's by name,
// version and fingerprint.
import { defineFacet, local, str } from "@earendil-works/chord";
import { PollsKind, Tally } from "@example/polls/kind";

const Board = local("user.board", { version: 1, params: {}, members: { line: str() } });

export default defineFacet((host) =>
	host.serve(Board, (_, self) => ({
		line: self.derive([self.get(Tally, {}).votes], ([votes]) => `${PollsKind.title}: ${votes} votes`),
	})),
);
