// The app under test, driven as a person would: launched from `PI_APP` (or, installed as a package, from its AUMID),
// read through UI Automation (FlaUI: the cover's `loading`, and the stand-in page's control, which WebView2 gives UI
// Automation; what the page shows: StandIn.cs), and moved with real input (SendInput through FlaUI) and Windows' own
// hit test (WM_NCHITTEST). Points are the client area's DIPs; the test process is per-monitor DPI aware, so what it
// gets from Windows is physical pixels. Each launch has a WebView2 user data folder of its own (WebView2's own
// variable, which overrides the app's folder), removed once the app ended: no two launches share a browser, and the
// developer's own stays as it is (Astra, review round 1); a package launched from its AUMID gets none of the test's
// environment and uses the app's own folder. A launch owns its process from the start: one whose window never comes is
// ended all the same.
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Management;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.Core.Exceptions;
using FlaUI.Core.Input;
using FlaUI.Core.WindowsAPI;
using FlaUI.UIA3;
using Pi.Core;

namespace Pi.UITests;

/// <summary>One launched app with its window.</summary>
sealed partial class PiApp : IDisposable
{
	/// <summary>How long the app may take to show its page: WebView2 renders on the CPU in a VM without a GPU.</summary>
	public static readonly TimeSpan Patience = TimeSpan.FromSeconds(60);

	readonly Application app;
	readonly UIA3Automation automation;
	/// <summary>
	/// The WebView2 user data folder of this launch's own, removed with it; none when the test owns it, or for a package
	/// launched from its AUMID (the app's own folder).
	/// </summary>
	readonly string? data;

	/// <summary>The port WebView2's DevTools listen on, for a launch with them.</summary>
	public int? DevToolsPort { get; }

	/// <summary>The app's window.</summary>
	public Window Window { get; }

	/// <summary>The window's handle.</summary>
	public nint Handle { get; }

	/// <summary>
	/// The app <paramref name="launch"/> starts or attaches, owned from before it starts: whatever fails on the way to
	/// its window, the app is ended and <paramref name="data"/> removed (Astra, review round 1 and the Polish review).
	/// </summary>
	PiApp(Func<Application> launch, string? data, int? devToolsPort)
	{
		this.data = data;
		DevToolsPort = devToolsPort;
		Application? launched = null;
		UIA3Automation? looking = null;
		try
		{
			looking = new UIA3Automation();
			launched = launch();
			(Window, Handle) = MainWindow(launched, looking);
		}
		catch
		{
			End(launched, looking, data);
			throw;
		}
		app = launched;
		automation = looking;
	}

	/// <summary>
	/// The main window of <paramref name="app"/> and its handle, asked again while UI Automation times out, all within
	/// one <see cref="Patience"/>: the first answer of a cold start can come later than UI Automation waits for it (an
	/// ARM64 runner), and a look it gave up on is no answer, not "no window".
	/// </summary>
	static (Window Window, nint Handle) MainWindow(Application app, UIA3Automation automation)
	{
		var clock = Stopwatch.StartNew();
		(Window, nint)? found = null;
		Until(() => "the app's window, answered by UI Automation", () =>
		{
			try
			{
				// What is left of the patience, never below zero: FlaUI waits forever on a negative timeout.
				var left = Patience - clock.Elapsed;
				var window = app.GetMainWindow(automation, left > TimeSpan.Zero ? left : TimeSpan.Zero)
					?? throw new InvalidOperationException("the app showed no window");
				found = (window, window.Properties.NativeWindowHandle.Value);
				return true;
			}
			catch (Exception error) when (error is COMException or TimeoutException)
			{
				return false;
			}
		});
		return found!.Value;
	}

	/// <summary>
	/// The app at <c>PI_APP</c>, launched with a WebView2 user data folder of its own; its window found.
	/// </summary>
	public static PiApp Launch() => LaunchFresh(null);

	/// <summary>
	/// The app at <c>PI_APP</c>, launched as <see cref="Launch"/> with WebView2's DevTools on a free port
	/// (<see cref="DevTools"/>).
	/// </summary>
	public static PiApp LaunchWithDevTools() => LaunchFresh(FreePort());

