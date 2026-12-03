// What the window gives the page again after a script failed, as one explicit state machine beside the window's own
// (WindowState.cs): a pure function from the state, an event and what the page is now (`PageNow`) to the next state
// and whether to ask the page with a fresh `hello` (PageModel sends it and tells the machine its number).
//
//   Clear     nothing owed, no `hello` for a failure out
//   Owed      a failed script the page is owed, asked once no navigation is under way
//   Asking    a `hello` sent for a failure awaits its `ready`; a later failure waits for that answer
//   Stopped   that `hello` failed for the document too: nothing more until the page answers or a `hello` is sent
//
// A failed script can only leave the document there without the values or the `hello` it was sent, and a fresh `hello`
// carries both (and has the pointer given again): so a failure never signs in again (the owner, review of the
// migration, round 7). Only the latest `hello`'s failure counts, or the latest change's: a later `hello` carries what
// either carried, a later change what a change carried (`PageNow.Supersedes`); and only while a handshake with the
// document there stands. What is owed is given once no navigation is under way (WebView2 aborts scripts then; a
// commit's own `hello` carries it) and no `hello` sent for a failure is unanswered: one at a time. The page's `ready`
// to the values owed, or later ones, pays them. A navigation's abort of the `hello` sent for a failure owes it again;
// its own failure stops the asking, and the page is left as it is: shown, or covered until the cover's fallback offers
// Reload (ERNDL-1474, section 5; built with ERNDL-1214). Each `hello` sent for a failure needs the page's answer, a
// navigation's abort or another `hello` before the next: no loop.
namespace Pi.Core;

/// <summary>Where the window is in giving the page again what failed scripts did not.</summary>
public abstract record RetryState
{
	/// <summary>Nothing owed, no <c>hello</c> for a failure out.</summary>
	public sealed record Clear : RetryState;

	/// <summary>
	/// The script with the values numbered <paramref name="Number"/> failed and is owed: the page is asked once no
	/// navigation is under way.
	/// </summary>
	public sealed record Owed(long Number) : RetryState;

	/// <summary>
	/// The <c>hello</c> numbered <paramref name="Hello"/> was sent for a failure and awaits its <c>ready</c>;
	/// <paramref name="Later"/>: a later change that failed meanwhile, owed once that <c>hello</c> is answered.
	/// </summary>
	public sealed record Asking(long Hello, long? Later) : RetryState;

	/// <summary>
	/// The <c>hello</c> numbered <paramref name="Hello"/>, sent for a failure, failed for the document too: nothing more
	/// is asked until the page answers it or later values, or another <c>hello</c> is sent.
	/// </summary>
	public sealed record Stopped(long Hello) : RetryState;
}

/// <summary>
/// What the page is now, as the retries need it: whether a handshake with the document there stands
/// (<paramref name="Handshaking"/>) and a navigation away from it is under way (<paramref name="Navigating"/>), the
/// number of the latest <c>hello</c> sent (<paramref name="LastHello"/>) and the number taken last, for a
/// <c>hello</c> or a change (<paramref name="LatestNumber"/>).
/// </summary>
public readonly record struct PageNow(bool Handshaking, bool Navigating, long LastHello, long LatestNumber)
{
	/// <summary>
	/// Whether the script with the values numbered <paramref name="number"/> was superseded: a later <c>hello</c>
	/// carried what it carried (also the one a new document or a sign-in's got), and so did a later change, unless it is
	/// a
	/// <c>hello</c> (a change asks for no <c>ready</c>). The later one's own failure counts.
	/// </summary>
	public bool Supersedes(long number) => number != LastHello && number < LatestNumber;
}

/// <summary>What happened, as the retries take it.</summary>
public abstract record RetryEvent
{
	/// <summary>
	/// The script with the values numbered <paramref name="Number"/> failed; <paramref name="Aborted"/>: a navigation
	/// started since it was sent (WebView2 aborts it: nothing failed for the document). A <c>hello</c> sent for a
	/// failure, the one script whose abort matters here, is never sent while a navigation is under way.
	/// </summary>
	public sealed record Failed(long Number, bool Aborted) : RetryEvent;

