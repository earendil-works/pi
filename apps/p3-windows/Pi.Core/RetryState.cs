// What the window gives the page again after a script failed, as one explicit state machine beside the window's own
// (WindowState.cs): a pure function from the state, an event and what the page is now (`PageNow`) to the next state
// and what to send the page (`RetryAsk`: nothing, a fresh `hello` in place of scripts a navigation aborted, or the
// retry for a failure; PageModel sends it and tells the machine).
//
//   Clear     nothing owed, no retry out
//   Owed      the page is owed its handshake, a change, or both (`Debt`), given once no navigation is under way
//   Asking    the retry awaits its `ready`; what fails meanwhile waits for that answer
//   Stopped   the retry failed for the document too: nothing more is sent until the page answers or a `hello` is sent
//
// A failed script can only leave the document there without the values or the `hello` it was sent, and a fresh `hello`
// carries both (and has the pointer given again): so a failure never signs in again (the owner, review of the
// migration, round 7). What the page is owed has two parts, each with whether it failed for the document or a
// navigation aborted it: its handshake (the latest `hello` failed: only a `hello` gives it) and the latest failed
// change (a later change gives it too, `PageNow.Supersedes`). Only while a handshake with the document there stands.
// It is given once no navigation is under way (WebView2 aborts scripts then; a commit's own `hello` carries it), one
// `hello` at a time: in place of what navigations aborted, a plain `hello` (nothing failed for the document; its own
// failure is the first that does); for a failure for the document, the retry. The page's `ready` pays what it covers.
// A navigation's abort of the retry owes it again; its own failure stops the asking, and the page is left as it is:
// shown, or covered until the cover's fallback offers Reload (ERNDL-1474, section 5; built with ERNDL-1214). No loop:
// each plain `hello` needs a navigation's abort, and a retry the page's answer, an abort or another `hello` before the
// next.
namespace Pi.Core;

/// <summary>Where the window is in giving the page again what failed scripts did not.</summary>
public abstract record RetryState
{
	/// <summary>Nothing owed, no retry out.</summary>
	public sealed record Clear : RetryState;

	/// <summary>The page is owed <paramref name="Debt"/>, given once no navigation is under way.</summary>
	public sealed record Owed(Debt Debt) : RetryState;

	/// <summary>
	/// The retry numbered <paramref name="Hello"/> awaits its <c>ready</c>; <paramref name="Later"/>: a change that
	/// failed meanwhile, owed once the page answers.
	/// </summary>
	public sealed record Asking(long Hello, Debt Later) : RetryState;

	/// <summary>
	/// The retry numbered <paramref name="Hello"/> failed for the document too: nothing more is sent until the page
	/// answers it or later values, or another <c>hello</c> is sent. <paramref name="Later"/>: a change that failed
	/// meanwhile, owed once the page answers.
	/// </summary>
	public sealed record Stopped(long Hello, Debt Later) : RetryState;
}

/// <summary>
/// A failed script the page is owed: the values numbered <paramref name="Number"/>; <paramref name="Failed"/>: it
/// failed for the document (else a navigation aborted it).
/// </summary>
public readonly record struct Missed(long Number, bool Failed);

/// <summary>
/// What the page is owed: its handshake (<paramref name="Hello"/>: the latest <c>hello</c> failed, which only a
/// <c>hello</c> gives) and the latest failed change (<paramref name="Change"/>), each if any.
/// </summary>
public readonly record struct Debt(Missed? Hello, Missed? Change)
{
	/// <summary>Nothing owed.</summary>
	public static readonly Debt None = new(null, null);

	/// <summary>Whether nothing is owed.</summary>
	public bool Paid => Hello is null && Change is null;

	/// <summary>Whether any of it failed for the document: then the <c>hello</c> that gives it is the retry.</summary>
	public bool Failed => Hello is { Failed: true } || Change is { Failed: true };

	/// <summary>
	/// With <paramref name="missed"/> owed too: the latest <c>hello</c>'s if <paramref name="hello"/>, else a change,
	/// which takes the place of the change before (a later change carries what it carried).
	/// </summary>
	public Debt With(Missed missed, bool hello) => hello ? this with { Hello = missed } : this with { Change = missed };

	/// <summary>
	/// What is still owed with the page as <paramref name="now"/> says: each part no later script or <c>ready</c>
	/// superseded.
	/// </summary>
	public Debt Current(PageNow now) => new(
		Hello is { } hello && !now.Supersedes(hello.Number) ? hello : null,
		Change is { } change && !now.Supersedes(change.Number) ? change : null);

	/// <summary>
	/// What is left once the page said <c>ready</c> to the values numbered <paramref name="sequence"/>.
	/// </summary>
	public Debt After(long sequence) => new(
		Hello is { } hello && hello.Number > sequence ? hello : null,
		Change is { } change && change.Number > sequence ? change : null);
}

/// <summary>
/// What the page is now, as the retries need it: whether a handshake with the document there stands
/// (<paramref name="Handshaking"/>) and a navigation away from it is under way (<paramref name="Navigating"/>), the
/// number of the latest <c>hello</c> sent (<paramref name="LastHello"/>), the number taken last, for a <c>hello</c>
/// or a change (<paramref name="LatestNumber"/>), and the highest number the page said <c>ready</c> to
/// (<paramref name="Answered"/>).
/// </summary>
public readonly record struct PageNow(
	bool Handshaking, bool Navigating, long LastHello, long LatestNumber, long Answered)
{
	/// <summary>
	/// Whether the script with the values numbered <paramref name="number"/> was superseded: the page said
	/// <c>ready</c> to it or later values, so it has them; or a later <c>hello</c> carried what it carried (also the one
	/// a new document or a sign-in's got), and so did a later change, unless it is a <c>hello</c> (a change asks for no
	/// <c>ready</c>). The later one's own failure counts.
	/// </summary>
	public bool Supersedes(long number) => number <= Answered || (number != LastHello && number < LatestNumber);
}

