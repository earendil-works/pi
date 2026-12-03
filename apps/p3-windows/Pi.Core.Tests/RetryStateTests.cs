// The retries' states and their transitions (RetryState.cs), event by event over every state: a hello sent clears what
// is owed, one sent for a failure awaits its answer; a failure without a handshake or one a later script superseded
// changes nothing; a failure is owed and asked once no navigation is under way; the hello sent for a failure, aborted
// by a navigation, is owed again, failed for the document, stops the asking, and a change failing after it waits for
// its answer; a ready pays what is owed up to it and answers the hello sent for a failure; a navigation's end asks what
// is owed, or drops it once superseded or without a handshake; and which script supersedes which. The traces through
// the production glue: PageModelTests.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class RetryStateTests
{
	static readonly RetryState Clear = new RetryState.Clear();

	/// <summary>
	/// Every state the transitions reach: nothing, a change owed, a retry out, one with a change after it, a stop.
	/// </summary>
	static readonly RetryState[] States =
	[
		Clear, new RetryState.Owed(8), new RetryState.Asking(6, null), new RetryState.Asking(6, 8),
		new RetryState.Stopped(6),
	];

	/// <summary>The page now: hello 6 the latest, change 8 the number taken last, unless told otherwise.</summary>
	static PageNow Now(bool handshaking = true, bool navigating = false, long latest = 8) =>
		new(handshaking, navigating, LastHello: 6, latest);

	/// <summary>
	/// Asserts the state after <paramref name="event"/> in <paramref name="state"/> and whether it asks.
	/// </summary>
	static void AssertNext(
		RetryState state, RetryEvent @event, PageNow now, RetryState expected, bool ask, string? why = null)
	{
		var (next, asked) = RetryStates.Next(state, @event, now);
		Assert.AreEqual(expected, next, why ?? $"{state} after {@event}");
		Assert.AreEqual(ask, asked, why ?? $"{state} after {@event}: asks");
	}

	static RetryEvent Failed(long number, bool aborted = false) => new RetryEvent.Failed(number, aborted);

	static RetryEvent Ready(long sequence) => new RetryEvent.Ready(sequence);

	[TestMethod]
	public void AHelloSentClearsEveryStateAndOneSentForAFailureAwaitsItsAnswer()
	{
		foreach (var state in States)
		{
			AssertNext(state, new RetryEvent.HelloSent(), Now(), Clear, ask: false);
			AssertNext(state, new RetryEvent.RetrySent(9), Now(), new RetryState.Asking(9, null), ask: false);
		}
	}

	[TestMethod]
	public void AFailureWithoutAHandshakeOrOneALaterScriptSupersededChangesNothing()
	{
		foreach (var state in States)
		{
			AssertNext(state, Failed(8), Now(handshaking: false), state, ask: false, $"{state}: no handshake");
			AssertNext(state, Failed(5), Now(), state, ask: false, $"{state}: a hello before the latest's");
			AssertNext(state, Failed(7), Now(), state, ask: false, $"{state}: a change change 8 superseded");
		}
	}

	[TestMethod]
	public void WhichScriptSupersedesWhich()
	{
		var now = new PageNow(Handshaking: true, Navigating: false, LastHello: 6, LatestNumber: 9);
		Assert.IsTrue(now.Supersedes(5), "a script before the latest hello");
		Assert.IsFalse(now.Supersedes(6), "the latest hello: a change asks for no ready");
		Assert.IsTrue(now.Supersedes(7), "a change a later change carried");
		Assert.IsFalse(now.Supersedes(9), "the latest change");
	}

	[TestMethod]
	public void AFailureIsOwedAndAskedOnceNoNavigationIsUnderWay()
	{
		AssertNext(Clear, Failed(8), Now(), new RetryState.Owed(8), ask: true);
		AssertNext(Clear, Failed(6), Now(), new RetryState.Owed(6), ask: true, "the latest hello, a change after it");
		AssertNext(Clear, Failed(8, aborted: true), Now(), new RetryState.Owed(8), ask: true, "aborted: no failure");
		AssertNext(
			Clear, Failed(8), Now(navigating: true), new RetryState.Owed(8), ask: false, "WebView2 would abort it");
		AssertNext(new RetryState.Owed(6), Failed(8), Now(), new RetryState.Owed(8), ask: true, "the later one");
		AssertNext(new RetryState.Owed(8), Failed(6), Now(navigating: true), new RetryState.Owed(8), ask: false,
			"still the later one");
	}

	[TestMethod]
	public void TheHelloSentForAFailureIsOwedAgainWhenANavigationAbortedItAndStopsTheAskingWhenItFailed()
	{
		var asking = new RetryState.Asking(6, null);
		AssertNext(asking, Failed(6, aborted: true), Now(), new RetryState.Owed(6), ask: true, "it never ran");
		AssertNext(asking, Failed(6, aborted: true), Now(navigating: true), new RetryState.Owed(6), ask: false);
		AssertNext(asking, Failed(6), Now(), new RetryState.Stopped(6), ask: false, "no loop");
		// A change failing after it waits for its answer (Astra, the re-review of round 7's fixes: dropped).
		AssertNext(asking, Failed(8), Now(), new RetryState.Asking(6, 8), ask: false);
		AssertNext(new RetryState.Asking(6, 8), Failed(6, aborted: true), Now(), new RetryState.Owed(8), ask: true);
		AssertNext(new RetryState.Asking(6, 8), Failed(6), Now(), new RetryState.Stopped(6), ask: false);
		foreach (bool aborted in new[] { false, true })
			AssertNext(new RetryState.Stopped(6), Failed(8, aborted), Now(), new RetryState.Stopped(6), ask: false);
	}

	[TestMethod]
	public void AReadyPaysWhatIsOwedUpToItAndAnswersTheHelloSentForAFailure()
	{
		AssertNext(new RetryState.Owed(8), Ready(8), Now(navigating: true), Clear, ask: false);
		AssertNext(new RetryState.Owed(8), Ready(7), Now(navigating: true), new RetryState.Owed(8), ask: false);
		AssertNext(new RetryState.Asking(6, null), Ready(6), Now(), Clear, ask: false);
		AssertNext(new RetryState.Asking(6, null), Ready(5), Now(), new RetryState.Asking(6, null), ask: false);
		// What failed after it is asked now (Astra, the re-review of round 7's fixes: the page kept the values before).
		AssertNext(new RetryState.Asking(6, 8), Ready(6), Now(), new RetryState.Owed(8), ask: true);
		AssertNext(new RetryState.Asking(6, 8), Ready(8), Now(), Clear, ask: false, "the page has it");
		AssertNext(new RetryState.Stopped(6), Ready(6), Now(), Clear, ask: false, "its scripts reach it after all");
		AssertNext(new RetryState.Stopped(6), Ready(5), Now(), new RetryState.Stopped(6), ask: false);
		AssertNext(Clear, Ready(9), Now(), Clear, ask: false);
	}

	[TestMethod]
	public void ANavigationsEndAsksWhatIsOwedOrDropsItOnceSupersededOrWithoutAHandshake()
	{
		var ended = new RetryEvent.NavigationEnded();
		var owed = new RetryState.Owed(7);
		AssertNext(owed, ended, Now(latest: 7), owed, ask: true);
		AssertNext(owed, ended, Now(navigating: true, latest: 7), owed, ask: false, "the latest still under way");
		// A change that failed during a download while a later one reached the page (Astra, the re-review of round 7's
		// fixes: a hello then waited for its own ready).
		AssertNext(owed, ended, Now(latest: 8), Clear, ask: false);
		AssertNext(owed, ended, Now(handshaking: false, latest: 7), Clear, ask: false, "a bye meanwhile");
		foreach (var state in States.Where(state => state is not RetryState.Owed))
			AssertNext(state, ended, Now(), state, ask: false);
	}
}
