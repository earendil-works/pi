// The retries' states and their transitions (RetryState.cs), event by event over every state: a hello sent clears what
// is owed, the retry awaits its answer; a failure without a handshake or one a later script superseded changes nothing;
// which script supersedes which; a failure is owed with whether it failed for the document, and sent once no navigation
// is under way, a plain hello for what navigations aborted, the retry for a failure for the document; an owed
// handshake survives a later change; the retry, aborted by a navigation, is owed again, failed for the document, stops
// the asking, and a change failing after it waits for an answer; a ready pays what it covers, answers the retry and
// ends a stop; a navigation's end sends what is owed, or drops it once superseded or without a handshake. The traces
// through the production glue: PageModelTests.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class RetryStateTests
{
	static readonly RetryState Clear = new RetryState.Clear();
	static readonly RetryAsk Nothing = new RetryAsk.Nothing();
	static readonly RetryAsk Replace = new RetryAsk.Replace();
	static readonly RetryAsk Retry = new RetryAsk.Retry();

	/// <summary>
	/// The handshake owed: hello <paramref name="number"/> failed (for the document if <paramref name="failed"/>).
	/// </summary>
	static Debt Hello(long number, bool failed = true) => new(new Missed(number, failed), null);

	/// <summary>
	/// A change owed: change <paramref name="number"/> failed (for the document if <paramref name="failed"/>).
	/// </summary>
	static Debt Change(long number, bool failed = true) => new(null, new Missed(number, failed));

	/// <summary>A change that failed after the retry: change <paramref name="number"/>.</summary>
	static Missed Later(long number, bool failed = true) => new(number, failed);

	/// <summary>Both owed.</summary>
	static Debt Both(Debt hello, Debt change) => hello with { Change = change.Change };

	static RetryState Owed(Debt debt) => new RetryState.Owed(debt);

	/// <summary>Every state the transitions reach.</summary>
	static readonly RetryState[] States =
	[
		Clear, Owed(Change(8)), Owed(Hello(6)), Owed(Both(Hello(6), Change(8))), new RetryState.Asking(6, null),
		new RetryState.Asking(6, Later(8)), new RetryState.Stopped(6, null), new RetryState.Stopped(6, Later(8)),
	];

	/// <summary>
	/// The page now: hello 6 the latest, change 8 the number taken last, nothing answered since, unless told otherwise.
	/// </summary>
	static PageNow Now(bool handshaking = true, bool navigating = false, long latest = 8, long answered = 5) =>
		new(handshaking, navigating, LastHello: 6, latest, answered);

	/// <summary>
	/// Asserts the state after <paramref name="event"/> in <paramref name="state"/> and what it sends.
	/// </summary>
	static void AssertNext(
		RetryState state, RetryEvent @event, PageNow now, RetryState expected, RetryAsk ask, string? why = null)
	{
		var (next, asked) = RetryStates.Next(state, @event, now);
		Assert.AreEqual(expected, next, why ?? $"{state} after {@event}");
		Assert.AreEqual(ask, asked, why ?? $"{state} after {@event}: sends");
	}

	static RetryEvent Failed(long number, bool aborted = false) => new RetryEvent.Failed(number, aborted);

	static readonly RetryEvent Ready = new RetryEvent.Ready();

	[TestMethod]
	public void AHelloSentClearsEveryStateAndTheRetryAwaitsItsAnswer()
	{
		foreach (var state in States)
		{
			AssertNext(state, new RetryEvent.HelloSent(), Now(), Clear, Nothing);
			AssertNext(state, new RetryEvent.RetrySent(9), Now(), new RetryState.Asking(9, null), Nothing);
		}
	}

	[TestMethod]
	public void AFailureWithoutAHandshakeOrOneALaterScriptSupersededChangesNothing()
	{
		foreach (var state in States)
		{
			AssertNext(state, Failed(6), Now(answered: 7), state, Nothing, $"{state}: a ready covered it");
			AssertNext(state, Failed(8), Now(handshaking: false), state, Nothing, $"{state}: no handshake");
			AssertNext(state, Failed(5), Now(), state, Nothing, $"{state}: a script before the latest hello");
			AssertNext(state, Failed(7), Now(), state, Nothing, $"{state}: a change change 8 superseded");
		}
	}

	[TestMethod]
	public void WhichScriptSupersedesWhich()
	{
		var now = new PageNow(Handshaking: true, Navigating: false, LastHello: 6, LatestNumber: 9, Answered: 2);
		Assert.IsTrue(now.Supersedes(5), "a script before the latest hello");
		Assert.IsFalse(now.Supersedes(6), "the latest hello: a change asks for no ready");
		Assert.IsTrue(now.Supersedes(7), "a change a later change carried");
		Assert.IsFalse(now.Supersedes(9), "the latest change");
		// The page said ready to 6 or later: it has the latest hello's values, or the latest change's (Astra, the
		// re-review of the explicit machine: a failure heard after the ready asked again).
		Assert.IsTrue((now with { Answered = 6 }).Supersedes(6));
		Assert.IsTrue((now with { Answered = 9 }).Supersedes(9));
		Assert.IsFalse((now with { Answered = 8 }).Supersedes(9));
	}

	[TestMethod]
	public void AFailureIsOwedWithWhetherItFailedForTheDocumentAndSentOnceNoNavigationIsUnderWay()
	{
		AssertNext(Clear, Failed(8), Now(), Owed(Change(8)), Retry);
		AssertNext(Clear, Failed(6), Now(), Owed(Hello(6)), Retry, "the latest hello");
		// A navigation aborted it: a plain hello, which spends no retry (Astra, the review of the explicit machine).
		AssertNext(Clear, Failed(8, aborted: true), Now(), Owed(Change(8, failed: false)), Replace);
		AssertNext(Clear, Failed(8), Now(navigating: true), Owed(Change(8)), Nothing, "WebView2 would abort it");
		AssertNext(Owed(Change(8, failed: false)), Failed(6), Now(navigating: true),
			Owed(Both(Hello(6), Change(8, failed: false))), Nothing);
		AssertNext(Owed(Hello(6, failed: false)), Failed(8), Now(), Owed(Both(Hello(6, failed: false), Change(8))), Retry,
			"one part failed for the document");
	}

	[TestMethod]
	public void AnOwedHandshakeSurvivesALaterChange()
	{
		// Hello 6 and change 7 aborted by a download, change 8 sent meanwhile: the page still needs its hello (Astra, the
		// review of the explicit machine: change 7's number held both, and 8 superseded it).
		var both = Owed(Both(Hello(6, failed: false), Change(7, failed: false)));
		AssertNext(both, new RetryEvent.NavigationEnded(), Now(), Owed(Hello(6, failed: false)), Replace);
		AssertNext(Owed(Change(7)), new RetryEvent.NavigationEnded(), Now(), Clear, Nothing, "a change 8 carried");
	}

	[TestMethod]
	public void TheRetryIsOwedAgainWhenANavigationAbortedItAndStopsTheAskingWhenItFailed()
	{
		var asking = new RetryState.Asking(6, null);
		AssertNext(asking, Failed(6, aborted: true), Now(), Owed(Hello(6)), Retry, "it never ran: still a retry");
		AssertNext(asking, Failed(6, aborted: true), Now(navigating: true), Owed(Hello(6)), Nothing);
		AssertNext(asking, Failed(6), Now(), new RetryState.Stopped(6, null), Nothing, "no loop");
		// A change failing after it waits for its answer (Astra, the re-review of round 7's fixes: dropped).
		AssertNext(asking, Failed(8), Now(), new RetryState.Asking(6, Later(8)), Nothing);
		var later = new RetryState.Asking(6, Later(8));
		AssertNext(later, Failed(6, aborted: true), Now(), Owed(Both(Hello(6), Change(8))), Retry);
		AssertNext(later, Failed(6), Now(), new RetryState.Stopped(6, Later(8)), Nothing);
		// Stopped, a change failing meanwhile waits for an answer too (Opus, Astra, the review of the explicit machine).
		AssertNext(new RetryState.Stopped(6, null), Failed(8, aborted: true), Now(),
			new RetryState.Stopped(6, Later(8, failed: false)), Nothing);
	}

	[TestMethod]
	public void AReadyPaysWhatItCoversAnswersTheRetryAndEndsAStop()
	{
		// PageModel raises Answered before the machine hears of the ready: Now gives it as it is then.
		var during = Now(navigating: true);
		AssertNext(Owed(Change(8)), Ready, during with { Answered = 8 }, Clear, Nothing);
		AssertNext(Owed(Change(8)), Ready, during with { Answered = 7 }, Owed(Change(8)), Nothing);
		AssertNext(Owed(Both(Hello(6), Change(8))), Ready, during with { Answered = 6 }, Owed(Change(8)), Nothing);
		AssertNext(Owed(Hello(6)), Ready, during, Owed(Hello(6)), Nothing, "a ready to a hello before");
		var asking = new RetryState.Asking(6, null);
		AssertNext(asking, Ready, Now(answered: 6), Clear, Nothing);
		AssertNext(asking, Ready, Now(), asking, Nothing);
		// What failed after it is sent now (Astra, the re-review of round 7's fixes: the page kept the values before).
		AssertNext(new RetryState.Asking(6, Later(8)), Ready, Now(answered: 6), Owed(Change(8)), Retry);
		AssertNext(
			new RetryState.Asking(6, Later(8, failed: false)), Ready, Now(answered: 6), Owed(Change(8, false)), Replace);
		AssertNext(new RetryState.Asking(6, Later(8)), Ready, Now(answered: 8), Clear, Nothing, "the page has it");
		var stopped = new RetryState.Stopped(6, Later(8));
		AssertNext(new RetryState.Stopped(6, null), Ready, Now(answered: 6), Clear, Nothing, "its scripts reach it");
		AssertNext(stopped, Ready, Now(answered: 6), Owed(Change(8)), Retry);
		AssertNext(stopped, Ready, Now(answered: 8), Clear, Nothing);
		AssertNext(stopped, Ready, Now(), stopped, Nothing);
		AssertNext(Clear, Ready, Now(answered: 8), Clear, Nothing);
	}

	[TestMethod]
	public void ANavigationsEndSendsWhatIsOwedOrDropsItOnceSupersededOrWithoutAHandshake()
	{
		var ended = new RetryEvent.NavigationEnded();
		var owed = Owed(Change(7));
		AssertNext(owed, ended, Now(latest: 7), owed, Retry);
		AssertNext(owed, ended, Now(navigating: true, latest: 7), owed, Nothing, "the latest still under way");
		// A change that failed during a download while a later one reached the page (Astra, the re-review of round 7's
		// fixes: a hello then waited for its own ready).
		AssertNext(owed, ended, Now(latest: 8), Clear, Nothing);
		AssertNext(owed, ended, Now(handshaking: false, latest: 7), Clear, Nothing, "a bye meanwhile");
		AssertNext(Owed(Hello(6)), ended, Now(answered: 6), Clear, Nothing, "answered meanwhile");
		foreach (var state in States.Where(state => state is not RetryState.Owed))
			AssertNext(state, ended, Now(), state, Nothing);
	}
}
