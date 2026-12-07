// The document there inert while the window covers it (PageInert.cs), its DevTools calls answered by the test: none
// while covered (a new document starts inert), one change at each change between covered and shown and none for a state
// that changes neither; one call after the other, in order, never inside the Show that asked (one asked from inside a
// call queues behind it); each change a function on the document a first call found, an uncover only on a document of
// the Pi shown; the element that had the focus when the cover rose gets it back once shown and DevTools lets the
// process's group go (none for the body; a failure there, another document's element, changes nothing else); the
// pointer given again once a page shown is inert no more and still shown; a failed call reports nothing and holds up
// none after it; after the page's process ended nothing waits for a call from before, its late answer changes nothing
// (a first call answered from the next document calls no function there), nothing queued behind it is sent, and the
// next process's group is another. The scripts themselves run in Chromium only: the UI tests (WindowTests) read what
// they do; a script that arrives before the parser added the root is tested by neither. Continuations run on the test's
// own thread (TestThread).
using System.Text.Json;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageInertTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");
	static readonly WindowState.Shown Shown = new(Pi, 1);
	static readonly WindowState Loading = new WindowState.Loading(Pi, true, new NavigationState.None());
	static readonly WindowState SignedOut = new WindowState.SignedOut(Pi);

	/// <summary>What the cover's script answers for no element (the body had the focus).</summary>
	const string NoElement = """{ "result": { "type": "object", "subtype": "null", "value": null } }""";

	/// <summary>The calls made, as read (<see cref="Read"/>) and as sent, each with what answers it.</summary>
	readonly List<(string Call, string Parameters, TaskCompletionSource<string> Answer)> calls = [];

	/// <summary>How many times the page was given the pointer again.</summary>
	int givenAgain;

	/// <summary>What a call does before it returns (none: nothing).</summary>
	Action? inside;

	PageInert Make() => new(
		(method, parameters) =>
		{
			var answer = new TaskCompletionSource<string>();
			calls.Add((Read(method, parameters), parameters, answer));
			inside?.Invoke();
			return answer.Task;
		},
		() => givenAgain++,
		error => throw error);

	/// <summary>
	/// A call as the tests compare it: <c>document</c> (the document found, kept in a group), <c>cover</c> or
	/// <c>uncover</c> and the document's id, <c>focus</c> and the element's id, <c>release</c> and the group.
	/// </summary>
	static string Read(string method, string parameters)
	{
		using var json = JsonDocument.Parse(parameters);
		var root = json.RootElement;
		string Text(string name) => root.GetProperty(name).GetString()!;
		return method switch
		{
			"Runtime.evaluate" when Text("objectGroup").StartsWith("pi-cover-") && Text("expression") == "document" =>
				"document",
			"Runtime.callFunctionOn" when Text("functionDeclaration").Contains("atRoot(cover)") =>
				$"cover {Text("objectId")}",
			"Runtime.callFunctionOn" when Text("functionDeclaration").Contains("root.inert = false") =>
				$"uncover {Text("objectId")}",
			"Runtime.callFunctionOn" when Text("functionDeclaration").Contains("focus(") => $"focus {Text("objectId")}",
			"Runtime.releaseObjectGroup" => $"release {Text("objectGroup")}",
			_ => $"{method} {parameters}",
		};
	}

	string[] Calls => [.. calls.Select(entry => entry.Call)];

	/// <summary>The object group the call numbered <paramref name="index"/> keeps its answer in.</summary>
	string Group(int index)
	{
		using var json = JsonDocument.Parse(calls[index].Parameters);
		return json.RootElement.GetProperty("objectGroup").GetString()!;
	}

	/// <summary>
	/// The call numbered <paramref name="index"/> answers <paramref name="answer"/>, then what follows runs.
	/// </summary>
	void Answer(TestThread thread, int index, string answer = "{}")
	{
		calls[index].Answer.SetResult(answer);
		thread.Drain();
	}

	/// <summary>The call numbered <paramref name="index"/> fails as for a document that went.</summary>
	void Fail(TestThread thread, int index)
	{
		calls[index].Answer.SetException(new InvalidOperationException("Cannot find context with specified id"));
		thread.Drain();
	}

	/// <summary>What a script answers for the node with DevTools' id <paramref name="id"/>.</summary>
	static string Node(string id) => $$"""{ "result": { "type": "object", "subtype": "node", "objectId": "{{id}}" } }""";

	/// <summary>
	/// The change from the call numbered <paramref name="index"/> on runs to its end in the document <c>d</c>: a cover
	/// answering <paramref name="focused"/>, or an uncover with no element to give the focus back to.
	/// </summary>
	void Change(TestThread thread, int index, string? focused = null)
	{
		Answer(thread, index, Node("d"));
		Answer(thread, index + 1, focused ?? NoElement);
		if (calls.Count > index + 2 && calls[index + 2].Call.StartsWith("release ")) Answer(thread, index + 2);
	}

	const string Release = "release pi-cover-0";

	[TestMethod]
	public void ACoveredDocumentGetsNoCallAndEachChangeBetweenCoveredAndShownGetsItsCalls() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(new WindowState.Connecting());
		inert.Show(Loading);
		thread.Drain();
		Assert.AreEqual(0, calls.Count, "a new document starts inert");
		inert.Show(Shown);
		inert.Show(Shown with { Asked = 2 });
		Assert.AreEqual(0, calls.Count, "never inside the Show that asked");
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "document" }, Calls);
		Change(thread, 0);
		CollectionAssert.AreEqual(new[] { "document", "uncover d", Release }, Calls, "on the document found");
		Assert.AreEqual(1, givenAgain);
		inert.Show(SignedOut);
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 3);
		CollectionAssert.AreEqual(new[] { "document", "uncover d", Release, "document", "cover d" }, Calls);
		return Task.CompletedTask;
	});

	[TestMethod]
	public void EachCallRunsOnceTheOneBeforeWasAnsweredInTheOrderSent() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(Shown);
		inert.Show(Loading);
		inert.Show(Shown);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "document" }, Calls, "the next waits for the one before");
		Answer(thread, 0, Node("d"));
		CollectionAssert.AreEqual(new[] { "document", "uncover d" }, Calls);
		Answer(thread, 1);
		Answer(thread, 2);
		CollectionAssert.AreEqual(new[] { "document", "uncover d", Release, "document" }, Calls);
		Change(thread, 3);
		CollectionAssert.AreEqual(new[] { "document", "uncover d", Release, "document", "cover d", "document" }, Calls);
		return Task.CompletedTask;
	});

	[TestMethod]
	public void AShowFromInsideACallQueuesBehindIt() => TestThread.Run(thread =>
	{
		// A WebView2 call may raise an event inside it, and the window covers the page again from there.
		var inert = Make();
		inside = () =>
		{
			inside = null;
			inert.Show(Loading);
		};
		inert.Show(Shown);
		thread.Drain();
		CollectionAssert.AreEqual(new[] { "document" }, Calls, "the cover waits for the uncover");
		Change(thread, 0);
		CollectionAssert.AreEqual(new[] { "document", "uncover d", Release, "document" }, Calls);
		Assert.AreEqual(0, givenAgain, "covered again meanwhile");
		return Task.CompletedTask;
	});

	[TestMethod]
	public void TheElementThatHadTheFocusGetsItBackOnceShownAndDevToolsLetsTheGroupGo() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 0);
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 3, Node("7"));
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 5, Node("d"));
		Answer(thread, 6);
		CollectionAssert.AreEqual(
			new[] { "document", "uncover d", Release, "document", "cover d", "document", "uncover d", "focus 7" }, Calls);
		Answer(thread, 7);
		Assert.AreEqual(1, givenAgain, "the pointer waits for the release");
		Assert.AreEqual(Release, calls[8].Call);
		Answer(thread, 8);
		Assert.AreEqual(2, givenAgain);
		// Given back once: the next cover over the body keeps nothing.
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 9);
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 11);
		Assert.AreEqual(14, calls.Count, "no element to give the focus back to");
		Assert.AreEqual(3, givenAgain);
		return Task.CompletedTask;
	});

	[TestMethod]
	public void AnElementOfADocumentThatWentChangesNothingElse() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 0);
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 3, Node("7"));
		// A new document is shown: the element was the one before's, which went, and with it what DevTools kept.
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 5, Node("e"));
		Answer(thread, 6);
		Fail(thread, 7);
		Answer(thread, 8);
		CollectionAssert.AreEqual(
			new[] { "document", "uncover d", Release, "document", "cover d", "document", "uncover e", "focus 7", Release },
			Calls);
		Assert.AreEqual(2, givenAgain, "the page shown is given the pointer again");
		// An uncover that failed keeps no element for later: the next cover's own counts.
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 9, Node("8"));
		inert.Show(Shown);
		thread.Drain();
		Fail(thread, 11);
		inert.Show(Loading);
		thread.Drain();
		Fail(thread, 12);
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 13);
		Assert.AreEqual(Release, calls[15].Call, "the element of a document whose cover failed given the focus");
		Assert.AreEqual(16, calls.Count);
		Assert.AreEqual(3, givenAgain);
		return Task.CompletedTask;
	});

	[TestMethod]
	public void APageShownIsGivenThePointerAgainOnceItIsInertNoMoreAndStillShown() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 0, Node("d"));
		Answer(thread, 1);
		Assert.AreEqual(0, givenAgain, "not before the group was let go");
		Answer(thread, 2);
		Assert.AreEqual(1, givenAgain);
		// Covered again before the uncover ended: no pointer for a covered page.
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 3);
		inert.Show(Shown);
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 5);
		Assert.AreEqual(1, givenAgain, "covered again meanwhile");
		Change(thread, 8);
		Assert.AreEqual(1, givenAgain, "a cover gives no pointer");
		return Task.CompletedTask;
	});

	[TestMethod]
	public void OnlyTheLatestChangesUncoverTellsThePageIsInertNoMore() => TestThread.Run(thread =>
	{
		// Shown, covered and shown again while the first uncover is under way: it ends with the page shown, but the
		// document there now is still inert until the latest uncover.
		var inert = Make();
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 0, Node("d"));
		inert.Show(Loading);
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 1);
		Answer(thread, 2);
		Assert.AreEqual(0, givenAgain, "an uncover before the latest change");
		Change(thread, 3);
		Change(thread, 5);
		Assert.AreEqual(1, givenAgain);
		CollectionAssert.AreEqual(
			new[] { "document", "uncover d", Release, "document", "cover d", "document", "uncover d", Release }, Calls);
		return Task.CompletedTask;
	});

	[TestMethod]
	public void AFailedCallReportsNothingAndHoldsUpNoneAfterIt() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(Shown);
		inert.Show(Loading);
		thread.Drain();
		Fail(thread, 0);
		Assert.AreEqual(0, givenAgain, "a page whose uncover failed is given no pointer");
		CollectionAssert.AreEqual(new[] { "document", "document" }, Calls);
		Fail(thread, 1);
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 2, Node("d"));
		Fail(thread, 3);
		CollectionAssert.AreEqual(new[] { "document", "document", "document", "uncover d" }, Calls, "no release");
		Assert.AreEqual(0, givenAgain);
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 4);
		Assert.AreEqual("cover d", calls[5].Call);
		return Task.CompletedTask;
	});

	[TestMethod]
	public void AfterThePagesProcessEndedNothingWaitsForACallFromBeforeAndNothingQueuedBehindItIsSent() =>
		TestThread.Run(thread =>
		{
			var inert = Make();
			inert.Show(Shown);
			thread.Drain();
			Change(thread, 0);
			// Covered, its first call never answered, an uncover and a cover queued behind it: the process ended.
			inert.Show(Loading);
			inert.Show(Shown);
			inert.Show(Loading);
			thread.Drain();
			inert.ProcessEnded();
			// The window covers the page (the reload): the next document starts inert, so no call.
			inert.Show(Loading);
			thread.Drain();
			Assert.AreEqual(4, calls.Count);
			// Shown: the uncover at once, not behind the calls from before, its group the next process's.
			inert.Show(Shown);
			thread.Drain();
			Change(thread, 4);
			CollectionAssert.AreEqual(
				new[] { "document", "uncover d", Release, "document", "document", "uncover d", "release pi-cover-1" },
				Calls);
			// The next process's document in its own group, which a release from before lets none of go.
			Assert.AreEqual("pi-cover-1", Group(4));
			Assert.AreEqual(2, givenAgain);
			// The call from before answers late, after the shown page's uncover (from the next document, or failing):
			// nothing queued behind it is sent, so no cover reaches the page shown.
			Answer(thread, 3, Node("next"));
			Assert.AreEqual(7, calls.Count, "a call from before led to another");
			Assert.AreEqual(2, givenAgain);
			return Task.CompletedTask;
		});

	[TestMethod]
	public void AChangeWhoseFunctionIsAnsweredAfterTheProcessEndedLeadsToNothing() => TestThread.Run(thread =>
	{
		var inert = Make();
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 0, Node("d"));
		// Its function on its way as the page's process ends.
		inert.ProcessEnded();
		Answer(thread, 1);
		CollectionAssert.AreEqual(new[] { "document", "uncover d" }, Calls, "no release into the next process");
		Assert.AreEqual(0, givenAgain);
		// A cover's: no element kept from the document before.
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 2);
		inert.Show(Loading);
		thread.Drain();
		Answer(thread, 5, Node("d"));
		inert.ProcessEnded();
		Answer(thread, 6, Node("7"));
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 7);
		Assert.IsFalse(Calls.Contains("focus 7"), "an element of the process before given the focus");
		return Task.CompletedTask;
	});

	[TestMethod]
	public void AnUncoverTakesTheInertnessOnlyFromADocumentOfThePiShown() => TestThread.Run(thread =>
	{
		// The first call answered from another origin's document (WebView2's error page as the page's process ends):
		// nothing given back, no group let go, no pointer; the next cover goes all the same.
		var inert = Make();
		inert.Show(Shown);
		thread.Drain();
		Change(thread, 0);
		inert.Show(Loading);
		thread.Drain();
		Change(thread, 3, Node("7"));
		inert.Show(Shown);
		thread.Drain();
		Answer(thread, 5, Node("error"));
		using (var sent = JsonDocument.Parse(calls[6].Parameters))
		{
			var argument = sent.RootElement.GetProperty("arguments")[0].GetProperty("value").GetString();
			Assert.AreEqual("https://pi-stand-in.example", argument, "the origin of the Pi shown");
		}
		Answer(thread, 6, """{ "result": { "type": "boolean", "value": false } }""");
		CollectionAssert.AreEqual(
			new[] { "document", "uncover d", Release, "document", "cover d", "document", "uncover error" }, Calls);
		Assert.AreEqual(1, givenAgain);
		inert.Show(Loading);
		thread.Drain();
		Assert.AreEqual("document", calls[7].Call, "the next cover");
		return Task.CompletedTask;
	});
}