/// <summary>What happened, as the retries take it.</summary>
public abstract record RetryEvent
{
	/// <summary>
	/// The script with the values numbered <paramref name="Number"/> failed; <paramref name="Aborted"/>: a navigation
	/// was under way when it was sent or started since (WebView2 aborts it: nothing failed for the document).
	/// </summary>
	public sealed record Failed(long Number, bool Aborted) : RetryEvent;

	/// <summary>The page said the values numbered <paramref name="Sequence"/> (or newer) are on screen.</summary>
	public sealed record Ready(long Sequence) : RetryEvent;

	/// <summary>A navigation ended.</summary>
	public sealed record NavigationEnded : RetryEvent;

	/// <summary>
	/// A <c>hello</c> was sent, not the retry (a commit's, an answer to the page's, one in place of aborted scripts): it
	/// carries all.
	/// </summary>
	public sealed record HelloSent : RetryEvent;

	/// <summary>The retry was sent, numbered <paramref name="Number"/> (the machine asked for it).</summary>
	public sealed record RetrySent(long Number) : RetryEvent;
}

/// <summary>What the window sends the page after a transition.</summary>
public abstract record RetryAsk
{
	/// <summary>Nothing.</summary>
	public sealed record Nothing : RetryAsk;

	/// <summary>
	/// A plain <c>hello</c>, in place of scripts navigations aborted (then <see cref="RetryEvent.HelloSent"/>).
	/// </summary>
	public sealed record Replace : RetryAsk;

	/// <summary>The retry, for a failure for the document (then <see cref="RetryEvent.RetrySent"/>).</summary>
	public sealed record Retry : RetryAsk;
}

/// <summary>The retries' state machine.</summary>
public static class RetryStates
{
	/// <summary>
	/// The state after <paramref name="event"/> in <paramref name="state"/>, with the page as <paramref name="now"/>
	/// says, and what the window sends the page now.
	/// </summary>
	public static (RetryState State, RetryAsk Ask) Next(RetryState state, RetryEvent @event, PageNow now) =>
		@event switch
		{
			RetryEvent.HelloSent => (new RetryState.Clear(), Nothing),
			RetryEvent.RetrySent sent => (new RetryState.Asking(sent.Number, Debt.None), Nothing),
			// The page ended the handshake (a `bye`, another version) or none began; or a later script carried it.
			RetryEvent.Failed failed when !now.Handshaking || now.Supersedes(failed.Number) => (state, Nothing),
			RetryEvent.Failed failed => Deliver(Fail(state, failed, now), now),
			RetryEvent.Ready ready => Deliver(Answer(state, ready.Sequence), now),
			RetryEvent.NavigationEnded => Deliver(state, now),
			_ => (state, Nothing),
		};

	static readonly RetryAsk Nothing = new RetryAsk.Nothing();

	/// <summary>A failure that counts, taken in: owed, or the asking stopped.</summary>
	static RetryState Fail(RetryState state, RetryEvent.Failed failed, PageNow now)
	{
		var missed = new Missed(failed.Number, !failed.Aborted);
		bool hello = failed.Number == now.LastHello;
		return state switch
		{
			// The retry (the latest `hello`): a navigation's abort owes it again, still for a failure for the document; a
			// failure of its own stops the asking.
			RetryState.Asking asking when hello => failed.Aborted
				? Owe(asking.Later with { Hello = missed with { Failed = true } })
				: new RetryState.Stopped(asking.Hello, asking.Later),
			RetryState.Asking asking => asking with { Later = asking.Later.With(missed, hello: false) },
			RetryState.Stopped stopped => stopped with { Later = stopped.Later.With(missed, hello: false) },
			RetryState.Owed owed => Owe(owed.Debt.With(missed, hello)),
			_ => Owe(Debt.None.With(missed, hello)),
		};
	}

	/// <summary>Owing <paramref name="debt"/>: clear once it is paid.</summary>
	static RetryState Owe(Debt debt) => debt.Paid ? new RetryState.Clear() : new RetryState.Owed(debt);

	/// <summary>
	/// The page said <c>ready</c> to the values numbered <paramref name="sequence"/>: what it covers is paid, the retry
	/// answered (what failed meanwhile still owed), a stop ended.
	/// </summary>
	static RetryState Answer(RetryState state, long sequence) => state switch
	{
		RetryState.Owed owed => Owe(owed.Debt.After(sequence)),
		RetryState.Asking asking when sequence >= asking.Hello => Owe(asking.Later.After(sequence)),
		RetryState.Stopped stopped when sequence >= stopped.Hello => Owe(stopped.Later.After(sequence)),
		_ => state,
	};

	/// <summary>
	/// Sends the page what it is owed once it can: nothing without a handshake, what a later script or <c>ready</c>
	/// superseded dropped, kept while a navigation is under way; a plain <c>hello</c> in place of what navigations
	/// aborted, the retry for a failure for the document.
	/// </summary>
	static (RetryState, RetryAsk) Deliver(RetryState state, PageNow now)
	{
		if (state is not RetryState.Owed owed) return (state, Nothing);
		if (!now.Handshaking) return (new RetryState.Clear(), Nothing);
		var debt = owed.Debt.Current(now);
		var next = Owe(debt);
		if (debt.Paid || now.Navigating) return (next, Nothing);
		return (next, debt.Failed ? new RetryAsk.Retry() : new RetryAsk.Replace());
	}
}
