// The bridge's shared conformance cases (`conformance.json`, ERNDL-1474, section 8; the page side's fixture in
// `apps/p4/plugins/host-bridge/test/fixture/`, which the project copies beside the tests) against the app: the app
// reads each of the page's messages as the case expects (taken, ignored quietly, reported, or a `hello` in another
// version), and the window's model with its state machine and the bridge's numbering and sends (WebViewBridge, its
// scripts run by the test and read back) follows every trace for any host and for the apps: whether the page is covered
// after each event, and which `hello` and `values` the app sends, by number (the pointer wired as PageHost wires it,
// given again at each hello, its scripts in the same chain; the traces read none of them). The cases' host messages are
// the page's to read (the app reads none), and its route keys the host's that speaks `route` (the app drops a route
// once it fits).
//
// The traces start as a host does: the page covered with nothing asked, the values measured, the numbers at 0. The
// model gets there as the app does: it signs in, is measured and loads the owner link, whose document commits; the
// bridge trusts the Pi only from the trace's start, so that commit asks nothing yet. A trace's commit is a navigation
// of the page's that starts, commits and ends, as WebView2 tells it; a change of the values is the bridge's `Update`.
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
	public void TheWindowFollowsEveryTraceForAnyHostAndForTheApps()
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
				var sent = host.Take(expected.GetProperty("event"));
				var sends = expected.GetProperty("sends").EnumerateArray()
					.Select(send => $"{send.GetProperty("kind").GetString()} {send.GetProperty("sequence").GetInt64()}")
					.ToArray();
				CollectionAssert.AreEqual(sends, sent.ToArray(), $"{name}, step {step}: sent");
				Assert.AreEqual(
					expected.GetProperty("covered").GetBoolean(), host.Covered, $"{name}, step {step}: {host.State}");
			}
		}
	}

	/// <summary>
	/// A host as the app runs one, without WebView2: the window's model, its state machine and the bridge, at a trace's
	/// start.
	/// </summary>
	sealed class Host : IPageView, IPiChannel
	{
		readonly PageModel model;
		readonly WebViewBridge bridge;
		/// <summary>
		/// The pointer as PageHost wires it: given again at each hello, its scripts in the bridge's chain.
		/// </summary>
		readonly PagePointer pointer;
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
		/// Every script the bridge sent: each ran (a failed one would be a script the trace does not read).
		/// </summary>
		readonly List<Task> scripts = [];

		/// <summary>The host at a trace's start: covered, nothing asked, the values measured.</summary>
		public Host()
		{
			model = new PageModel(this, this, new RecoveryBudget(), TimeSpan.FromSeconds(1));
			bridge = new WebViewBridge(Run, model.Sending, (sent, _) => scripts.Add(sent), (sent, _) => scripts.Add(sent));
			pointer = new PagePointer(bridge.Pointer, _ => { });
			bridge.Update(Values());
			model.Measured();
			model.Start();
			model.NavigationStarting(navigation, Pi + "stand-in.html", new NavigationCause(false, false));
			model.ContentLoading(navigation, errorPage: false, PiPage);
			model.NavigationCompleted(navigation, unreachable: false);
			Assert.AreEqual(new WindowState.Loading(Pi, true, null, new NavigationState.None()), model.State);
			started = true;
			bridge.Trust(trusted);
		}

		public WindowState State => model.State;

		/// <summary>Whether the window was last told to show the cover (every state but shown).</summary>
		public bool Covered { get; private set; } = true;

		/// <summary>Takes a trace's <paramref name="event"/>; what the app sent for it, as the trace writes it.</summary>
		public List<string> Take(JsonElement @event)
		{
			sent.Clear();
			switch (@event.GetProperty("kind").GetString())
			{
				case "page":
					model.Message(Pi.ToString(), @event.GetProperty("message").GetRawText());
					break;
				case "commit":
					navigation++;
					model.NavigationStarting(navigation, Pi + "stand-in.html", new NavigationCause(false, false));
					model.ContentLoading(navigation, errorPage: false, PiPage);
					model.NavigationCompleted(navigation, unreachable: false);
					break;
				case "values-changed":
					width++;
					bridge.Update(Values());
					break;
				case var kind:
					Assert.Fail($"an event the app does not know: {kind}");
					break;
			}
			Assert.IsTrue(scripts.All(script => script.IsCompletedSuccessfully), "every script the bridge sent ran");
			return [.. sent];
		}

		/// <summary>The values of a window as wide as <see cref="width"/>.</summary>
		SafeAreas Values() => SafeAreas.Measure(width, new CaptionBar(48, 0, 138));

		/// <summary>Runs a script the bridge sent: its hellos and values recorded, pointers left out.</summary>
		Task Run(string script)
		{
			string message = Scripts.Sent(script);
			if (!message.StartsWith("pointer ", StringComparison.Ordinal)) sent.Add(message);
			return Task.CompletedTask;
		}

		public bool BrowserGone => false;

		public string Key => "C:\\STAND-INS\\CONFORMANCE";

		public Task<PiConnection> ConnectAsync(CancellationToken cancellation) =>
			Task.FromResult(new PiConnection(Pi, new Uri(Pi, "stand-in.html")));

		public void Show(WindowState state)
		{
			Covered = state is not WindowState.Shown;
			pointer.Cover(Covered);
		}

		public void Trust(Uri? origin)
		{
			trusted = origin;
			if (started) bridge.Trust(origin);
		}

		public long? TakeNumber() => bridge.TakeNumber();

		public long LatestNumber => bridge.LatestNumber;

		public void SendHello(long number)
		{
			bridge.Hello(number);
			pointer.Hello(number);
		}

		public void GiveAgain() => pointer.GiveAgain();

		public void Answered(PageMessage.Pointer answer) => pointer.Take(answer);

		public void Follow(Appearance preference)
		{
		}

		public void Report(string why)
		{
		}

		public void Navigate(string link)
		{
		}

		public void Gone() => Assert.Fail("the browser never ends here");

		public void EndApp(Exception error) => Assert.Fail($"the app ended: {error}");
	}
}
