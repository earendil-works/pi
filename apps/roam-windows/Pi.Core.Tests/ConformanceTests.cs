// The bridge's shared conformance cases (`conformance.json`, ERNDL-1474, section 8; the page side's fixture in
// `apps/roam/plugins/host-bridge/spec/fixture/`, which the project copies beside the tests) against the app: the app
// reads each of the page's messages as the case expects (taken, ignored quietly, reported, or a `hello` in another
// version), and the window's model with its state machine and the bridge's numbering and sends (WebViewBridge, its
// scripts run by the test and read back) follows every trace for any host and for the apps: whether the page is covered
// and taken as signed out (the window in `SignedOut`) after each event, and which `hello` and `values` the app sends,
// by number (the pointer wired through PageLink, as in PageHost, given again at each hello, its scripts in the same
// chain; the traces read none of them). The cases' host messages are the page's to read (the app reads none), and its
// route keys the host's that speaks `route` (the app drops a route once it fits).
//
// The traces start as a host does: the page covered with nothing asked, the values measured, the numbers at 0. The
// model gets there as the app does: measured, it opens the sign-in's document, finds a valid sign-in kept there and
// loads the Pi's root, whose document commits; the bridge trusts the Pi only from the trace's start, so that commit
// asks nothing yet. A trace's commit is a navigation of the page's that starts, commits and ends, as WebView2 tells it;
// a change of the values is the bridge's `Update`.
//
// And the window's table follows every window trace of both apps and the Windows app's own (`windowTraces`, the table
// of `reference-window.ts`: ERNDL-1474's window states with ERNDL-1185's recovery): its state, `recovered`, the
// fallback's reason and `slow` after each event, and the effects it asks for, in order; the macOS app's own traces
// (SwiftUI's task started again) are not the Windows app's. The traces leave the bridge's numbers out: each `hello` the
// table asks for is said at once with the next number, as the reference says it, none while the bridge is silent (shown
// anyway; the app's model then takes `Delivered`, which no trace's view shows), and a trace's `ready` and `signedOut`
// answer the latest.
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
				Assert.AreEqual(
					expected.GetProperty("signedOut").GetBoolean(), host.State is WindowState.SignedOut,
					$"{name}, step {step}: signed out ({host.State})");
			}
		}
	});

	[TestMethod]
	public void TheWindowFollowsEveryWindowTraceOfBothAppsAndOfWindows()
	{
		var traces = Cases().GetProperty("windowTraces").EnumerateArray().ToList();
		Assert.IsTrue(traces.Count > 0);
		Assert.IsTrue(traces.Any(trace => trace.GetProperty("apps").GetString() == "windows"));
		int run = 0;
		foreach (var trace in traces)
		{
			string name = trace.GetProperty("name").GetString()!;
			string apps = trace.GetProperty("apps").GetString()!;
			Assert.IsTrue(apps is "both" or "windows" or "mac", name);
			if (apps == "mac") continue;
			var machine = WindowMachine.Opened(
				trace.TryGetProperty("route", out var route) ? route.GetString() : null);
			long hellos = 0;
			int step = 0;
			foreach (var expected in trace.GetProperty("steps").EnumerateArray())
			{
				step++;
				(machine, var effects) = machine.Take(WindowEvent(expected.GetProperty("event"), hellos));
				foreach (var effect in effects)
				{
					if (effect is not WindowEffect.Hello || !machine.State.SpeaksBridge) continue;
					(machine, _) = machine.Take(new WindowEvent.Said(++hellos));
				}
				CollectionAssert.AreEqual(
					expected.GetProperty("effects").EnumerateArray().Select(Effect).ToArray(),
					effects.Select(Effect).ToArray(), $"{name}, step {step}: effects");
				Assert.AreEqual(View(expected.GetProperty("view")), View(machine), $"{name}, step {step}: {machine}");
			}
			run++;
		}
		// Every trace of both apps and of Windows ran to its end; only the macOS app's own were left out.
		Assert.AreEqual(
			traces.Count(trace => trace.GetProperty("apps").GetString() is "both" or "windows"), run, "traces run");
		Assert.IsTrue(traces.Any(trace => trace.GetProperty("apps").GetString() == "both"));
	}

	/// <summary>
	/// A trace's window event as the model tells it; a <c>ready</c> and a <c>signedOut</c> answer the latest hello.
	/// </summary>
	static WindowEvent WindowEvent(JsonElement @event, long latest)
	{
		string? route = @event.TryGetProperty("route", out var given) ? given.GetString() : null;
		bool Flag(string name) => @event.GetProperty(name).GetBoolean();
		string Result() => @event.GetProperty("result").GetString()!;
		return @event.GetProperty("kind").GetString() switch
		{
			"connected" => new WindowEvent.Connected(Pi),
			"noPi" => new WindowEvent.NoPi(),
			"waited" => new WindowEvent.Waited(),
			"navigationStarted" => new WindowEvent.NavigationStarted(),
			"committed" => new WindowEvent.Committed(Flag("document"), Flag("settled")),
			"navigationEnded" => new WindowEvent.NavigationEnded(Flag("settled")),
			"checked" => new WindowEvent.Checked(
				Result() switch
				{
					"valid" => SignInCheck.Valid,
					"none" => SignInCheck.None,
					"refused" => SignInCheck.Refused,
					_ => SignInCheck.Failed,
				},
				Flag("measured")),
			"redeemed" => new WindowEvent.Redeemed(
				Result() switch
				{
					"kept" => Redemption.Kept,
					"refused" => Redemption.Refused,
					_ => Redemption.Failed,
				},
				Flag("measured")),
			"measured" => new WindowEvent.Measured(),
			"ready" => new WindowEvent.Ready(latest),
			"delivered" => new WindowEvent.Delivered(),
			"signedOut" => new WindowEvent.SignedOut(latest),
			"signInStarted" => new WindowEvent.SignInStarted(route),
			"crashed" => new WindowEvent.Crashed(),
			"browserGone" => new WindowEvent.BrowserGone(route),
			"lost" => new WindowEvent.Lost(route),
			"scriptFailed" => new WindowEvent.ScriptFailed(),
			"slow" => new WindowEvent.Slow(),
			"showAnyway" => new WindowEvent.ShowAnyway(),
			var kind => throw new AssertFailedException($"a window event the app does not know: {kind}"),
		};
	}

	/// <summary>An effect as a trace writes it: its kind, and a load's route.</summary>
	static string Effect(JsonElement effect) => effect.GetProperty("kind").GetString() +
		(effect.TryGetProperty("route", out var route) ? " " + route.GetString() : "");

	static string Effect(WindowEffect effect) => effect switch
	{
		WindowEffect.Ask => "ask",
		WindowEffect.Wait => "wait",
		WindowEffect.Open => "open",
		WindowEffect.Check => "check",
		WindowEffect.Redeem => "redeem",
		WindowEffect.Load load => "load " + load.Route,
		WindowEffect.Reload => "reload",
		WindowEffect.Recreate => "recreate",
		WindowEffect.Hello => "hello",
		WindowEffect.GiveAgain => "giveAgain",
		_ => effect.ToString(),
	};

	/// <summary>
	/// The window as a trace checks it: the state's name, <c>recovered</c>, the fallback's reason, and slow.
	/// </summary>
	static string View(JsonElement view) => string.Join(" ",
		view.GetProperty("state").GetString(), view.GetProperty("recovered").GetBoolean(),
		view.TryGetProperty("reason", out var reason) ? reason.GetString() : "-",
		view.TryGetProperty("slow", out var slow) && slow.GetBoolean());

	static string View(WindowMachine machine) => string.Join(" ",
		machine.State switch
		{
			WindowState.Connecting => "connecting",
			WindowState.WaitingForPi => "waitingForPi",
			WindowState.Opening => "opening",
			WindowState.Checking => "checking",
			WindowState.Redeeming => "redeeming",
			WindowState.SignedOut => "signedOut",
			WindowState.Measuring => "measuring",
			WindowState.Loading => "loading",
			WindowState.Shown => "shown",
			WindowState.Fallback => "fallback",
			_ => machine.State.ToString(),
		},
		machine.Recovered,
		machine.State is WindowState.Fallback fallback
			? fallback.Reason switch
			{
				FallbackReason.Crashed => "crashed",
				FallbackReason.Unreachable => "unreachable",
				FallbackReason.SignInRefused => "signInRefused",
				FallbackReason.NotReady => "notReady",
				_ => fallback.Reason.ToString(),
			}
			: "-",
		machine.State is WindowState.Loading { Slow: true });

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
			// No trace waits: the app's times, on a clock that never goes off.
			model = new PageModel(this, this, WindowStart.Opened(), PageTimes.App with { Clock = new TestClock() });
			link = new PageLink(
				Run, number => Failures.Add($"script {number}"), model.Delivered, _ => { },
				error => Failures.Add(error.Message));
			link.Update(Values());
			model.Measured();
			model.Start();
			// The sign-in's document, its check valid, then the root.
			Load(PageSignIn.Address(Pi));
			navigation++;
			Load(Pi.ToString());
			Assert.AreEqual(new WindowState.Loading(Pi, true, new NavigationState.None()), model.State);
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
					model.Message(Pi.ToString(), @event.GetProperty("message").GetRawText());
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
		/// failure recorded here, where the test sees it, not one the link would report to the model as the page's.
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

		public string? Address => null;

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

		public void Speak(bool speaks) => link.Speak(speaks);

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

		public void Reload() => Assert.Fail("the page never crashes here");

		public void Stop() => Assert.Fail("the sign-in's document never takes 5 s here");

		public void Gone(WindowStart next) => Assert.Fail("the browser never ends here");

		public void EndApp(Exception error) => Assert.Fail($"the app ended: {error}");
	}
}
