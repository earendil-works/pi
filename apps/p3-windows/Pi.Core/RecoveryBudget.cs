// What the window may still do to recover before a page is on screen again, across all its web views: sign in again
// after the owner link's load was refused, sign in again after the page's process ended, sign in again at once after
// the Pi went away, and replace a web view whose browser process ended, each once. The same recovery needed again
// before a page came on screen since ends the app (no loop of sign-ins, each spending an owner link, or of web views),
// but for a Pi gone again, which is waited for as a Pi that does not answer: a page that came on screen gives each
// back. The window owns one and hands it to the model of each web view it makes (PageModel), so a recovery spent in one
// web view stays spent in the one replacing it.
namespace Pi.Core;

/// <summary>A recovery the window may make once before a page is on screen again.</summary>
public abstract record Recovery
{
	/// <summary>The owner link's load was refused: the window signs in again, which loads the page anew.</summary>
	public sealed record LoadRefused : Recovery;

	/// <summary>The page's process ended: the window signs in again with a fresh owner link.</summary>
	public sealed record PageProcessEnded : Recovery;

	/// <summary>
	/// The Pi went away (its page's load failed as if it were gone): the window signs in again at once.
	/// </summary>
	public sealed record PiGone : Recovery;

	/// <summary>A web view's browser process ended: the window makes another, in a new environment.</summary>
	public sealed record BrowserEnded : Recovery;
}

/// <summary>The recoveries the window made since a page was last on screen.</summary>
public sealed class RecoveryBudget
{
	readonly HashSet<Recovery> spent = [];

	/// <summary>
	/// Spends <paramref name="recovery"/>: whether it was still there (not made since a page was last on screen).
	/// </summary>
	public bool Spend(Recovery recovery) => spent.Add(recovery);

	/// <summary>A page came on screen: every recovery is there again.</summary>
	public void PageShown() => spent.Clear();
}