	/// <summary>The page said the values numbered <paramref name="Sequence"/> (or newer) are on screen.</summary>
	public sealed record Ready(long Sequence) : RetryEvent;

	/// <summary>A navigation ended.</summary>
	public sealed record NavigationEnded : RetryEvent;

	/// <summary>
	/// A <c>hello</c> was sent, not for a failure (a commit's, an answer to the page's): it carries all.
	/// </summary>
	public sealed record HelloSent : RetryEvent;

	/// <summary>
	/// The <c>hello</c> numbered <paramref name="Number"/> was sent for a failure (the machine asked).
	/// </summary>
	public sealed record RetrySent(long Number) : RetryEvent;
}

/// <summary>The retries' state machine.</summary>
public static class RetryStates
{
	/// <summary>
	/// The state after <paramref name="event"/> in <paramref name="state"/>, with the page as <paramref name="now"/>
	/// says, and whether the window asks the page now with a fresh <c>hello</c> (then
	/// <see cref="RetryEvent.RetrySent"/>).
	/// </summary>
	public static (RetryState State, bool Ask) Next(RetryState state, RetryEvent @event, PageNow now) => @event switch
	{
		RetryEvent.HelloSent => (new RetryState.Clear(), false),
		RetryEvent.RetrySent sent => (new RetryState.Asking(sent.Number, null), false),
		// The page ended the handshake (a `bye`, another version) or none began; or a later script carried it.
		RetryEvent.Failed failed when !now.Handshaking || now.Supersedes(failed.Number) => (state, false),
		RetryEvent.Failed failed => Deliver(Fail(state, failed), now),
		RetryEvent.Ready ready => Deliver(Answer(state, ready.Sequence), now),
		RetryEvent.NavigationEnded => Deliver(state, now),
		_ => (state, false),
	};

	/// <summary>A failure that counts, taken in: owed, or the asking stopped.</summary>
	static RetryState Fail(RetryState state, RetryEvent.Failed failed) => state switch
	{
		// The `hello` sent for a failure: a navigation's abort owes it again (with what failed after it); a failure of
		// its own, with the page there, stops the asking.
		RetryState.Asking asking when failed.Number == asking.Hello => failed.Aborted
			? new RetryState.Owed(Math.Max(failed.Number, asking.Later ?? 0))
			: new RetryState.Stopped(asking.Hello),
		RetryState.Asking asking => asking with { Later = Math.Max(asking.Later ?? 0, failed.Number) },
		RetryState.Owed owed => new RetryState.Owed(Math.Max(owed.Number, failed.Number)),
		RetryState.Stopped => state,
		_ => new RetryState.Owed(failed.Number),
	};

	/// <summary>
	/// The page said <c>ready</c> to the values numbered <paramref name="sequence"/>: what is owed up to them is paid,
	/// the <c>hello</c> sent for a failure answered (a change after it still owed), a stop ended.
	/// </summary>
	static RetryState Answer(RetryState state, long sequence) => state switch
	{
		RetryState.Owed owed when sequence >= owed.Number => new RetryState.Clear(),
		RetryState.Asking asking when sequence >= asking.Hello =>
			asking.Later is { } later && later > sequence ? new RetryState.Owed(later) : new RetryState.Clear(),
		RetryState.Stopped stopped when sequence >= stopped.Hello => new RetryState.Clear(),
		_ => state,
	};

	/// <summary>
	/// Asks the page for what is owed once it can: dropped once superseded or without a handshake, kept while a
	/// navigation is under way.
	/// </summary>
	static (RetryState, bool) Deliver(RetryState state, PageNow now) => state switch
	{
		RetryState.Owed owed when !now.Handshaking || now.Supersedes(owed.Number) => (new RetryState.Clear(), false),
		RetryState.Owed when now.Navigating => (state, false),
		RetryState.Owed => (state, true),
		_ => (state, false),
	};
}