	/// <summary>
	/// The app at <c>PI_APP</c>, launched with a WebView2 user data folder of its own, owned from its creation (Astra,
	/// the Polish re-review), and with DevTools on <paramref name="devToolsPort"/> if given.
	/// </summary>
	static PiApp LaunchFresh(int? devToolsPort)
	{
		var folder = NewDataFolder();
		ProcessStartInfo start;
		try
		{
			start = StartInfo(folder);
			if (devToolsPort is { } port)
				start.Environment["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = $"--remote-debugging-port={port}";
		}
		catch
		{
			RemoveFolder(folder);
			throw;
		}
		return new(() => Application.Launch(start), folder, devToolsPort);
	}

	/// <summary>
	/// The app at <c>PI_APP</c>, launched with WebView2's user data in <paramref name="folder"/>, which the test owns;
	/// its window found.
	/// </summary>
	public static PiApp LaunchWithWebViewData(string folder) =>
		new(() => Application.Launch(StartInfo(folder)), null, null);

	/// <summary>
	/// The app running as <paramref name="process"/>, once it has a window; <paramref name="folder"/>, its WebView2 user
	/// data folder, removed with it.
	/// </summary>
	public static PiApp Attach(Process process, string folder) => new(() => Application.Attach(process), folder, null);

	/// <summary>
	/// The installed package's app running as <paramref name="process"/> (started by Windows), once it has a window.
	/// </summary>
	public static PiApp AttachPackaged(Process process) => new(() => Application.Attach(process), null, null);

	/// <summary>
	/// The installed package's app <paramref name="aumid"/>, launched as Start launches it (in its own environment, not
	/// the test's: its WebView2 data is the app's own); its window found.
	/// </summary>
	public static PiApp LaunchPackaged(string aumid) => new(() => Application.LaunchStoreApp(aumid), null, null);

	/// <summary>How the app at <c>PI_APP</c> starts with WebView2's user data in <paramref name="folder"/>.</summary>
	public static ProcessStartInfo StartInfo(string folder)
	{
		var start = new ProcessStartInfo(Executable) { UseShellExecute = false };
		start.Environment["WEBVIEW2_USER_DATA_FOLDER"] = folder;
		return start;
	}

	/// <summary>A new WebView2 user data folder for one launch.</summary>
	public static string NewDataFolder() => Directory.CreateTempSubdirectory("pi-roam-windows-webview-").FullName;

	/// <summary>A TCP port free on the loopback now.</summary>
	static int FreePort()
	{
		var listener = new TcpListener(IPAddress.Loopback, 0);
		listener.Start();
		int port = ((IPEndPoint)listener.LocalEndpoint).Port;
		listener.Stop();
		return port;
	}

	/// <summary>A DevTools session with the page (a launch with DevTools only).</summary>
	public DevTools DevTools() =>
		UITests.DevTools.Connect(DevToolsPort ?? throw new InvalidOperationException("launched without DevTools"));

	/// <summary>
	/// The app's executable: <c>PI_APP</c> (a trust boundary: the environment `tools/vm ui-test` sets).
	/// </summary>
	public static string Executable =>
		Environment.GetEnvironmentVariable("PI_APP")
			?? throw new InvalidOperationException("PI_APP names no app: run tools/vm ui-test");

	/// <summary>Waits until the cover went and the page's control is there, both in one look.</summary>
	public void WaitForPage() => Until(() => $"the page shown (the cover says {CoverSays})", () => Shown);

	/// <summary>Waits until the cover is up.</summary>
	public void WaitForCover() => Until(() => "the cover up", () => CoverUp == true);

	/// <summary>
	/// Asserts that the cover stays up for <paramref name="seconds"/>, looked at again and again: no moment shown, and
	/// at least ten looks that UI Automation answered (a look it gave up on proves nothing; Astra, the Polish review).
	/// </summary>
	public void AssertCoveredFor(double seconds, string why) => AssertCoverStays(true, seconds, why);

	/// <summary>
	/// Asserts that the cover stays down for <paramref name="seconds"/>, as <see cref="AssertCoveredFor"/>.
	/// </summary>
	public void AssertUncoveredFor(double seconds, string why) => AssertCoverStays(false, seconds, why);

	void AssertCoverStays(bool up, double seconds, string why)
	{
		var clock = Stopwatch.StartNew();
		int seen = 0;
		while (clock.Elapsed < TimeSpan.FromSeconds(seconds) || seen < 10)
		{
			if (clock.Elapsed > Patience) throw new AssertFailedException($"only {seen} looks answered: {why}");
			var now = CoverUp;
			Assert.AreNotEqual(!up, now, $"the cover {(up ? "went" : "came")}: {why}");
			if (now == up) seen++;
			Thread.Sleep(50);
		}
	}

	/// <summary>The colour on the screen at the client point (<paramref name="x"/>, <paramref name="y"/>).</summary>
	public Rgb ColorAt(double x, double y)
	{
		var point = ToScreen(x, y);
		var screen = GetDC(0);
		try
		{
			uint pixel = GetPixel(screen, point.X, point.Y);
			return new Rgb((byte)(pixel & 0xFF), (byte)((pixel >> 8) & 0xFF), (byte)((pixel >> 16) & 0xFF));
		}
		finally
		{
			ReleaseDC(0, screen);
		}
	}

	/// <summary>Whether the cover is up; none when UI Automation gave up on the look (a busy app).</summary>
	public bool? CoverUp
	{
		get
		{
			try
			{
				return Window.FindFirstDescendant(cf => cf.ByAutomationId("loading")) is not null;
			}
			catch (Exception error) when (error is COMException or TimeoutException)
			{
				return null;
			}
		}
	}

	/// <summary>
	/// What the cover says (the window's state's debug string); none while it is down or UI Automation gave up on the
	/// look.
	/// </summary>
	public string? CoverSays => Look("window-state", element => element.Name);

	/// <summary>What the cover says to a person signed out (naming Pi); none in any other state.</summary>
	public string? SignedOutSays => Look("signed-out", element => element.Name);

	/// <summary>Presses Sign in on the cover (the window signed out), as <see cref="PressOnCover"/>.</summary>
	public void SignIn() => PressOnCover("sign-in");

	/// <summary>
	/// Presses Reload on the cover (the fallback, or a page slow to say ready), as <see cref="PressOnCover"/>.
	/// </summary>
	public void Reload() => PressOnCover("reload");

	/// <summary>
	/// Whether Restart to Update shows (ERNDL-1388), asked again while UI Automation times out: a look it gave up on is
	/// no answer.
	/// </summary>
	public bool OffersRestartToUpdate =>
		Finds(() => Window.FindFirstDescendant(cf => cf.ByAutomationId("restart-to-update")));

	/// <summary>
	/// Whether the app says that Restart to Update failed (its dialog), as <see cref="OffersRestartToUpdate"/>.
	/// </summary>
	public bool SaysUpdateFailed => Finds(() => Window.FindFirstDescendant(cf => cf.ByAutomationId("update-failed")));

	/// <summary>
	/// Clicks Restart to Update with real input, at the middle of the button: it lies over the page's top bar, so the
	/// click shows that Windows and WinUI give it to the button, not to the caption or the page.
	/// </summary>
	public void RestartToUpdate()
	{
		AutomationElement? button = null;
		Until(() => "Restart to Update", () => (button = Look("restart-to-update", element => element)) is not null);
		var bounds = button!.BoundingRectangle;
		Mouse.Click(new Point(bounds.X + bounds.Width / 2, bounds.Y + bounds.Height / 2));
	}

	/// <summary>
	/// Presses the cover's button with the automation id <paramref name="id"/>, once it is there, through UI
	/// Automation: once, never again (a press that timed out may have taken effect all the same; the caller waits for
	/// what it brings).
	/// </summary>
	void PressOnCover(string id)
	{
		AutomationElement? button = null;
		Until(() => $"{id} on the cover", () => (button = Look(id, element => element)) is not null);
		try
		{
			button!.AsButton().Invoke();
		}
		catch (Exception error) when (error is COMException or TimeoutException or ElementNotAvailableException)
		{
			// Pressed or not, it is not pressed again: the caller's wait tells.
		}
	}

	/// <summary>What the cover says happened (the fallback, a page slow to say ready); none otherwise.</summary>
	public string? TroubleSays => Look("trouble", element => element.Name);

	/// <summary>Whether the cover offers Reload, enabled (false also when UI Automation gave up on the look).</summary>
	public bool OffersReload => Look("reload", element => element.IsEnabled);

	/// <summary>Whether the cover offers Show anyway; none when UI Automation gave up on the look.</summary>
	public bool? OffersShowAnyway
	{
		get
		{
			try
			{
				return Window.FindFirstDescendant(cf => cf.ByAutomationId("show-anyway")) is not null;
			}
			catch (Exception error) when (error is COMException or TimeoutException)
			{
				return null;
			}
		}
	}

	/// <summary>Whether Sign in on the cover has the keyboard.</summary>
	public bool SignInHasKeyboard => HasKeyboard("sign-in");

	/// <summary>Whether the cover's element with the automation id <paramref name="id"/> has the keyboard.</summary>
	public bool HasKeyboard(string id) => Look(id, element => element.Properties.HasKeyboardFocus.ValueOrDefault);

	/// <summary>
	/// What <paramref name="read"/> reads of the window's element with the automation id <paramref name="id"/>, in one
	/// look; the default when it is not there or UI Automation gave up on the look (the cover changed, a busy app).
	/// </summary>
	T? Look<T>(string id, Func<AutomationElement, T> read)
	{
		try
		{
			return Window.FindFirstDescendant(cf => cf.ByAutomationId(id)) is { } element ? read(element) : default;
		}
		catch (Exception error) when (error is COMException or TimeoutException or ElementNotAvailableException)
		{
			return default;
		}
	}

	/// <summary>
	/// Whether the cover is down and the page's control is there (not yet, while UI Automation times out).
	/// </summary>
	public bool Shown
	{
		get
		{
			try
			{
				return Window.FindFirstDescendant(cf => cf.ByAutomationId("loading")) is null && FindControl() is not null;
			}
			catch (Exception error) when (error is COMException or TimeoutException)
			{
				// UI Automation gives up on a busy app (a cold start in a VM without a GPU): ask again later.
				return false;
			}
		}
	}

	/// <summary>
	/// The stand-in page's control (`[data-stand-in-control]`, a button named <c>Control</c>), if UI Automation finds
	/// it.
	/// </summary>
	AutomationElement? FindControl() =>
		Window.FindFirstDescendant(cf => cf.ByControlType(ControlType.Button).And(cf.ByName("Control")));

	/// <summary>
	/// Whether UI Automation finds the stand-in page's control, asked again while it times out (a look it gave up on
	/// answers nothing).
	/// </summary>
	public bool FindsControl() => Finds(FindControl);

	/// <summary>
	/// Whether UI Automation finds a button named <paramref name="name"/>, as <see cref="FindsControl"/>.
	/// </summary>
	public bool FindsButton(string name) =>
		Finds(() => Window.FindFirstDescendant(cf => cf.ByControlType(ControlType.Button).And(cf.ByName(name))));

	/// <summary>Whether <paramref name="find"/> finds an element, asked again while UI Automation times out.</summary>
	static bool Finds(Func<AutomationElement?> find)
	{
		bool found = false;
		Until(() => "an answer of UI Automation", () =>
		{
			try
			{
				found = find() is not null;
				return true;
			}
			catch (Exception error) when (error is COMException or TimeoutException)
			{
				return false;
			}
		});
		return found;
	}

	/// <summary>The stand-in page's control in its top bar, in client DIPs.</summary>
	public CssRect Control()
	{
		AutomationElement? element = null;
		Until(() => "the page's control", () => (element = FindControl()) is not null);
		var box = element!.BoundingRectangle;
		var origin = ToScreen(0, 0);
		return new CssRect((box.X - origin.X) / Scale, (box.Y - origin.Y) / Scale, box.Width / Scale, box.Height / Scale);
	}

	/// <summary>The middle of <paramref name="rect"/>.</summary>
	public static (double X, double Y) Center(CssRect rect) => (rect.X + rect.Width / 2, rect.Y + rect.Height / 2);

	/// <summary>The window's scale: its monitor's DPI over 96.</summary>
	public double Scale => GetDpiForWindow(Handle) / 96.0;

	/// <summary>
	/// The client point (<paramref name="x"/>, <paramref name="y"/>) in DIPs, on the screen in physical pixels.
	/// </summary>
	public Point ToScreen(double x, double y)
	{
		var point = new Win32Point { X = (int)Math.Round(x * Scale), Y = (int)Math.Round(y * Scale) };
		ClientToScreen(Handle, ref point);
		return new Point(point.X, point.Y);
	}

	/// <summary>The client area's width in DIPs.</summary>
	public double ClientWidth
	{
		get
		{
			GetClientRect(Handle, out var rect);
			return (rect.Right - rect.Left) / Scale;
		}
	}

	/// <summary>The window's rectangle on the screen, in physical pixels.</summary>
	public Rectangle Bounds
	{
		get
		{
			GetWindowRect(Handle, out var rect);
			return Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
		}
	}

	/// <summary>
	/// What Windows' hit test answers at the client point (the name of its HT code: caption, client, maximize...).
	/// </summary>
	public string HitTest(double x, double y)
	{
		var point = ToScreen(x, y);
		int code = (int)SendMessage(Handle, WM_NCHITTEST, 0, (point.Y << 16) | (point.X & 0xFFFF));
		return code switch
		{
			1 => "client",
			2 => "caption",
			8 => "minimize",
			9 => "maximize",
			12 => "top",
			20 => "close",
			_ => code.ToString(CultureInfo.InvariantCulture),
		};
	}

	/// <summary>What Windows' hit test answers at the middle of <paramref name="rect"/>.</summary>
	public string HitTest(CssRect rect)
	{
		var (x, y) = Center(rect);
		return HitTest(x, y);
	}

	/// <summary>
	/// The caption buttons' left edge in client DIPs: scanning the bar's row from the trailing edge (where the window's
	/// resize border answers first), the last point where Windows answers one of them.
	/// </summary>
	public double CaptionButtonsLeft(double y = 24)
	{
		bool inside = false;
		for (double x = ClientWidth - 1; x > 0; x -= 1)
		{
			bool button = HitTest(x, y) is "minimize" or "maximize" or "close";
			if (inside && !button) return x + 1;
			inside |= button;
		}
		throw new AssertFailedException("no caption buttons in the bar's row");
	}

	/// <summary>A left click in the middle of <paramref name="rect"/>, the window in front.</summary>
	public void Click(CssRect rect)
	{
		var (x, y) = Center(rect);
		Window.SetForeground();
		Mouse.Click(ToScreen(x, y));
	}

	/// <summary>
	/// Moves the pointer to the client point (<paramref name="x"/>, <paramref name="y"/>), the window in front.
	/// </summary>
	public void Hover(double x, double y)
	{
		Window.SetForeground();
		Mouse.MoveTo(ToScreen(x, y));
	}

	/// <summary>
	/// Presses at the client point, moves by (<paramref name="dx"/>, <paramref name="dy"/>) DIPs, releases.
	/// </summary>
	public void Drag(double x, double y, double dx, double dy)
	{
		Hover(x, y);
		var from = ToScreen(x, y);
		Mouse.Down(MouseButton.Left);
		try
		{
			for (int step = 1; step <= 10; step++)
			{
				Thread.Sleep(20);
				Mouse.MoveTo(new Point(from.X + (int)(dx * Scale * step / 10), from.Y + (int)(dy * Scale * step / 10)));
			}
		}
		finally
		{
			Mouse.Up(MouseButton.Left);
		}
	}

	/// <summary>Presses <paramref name="key"/> with the window in front.</summary>
	public void Press(VirtualKeyShort key)
	{
		Window.SetForeground();
		Keyboard.Press(key);
		Keyboard.Release(key);
	}

	/// <summary>Resizes the window to <paramref name="width"/> x <paramref name="height"/> physical pixels.</summary>
	public void Resize(int width, int height)
	{
		var bounds = Bounds;
		SetWindowPos(Handle, 0, bounds.X, bounds.Y, width, height, SWP_NOZORDER | SWP_NOACTIVATE);
	}

	/// <summary>Maximizes the window.</summary>
	public void Maximize() => ShowWindow(Handle, SW_MAXIMIZE);

	/// <summary>Minimizes the window.</summary>
	public void Minimize() => ShowWindow(Handle, SW_MINIMIZE);

	/// <summary>Restores the window from maximized or minimized.</summary>
	public void Restore() => ShowWindow(Handle, SW_RESTORE);

	/// <summary>Whether the window is maximized.</summary>
	public bool Maximized => IsZoomed(Handle);

	/// <summary>Whether the window is minimized.</summary>
	public bool Minimized => IsIconic(Handle);

	/// <summary>
	/// The app's WebView2 processes: its browser (a child of the app) and the browser's children, each with its kind
	/// (<c>browser</c>, or its <c>--type</c>: renderer, gpu-process, utility...).
	/// </summary>
	public List<(int Id, string Kind)> WebViewProcesses()
	{
		using var query = new ManagementObjectSearcher(
			"SELECT ProcessId, ParentProcessId, CommandLine FROM Win32_Process WHERE Name = 'msedgewebview2.exe'");
		var all = query.Get().Cast<ManagementObject>()
			.Select(process => (
				Id: Convert.ToInt32(process["ProcessId"], CultureInfo.InvariantCulture),
				Parent: Convert.ToInt32(process["ParentProcessId"], CultureInfo.InvariantCulture),
				Line: process["CommandLine"] as string ?? ""))
			.ToList();
		var browsers = all.Where(process => process.Parent == app.ProcessId).Select(process => process.Id).ToHashSet();
		return [.. all
			.Where(process => browsers.Contains(process.Id) || browsers.Contains(process.Parent))
			.Select(process =>
			{
				var type = process.Line.Split(' ')
					.FirstOrDefault(part => part.StartsWith("--type=", StringComparison.Ordinal));
				return (process.Id, type?["--type=".Length..] ?? "browser");
			})];
	}

	/// <summary>Closes the app (killed if it does not close) and removes its own WebView2 user data folder.</summary>
	public void Dispose() => End(app, automation, data);

	/// <summary>
	/// Ends <paramref name="app"/> (closed, else killed), lets go of <paramref name="automation"/> and removes
	/// <paramref name="data"/>, as far as each is there.
	/// </summary>
	static void End(Application? app, UIA3Automation? automation, string? data)
	{
		try
		{
			if (app is not null && !app.HasExited)
			{
				app.Close();
				if (!app.HasExited) app.Kill();
			}
		}
		finally
		{
			app?.Dispose();
			automation?.Dispose();
			if (data is not null) RemoveFolder(data);
		}
	}

	/// <summary>
	/// Removes <paramref name="folder"/> once WebView2's processes let go of it (a moment after they ended); one still
	/// held after <see cref="Patience"/> is left in the temporary folder rather than hiding the test's own result.
	/// </summary>
	public static void RemoveFolder(string folder)
	{
		var clock = Stopwatch.StartNew();
		while (Directory.Exists(folder))
		{
			try
			{
				Directory.Delete(folder, true);
			}
			catch (Exception error) when (error is IOException or UnauthorizedAccessException)
			{
				if (clock.Elapsed > Patience) return;
				Thread.Sleep(200);
			}
		}
	}

	/// <summary>
	/// Polls <paramref name="done"/> until it holds, failing after <see cref="Patience"/> with <paramref name="what"/>.
	/// </summary>
	public static void Until(Func<string> what, Func<bool> done) => Until(what, done, Patience);

	/// <summary>
	/// Polls <paramref name="done"/> until it holds, failing after <paramref name="patience"/> with
	/// <paramref name="what"/>.
	/// </summary>
	public static void Until(Func<string> what, Func<bool> done, TimeSpan patience)
	{
		var clock = Stopwatch.StartNew();
		while (!done())
		{
			if (clock.Elapsed > patience)
				throw new AssertFailedException($"not within {patience.TotalSeconds} s: {what()}");
			Thread.Sleep(50);
		}
	}

	const uint WM_NCHITTEST = 0x84, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10;
	const int SW_MAXIMIZE = 3, SW_MINIMIZE = 6, SW_RESTORE = 9;

	/// <summary>A point as Windows has it.</summary>
	[StructLayout(LayoutKind.Sequential)]
	internal struct Win32Point
	{
		public int X, Y;
	}

	/// <summary>A rectangle as Windows has it.</summary>
	[StructLayout(LayoutKind.Sequential)]
	internal struct Win32Rect
	{
		public int Left, Top, Right, Bottom;
	}

	[LibraryImport("user32.dll")]
	private static partial uint GetDpiForWindow(nint hwnd);

	[LibraryImport("user32.dll")]
	private static partial nint GetDC(nint hwnd);

	[LibraryImport("user32.dll")]
	private static partial int ReleaseDC(nint hwnd, nint dc);

	[LibraryImport("gdi32.dll")]
	private static partial uint GetPixel(nint dc, int x, int y);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	internal static partial bool ClientToScreen(nint hwnd, ref Win32Point point);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	internal static partial bool GetClientRect(nint hwnd, out Win32Rect rect);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool GetWindowRect(nint hwnd, out Win32Rect rect);

	[LibraryImport("user32.dll", EntryPoint = "SendMessageW")]
	private static partial nint SendMessage(nint hwnd, uint message, nint wParam, nint lParam);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool SetWindowPos(nint hwnd, nint after, int x, int y, int width, int height, uint flags);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool ShowWindow(nint hwnd, int command);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool IsZoomed(nint hwnd);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool IsIconic(nint hwnd);
}
