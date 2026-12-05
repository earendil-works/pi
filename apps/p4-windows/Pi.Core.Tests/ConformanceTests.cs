// The bridge's shared conformance cases (`conformance.json`, ERNDL-1474, section 8; the page side's fixture in
// `apps/p4/plugins/host-bridge/test/fixture/`, which the project copies beside the tests) against the app: the app
// reads each of the page's messages as the case expects (taken, ignored quietly, reported, or a `hello` in another
// version), and the window's model with its state machine and the bridge's numbering and sends (WebViewBridge, its
// scripts run by the test and read back) follows every trace for any host and for the apps: whether the page is covered
// after each event, and which `hello` and `values` the app sends, by number (the pointer wired through PageLink, as in
// PageHost, given again at each hello, its scripts in the same chain; the traces read none of them). The cases' host
// messages are the page's to read (the app reads none), and its route keys the host's that speaks `route` (the app
// drops a route once it fits).
//
// The traces start as a host does: the page covered with nothing asked, the values measured, the numbers at 0. The
// model gets there as the app does: measured, it opens the sign-in's document, finds a valid sign-in kept there and
// loads the Pi's root, whose document commits; the bridge trusts the Pi only from the trace's start, so that commit
// asks nothing yet. A trace's commit is a navigation of the page's that starts, commits and ends, as WebView2 tells it;
// a change of the values is the bridge's `Update`.
using System.Text.Json;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class ConformanceTests
{
	static readonly Uri Pi = new("https://pi-stand-in.example");

	/// <summary>A document of the Pi, as WebView2 gives its address at the commit.</summary>
	static readonly string PiPage = Pi + "stand-in.html";

	/// <summary>The fixture's cases.</summary>
	static JsonElement Cases()
	{
		string path = Path.Combine(AppContext.BaseDirectory, "conformance.json");
		using var document = JsonDocument.Parse(File.ReadAllText(path));
		return document.RootElement.Clone();
	}

	[TestMethod]
	public void TheAppReadsEachPageMessageAsTheCaseExpects()
	{
		var messages = Cases().GetProperty("pageMessages").EnumerateArray().ToList();
		Assert.IsTrue(messages.Count > 0);
		foreach (var message in messages)
		{
			string name = message.GetProperty("name").GetString()!;
			var reading = PageReading.Parse(message.GetProperty("message").GetRawText());
			string read = reading switch
			{
				PageReading.Take => "take",
				PageReading.Ignore => "ignore",
				PageReading.Report => "report",
				PageReading.Foreign => "foreign",
				_ => reading.ToString(),
			};
			Assert.AreEqual(message.GetProperty("expect").GetString(), read, name);
		}
	}

	[TestMethod]
	public void TheWindowFollowsEveryTraceForAnyHostAndForTheApps() => TestThread.Run(thread =>
	{
		var traces = Cases().GetProperty("traces").EnumerateArray().ToList();
		Assert.IsTrue(traces.Count > 0);
		foreach (var trace in traces)
		{
			string name = trace.GetProperty("name").GetString()!;
			Assert.IsTrue(trace.GetProperty("hosts").GetString() is "any" or "app", name);
			var host = new Host();
			int step = 0;
			foreach (var expected in trace.GetProperty("steps").EnumerateArray())
			{
				step++;
				host.Take(expected.GetProperty("event"));
				// What comes on a later turn counts too (a script's failure, a send): drained first (Astra, review of the
				// migration, round 11).
				thread.Drain();
				CollectionAssert.AreEqual(Array.Empty<string>(), host.Failures, $"{name}, step {step}: every script ran");
				var sends = expected.GetProperty("sends").EnumerateArray()
					.Select(send => $"{send.GetProperty("kind").GetString()} {send.GetProperty("sequence").GetInt64()}")
					.ToArray();
				CollectionAssert.AreEqual(sends, host.Sent.ToArray(), $"{name}, step {step}: sent");
				Assert.AreEqual(
					expected.GetProperty("covered").GetBoolean(), host.Covered, $"{name}, step {step}: {host.State}");
			}
		}
	});

	/// <summary>
	/// A host as the app runs one, without WebView2: the window's model, its state machine and the bridge, at a trace's
	/// start.
	/// </summary>
	sealed class Host : IPageView, IPiChannel
	{
		readonly PageModel model;
		/// <summary>The link to the page, as PageHost has it: the bridge's scripts and the pointer.</summary>
		readonly PageLink link;
		/// <summary>The Pi the model trusts, which the bridge trusts from the trace's start.</summary>
		Uri? trusted;
		bool started;
		/// <summary>The window's width, in CSS pixels: each change of the values makes it one wider.</summary>
		double width = 1000;
		/// <summary>The last navigation's id.</summary>
		ulong navigation = 1;
		/// <summary>The bridge's hellos and values for the event under way, as the trace writes them.</summary>
		readonly List<string> sent = [];

		/// <summary>
		/// What the app sent for the last event, as the trace writes it: read once the test drained the turns after it.
		/// </summary>
		public IReadOnlyList<string> Sent => sent;
		/// <summary>
		/// Every failure the link reported (a failed script would be one the trace does not read): none, the test checks.
		/// </summary>
		public List<string> Failures { get; } = [];

		/// <summary>The host at a trace's start: covered, nothing asked, the values measured.</summary>
		public Host()
		{
			model = new PageModel(this, this, new RecoveryBudget(), TimeSpan.FromSeconds(1));
			link = new PageLink(
				Run, model.Stamp, (called, _) => Failures.Add($"script {called.Number}"), _ => { },
				error => Failures.Add(error.Message));
			link.Update(Values());
			model.Measured();
			model.Start();
			// The sign-in's document, its check valid, then the root.
			Load(PageSignIn.Address(Pi));
			navigation++;
			Load(Pi.ToString());
			Assert.AreEqual(new WindowState.Loading(Pi, true, false, null, new NavigationState.None()), model.State);
			started = true;
			link.Trust(trusted);
		}

		public WindowState State => model.State;

		/// <summary>Whether the window was last told to show the cover (every state but shown).</summary>
		public bool Covered { get; private set; } = true;

		/// <summary>Takes a trace's <paramref name="event"/> (what the app sends for it: <see cref="Sent"/>).</summary>
		public void Take(JsonElement @event)
		{
			sent.Clear();
			switch (@event.GetProperty("kind").GetString())
			{
				case "page":
					string message = @event.GetProperty("message").GetRawText();
					// The host's core takes `signedOut` and does nothing with it (`reference-host.ts`); the window's table
					// does (the window traces), as the macOS app's runner has it.
					if (PageReading.Parse(message) is PageReading.Take { Message: PageMessage.SignedOut }) break;
					model.Message(Pi.ToString(), message);
					break;
				case "commit":
					navigation++;
					Load(PiPage);
					break;
				case "values-changed":
					width++;
					link.Update(Values());
					break;
				case var kind:
					Assert.Fail($"an event the app does not know: {kind}");
					break;
			}
		}

		/// <summary>
		/// A navigation of the page's to <paramref name="address"/> that starts, commits and ends, as WebView2 tells it.
		/// </summary>
		void Load(string address)
		{
			model.NavigationStarting(navigation, address, new NavigationCause(false, false));
			model.ContentLoading(navigation, errorPage: false, address);
			model.NavigationCompleted(navigation, unreachable: false);
		}

		/// <summary>The values of a window as wide as <see cref="width"/>.</summary>
		SafeAreas Values() => SafeAreas.Measure(width, new CaptionBar(48, 0, 138));

		/// <summary>
		/// Runs a script the bridge sent: its hellos and values recorded, pointers left out. One it cannot read is a
		/// failure recorded here: a pointer's failure would go to the pointer, not to the link's sink (Astra, the fix
		/// review of round 10).
		/// </summary>
		Task Run(string script)
		{
			string message;
			try
			{
				message = Scripts.Sent(script);
			}
			catch (Exception error)
			{
				Failures.Add($"a script the trace cannot read: {error.Message}");
				return Task.CompletedTask;
			}
			if (!message.StartsWith("pointer ", StringComparison.Ordinal)) sent.Add(message);
			return Task.CompletedTask;
		}

		public bool BrowserGone => false;

		public string Key => "C:\\STAND-INS\\CONFORMANCE";

		public Task<Uri> ConnectAsync(CancellationToken cancellation) => Task.FromResult(Pi);

		/// <summary>Never asked: the sign-in kept is valid.</summary>
		public Task<Uri> OwnerLinkAsync(CancellationToken cancellation) =>
			Task.FromException<Uri>(new InvalidOperationException("no owner link here"));

		/// <summary>
		/// The sign-in's check as a page that keeps a valid sign-in answers it; any other script a failure the test reads
		/// (thrown here, the model would take it as a failed script and go on).
		/// </summary>
		public Task<string> EvaluateAsync(string script)
		{
			if (script != PageSignIn.Check(Pi)) Failures.Add("a script in the page other than the check");
			return Task.FromResult("valid");
		}

		public void Show(WindowState state)
		{
			Covered = state is not WindowState.Shown;
			link.Show(state);
		}

		public void Trust(Uri? origin)
		{
			trusted = origin;
			if (started) link.Trust(origin);
		}

		public long LatestNumber => link.LatestNumber;

		public long? SendHello() => link.SendHello();

		public void GiveAgain() => link.GiveAgain();

		public void Answered(PageMessage.Pointer answer) => link.Answered(answer);

		public void Follow(Appearance preference)
		{
		}

		public void Report(string why)
		{
		}

		public void Navigate(string address)
		{
		}

		public void Gone() => Assert.Fail("the browser never ends here");

		public void EndApp(Exception error) => Assert.Fail($"the app ended: {error}");
	}
}
