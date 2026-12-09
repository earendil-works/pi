// The bridge's calls into one web view (WebViewBridge.cs), its scripts run by the test and held as long as it likes, as
// WebView2 may take its time: the scripts run one after the other in the order sent, each once the one before was run,
// also when that one failed; a pointer goes in its place among them unless a newer one was given before its turn (the
// ones between left out), so one given after a hello reaches the page after it, and one given before a change before
// it; what waits when the Pi trusted changes (a sign-in, also to the same Pi) goes nowhere; the numbers grow with each
// hello and change, none before values or while signed out, and never start again in this web view, also not across a
// sign-in; a change is sent only while a Pi is trusted; silent, the bridge drops what waits and sends nothing until it
// speaks again; every script is observed, a pointer's apart with its check that it is still the latest, one with values
// with its number and whether it is a hello, also one refused at once.
// Continuations run on the test's own thread (TestThread), as on the window's dispatcher.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class WebViewBridgeTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly SafeAreas Values = SafeAreas.Measure(1000, new CaptionBar(48, 0, 138));
	static readonly SafeAreas Wider = SafeAreas.Measure(1100, new CaptionBar(48, 0, 138));

	/// <summary>
	/// The scripts run so far, as kind and number and as written, and the run of each, to finish as the test says.
	/// </summary>
	readonly List<(string Sent, string Script, TaskCompletionSource Done)> runs = [];
	/// <summary>
	/// Each script sent, as observed: its task and, for one with values (how it ended goes to the model), its number
	/// and whether it is a hello, for a pointer's (whose failure goes to the model and the pointer), the number of the
	/// values before it and whether it is still the latest pointer.
	/// </summary>
	readonly List<(Task Sent, (long Number, bool Hello)? Values, (long Number, Func<bool> Latest)? Pointer)> observed =
		[];

	/// <summary>
	/// What the next script run fails with at once, as WebView2 may (none: it runs as the test says): thrown by the call
	/// itself if <c>Throws</c>, else as the task it returns.
	/// </summary>
	(Exception Error, bool Throws)? refuseAtOnce;

	WebViewBridge bridge = null!;

	[TestInitialize]
	public void Make() => bridge = new WebViewBridge(
		script =>
		{
			var done = new TaskCompletionSource();
			runs.Add((Scripts.Sent(script), script, done));
			if (refuseAtOnce is { Throws: true } thrown) throw thrown.Error;
			return refuseAtOnce is { } refused ? Task.FromException(refused.Error) : done.Task;
		},
		(sent, number, hello) => observed.Add((sent, (number, hello), null)),
		(sent, number, latest) => observed.Add((sent, null, (number, latest))));

	string[] Ran => [.. runs.Select(run => run.Sent)];

	/// <summary>The point the <paramref name="run"/>-th script run gave, as JSON.</summary>
	string At(int run)
	{
		using var detail = Scripts.Split(runs[run].Script).Detail;
		return detail.RootElement.GetProperty("at").GetRawText();
	}

	/// <summary>Values in place and the Pi trusted: numbers to give.</summary>
	void SignIn()
	{
		bridge.Update(Values);
		bridge.Trust(Pi);
	}

	[TestMethod]
	public void ScriptsRunOneAfterTheOtherInTheOrderSentAlsoAfterAFailure() => TestThread.Run(thread =>
	{
		SignIn();
		bridge.Hello();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Update(Wider);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "hello 1" }, Ran, "the hello runs; the rest waits for it");
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "hello 1", "pointer 1" }, Ran);
		runs[1].Done.SetException(new InvalidOperationException("the pointer failed"));
		thread.Drain();
		CollectionAssert.AreEqual(
			new[] { "hello 1", "pointer 1", "values 2" }, Ran, "a failure holds up nothing after it");
		Assert.AreEqual(3, observed.Count, "every script observed");
		Assert.IsTrue(observed[1].Sent.IsFaulted);
		// Each script with values observed with its number and whether it is a hello, for the model to tell a failure
		// the latest hello carries and the latest hello that ran.
		CollectionAssert.AreEqual(
			new (long, bool)?[] { (1, true), null, (2, false) }, observed.Select(script => script.Values).ToArray());
		Assert.AreEqual(1, observed[1].Pointer!.Value.Number, "the pointer, after the hello's values");
	});

	[TestMethod]
	public void AScriptRefusedAtOnceIsObservedAsOneThatFailed() => TestThread.Run(thread =>
	{
		// Both forms of refusing at once (Astra, review of the migration, round 9).
		SignIn();
		foreach (bool throws in new[] { false, true })
		{
			refuseAtOnce = (new InvalidOperationException("refused"), throws);
			bridge.Hello();
			thread.Drain();
			Assert.IsTrue(observed[^1].Sent.IsFaulted, $"throws: {throws}");
		}
	});

	[TestMethod]
	public void SilentTheBridgeDropsWhatWaitsAndSendsNothingUntilItSpeaksAgain() => TestThread.Run(thread =>
	{
		// Show anyway (ERNDL-1474, section 5): the app says nothing until the page's next hello or a commit.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Hello();
		bridge.Speak(false);
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran, "the hello waiting goes nowhere");
		Assert.IsTrue(observed[1].Sent.IsCompletedSuccessfully, "the hello: it can no longer fail");
		Assert.IsNull(bridge.Hello(), "no hello while silent");
		bridge.Update(Wider);
		bridge.Pointer(2, null);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran, "no change nor pointer while silent");
		bridge.Speak(true);
		Assert.AreEqual(2, bridge.Hello(), "the numbers go on");
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 2" }, Ran);
		Assert.AreEqual(HostBridge.Hello(Wider, 2, Pi), runs[^1].Script, "with the values given while silent");
		// The script before held across the silence and back (Astra, the recovery's review round 6): still only the new
		// hello runs after it, with the values given meanwhile.
		Make();
		runs.Clear();
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Hello();
		bridge.Speak(false);
		bridge.Update(Wider);
		bridge.Speak(true);
		bridge.Hello();
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 2" }, Ran);
		Assert.AreEqual(HostBridge.Hello(Wider, 2, Pi), runs[^1].Script);
	});

	[TestMethod]
	public void ThePointerGoesAsTheLatestOnceTheOneBeforeWasRunAndAfterAHelloSentBeforeIt() => TestThread.Run(thread =>
	{
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Pointer(2, new CssPoint(11, 10));
		bridge.Hello();
		bridge.Pointer(3, new CssPoint(12, 10));
		bridge.Pointer(4, null);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran);
		runs[0].Done.SetResult();
		thread.Drain();
		// The hello was sent before the latest pointer: it runs first, the pointer once it was run; the pointers between
		// are left out.
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 1" }, Ran);
		runs[1].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 1", "pointer 4" }, Ran);
		Assert.AreEqual("null", At(2), "pointer 4's own point");
		runs[2].Done.SetException(new OperationCanceledException("aborted"));
		thread.Drain();
		// A pointer that failed lets the next go all the same.
		bridge.Pointer(5, new CssPoint(13, 10));
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "hello 1", "pointer 4", "pointer 5" }, Ran);
	});

	[TestMethod]
	public void APointerKeepsItsPlaceAmongTheMessages() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: a pointer given while one was on its way went out after a change sent
		// after it.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Pointer(2, new CssPoint(11, 10));
		bridge.Update(Wider);
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 2" }, Ran);
		runs[1].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 2", "values 1" }, Ran);
	});

	[TestMethod]
	public void APointerMovingWhileAScriptIsHeldTakesOnePlace() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 3: each move took a place of its own while a script was held.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		for (int ask = 2; ask <= 100; ask++) bridge.Pointer(ask, new CssPoint(ask, 10));
		Assert.AreEqual(2, observed.Count, "the pointer on its way and one place waiting");
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 100" }, Ran);
		Assert.AreEqual("""{"x":100,"y":10}""", At(1), "pointer 100's own point");
	});

	[TestMethod]
	public void APointerThatFailedAfterANewerOneWasGivenIsNoLongerTheLatest() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 4: such failures asked the page again and then signed in again; also one
		// heard (on a later turn) after the newer pointer was given.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		runs[0].Done.SetException(new OperationCanceledException("aborted"));
		Assert.IsTrue(observed[0].Pointer!.Value.Latest(), "pointer 1: the latest when it failed");
		bridge.Pointer(2, new CssPoint(11, 10));
		thread.Drain();
		Assert.IsFalse(observed[0].Sent.IsCompletedSuccessfully);
		Assert.IsFalse(observed[0].Pointer!.Value.Latest(), "pointer 1: 2 replaced it before its failure was heard");
		// The latest one is given again at the next look; a hello is observed with its values.
		runs[1].Done.SetException(new OperationCanceledException("aborted"));
		thread.Drain();
		Assert.IsFalse(observed[1].Sent.IsCompletedSuccessfully);
		Assert.IsTrue(observed[1].Pointer!.Value.Latest(), "pointer 2: the latest");
		bridge.Hello();
		bridge.Pointer(3, null);
		Assert.IsNull(observed[2].Pointer, "the hello: its values'");
	});

	[TestMethod]
	public void WhatWaitsAtASignInGoesNowhere() => TestThread.Run(thread =>
	{
		// Astra, review of the migration, round 2: a queued hello ran in the document of a sign-in given up, and a
		// waiting pointer took the next sign-in's origin.
		SignIn();
		bridge.Pointer(1, new CssPoint(10, 10));
		bridge.Hello();
		bridge.Pointer(2, new CssPoint(11, 10));
		// Signed out and in again, to the same Pi.
		bridge.Trust(null);
		bridge.Trust(Pi);
		runs[0].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1" }, Ran, "neither the hello nor the pointer waiting");
		Assert.IsTrue(observed[1].Sent.IsCompletedSuccessfully, "the hello: nowhere to fail");
		// What this sign-in sends goes, a pointer first: the place the one before held is no more.
		bridge.Pointer(3, null);
		bridge.Hello();
		thread.Drain();
		runs[1].Done.SetResult();
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "pointer 1", "pointer 3", "hello 2" }, Ran);
	});

	[TestMethod]
	public void NumbersGrowWithEachHelloAndChangeAndNeverStartAgain() => TestThread.Run(thread =>
	{
		Assert.IsNull(bridge.Hello(), "no values");
		bridge.Update(Values);
		Assert.IsNull(bridge.Hello(), "no Pi trusted");
		bridge.Trust(Pi);
		Assert.AreEqual(1, bridge.Hello());
		thread.Drain();
		runs[0].Done.SetResult();
		thread.Drain();
		bridge.Update(Wider);
		thread.Drain();
		runs[1].Done.SetResult();
		thread.Drain();
		// Signed out: nothing sent, no number; signed in again, the numbers go on.
		bridge.Trust(null);
		bridge.Update(Values);
		bridge.Pointer(1, null);
		Assert.IsNull(bridge.Hello());
		bridge.Trust(Pi);
		Assert.AreEqual(3, bridge.Hello());
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "hello 1", "values 2", "hello 3" }, Ran);
	});
}
