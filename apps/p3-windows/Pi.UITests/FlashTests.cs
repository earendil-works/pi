// Nothing flashes in another colour while the page loads (ERNDL-1085, "no flash"), in light and in dark: from the
// moment the window is on screen (shown and no longer cloaked) until the page is shown and a second after, points of
// the client area where the stand-in page draws nothing are read from the screen as fast as Windows gives them, and
// every reading is the page's background colour (PageBackground: the window's, the cover's and WebView2's), but for the
// readings taken before DWM composed the uncloaked window, which show what was behind it (read from the screen before
// the app started), and for those after the cover was last seen up, which may be the page's own colour: the shared
// stand-in's (`Canvas`, the browser's, not p3's), as the last reading of each point shows it. A reading where another
// app's window is in front is left out; a run with no reading before the page was shown missed the start and fails.
// Windows' own window animation is turned off for the test (Settings, Accessibility, Animation effects), as it fades
// the window in over the desktop; the test puts the person's settings back.
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using Pi.Core;

namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed partial class FlashTests
{
	[TestMethod]
	[DataRow(false, DisplayName = "light")]
	[DataRow(true, DisplayName = "dark")]
	public void NothingFlashesWhileThePageLoads(bool dark)
	{
		var background = dark ? PageBackground.Dark : PageBackground.Light;
		using var theme = Settings.AppsTheme(dark);
		using var animation = Settings.NoWindowAnimation();
		// What is on screen before the app starts: what is behind its window until DWM composed it.
		using var before = new ScreenSnapshot();
		var data = PiApp.NewDataFolder();
		// The started process is the test's own, from the start (Astra, the Polish re-review); UI Automation gets a
		// handle of its own, which it disposes with the app.
		Process? owned = null;
		try
		{
			owned = Process.Start(PiApp.StartInfo(data))!;
			ReadTheWindowComingOnScreen(Process.GetProcessById(owned.Id), data, background, before);
		}
		finally
		{
			// Whatever failed, no app is left for the next test.
			if (owned is { HasExited: false }) owned.Kill();
			owned?.Dispose();
			PiApp.RemoveFolder(data);
		}
	}

	/// <summary>
	/// The readings of <paramref name="process"/>'s window from the moment it is on screen, asserted;
	/// <paramref name="data"/>, its WebView2 user data folder.
	/// </summary>
	static void ReadTheWindowComingOnScreen(Process process, string data, Rgb background, ScreenSnapshot before)
	{
		nint window = 0;
		var clock = Stopwatch.StartNew();
		// The app's WinUI window by its class, as soon as it is shown (it exists, hidden, from before it is cloaked).
		while ((window = WinUIWindowOf(process.Id)) == 0 || !IsWindowVisible(window))
		{
			if (clock.Elapsed > PiApp.Patience) Assert.Fail("the app showed no window");
			Thread.Sleep(1);
		}
		// Everything the readings need is ready before the window comes on screen: its first frames are the ones to read.
		// UI Automation (only to see when the page is shown) attaches and watches on a thread of its own, so its calls,
		// which can take seconds on a busy app, never stop the readings.
		var points = BlankPoints(window);
		long shownTicks = 0;
		// When the last look began that saw the cover still up: a reading done before it was of the covered window.
		long coverUpTicks = 0;
		var watching = Task.Run(() =>
		{
			var app = PiApp.Attach(process, data);
			try
			{
				PiApp.Until(() => "the page shown", () =>
				{
					long looked = clock.Elapsed.Ticks;
					if (app.CoverUp != true) return app.Shown;
					Interlocked.Exchange(ref coverUpTicks, looked);
					return false;
				});
			}
			catch
			{
				app.Dispose();
				throw;
			}
			Interlocked.Exchange(ref shownTicks, clock.Elapsed.Ticks);
			return app;
		});
		var screen = GetDC(0);
		var readings = new List<(TimeSpan At, int Point, Rgb Color)>();
		TimeSpan? shownAt = null;
		var onScreen = TimeSpan.Zero;
		bool late = false;
		int rounds = 0;
		var behind = points.Select(before.Read).ToArray();
		try
		{
			// Read from the moment it is on screen: shown and no longer cloaked (the app cloaks it until XAML's first
			// frame; a slow test thread may find it uncloaked already, and then reads at once, said in the summary as
			// late).
			late = !Cloaked(window);
			while (Cloaked(window))
				if (clock.Elapsed > PiApp.Patience) Assert.Fail("the window never came on screen");
			onScreen = clock.Elapsed;
			while (shownAt is null || clock.Elapsed < shownAt + TimeSpan.FromSeconds(1))
			{
				if (clock.Elapsed > PiApp.Patience) Assert.Fail("the page was not shown");
				// One point per round: each read waits for the screen's composition (about 25 ms in the QEMU VM).
				int point = (rounds++) % points.Length;
				// Another app's window in front there (the VM's desktop is shared) shows that window, not this one.
				var at = new PiApp.Win32Point { X = points[point].X, Y = points[point].Y };
				if (GetAncestor(WindowFromPoint(at), GA_ROOT) != window) continue;
				// Timed once read: a reading counts as before a moment only when it was done by then.
				var color = Read(screen, points[point]);
				readings.Add((clock.Elapsed - onScreen, point, color));
				if (shownAt is null && Interlocked.Read(ref shownTicks) is > 0 and var ticks)
					shownAt = TimeSpan.FromTicks(ticks);
			}
		}
		finally
		{
			ReleaseDC(0, screen);
			if (watching.Wait(PiApp.Patience)) watching.Result.Dispose();
		}
		// DWM shows an uncloaked window from its next composition on: until then a reading is what was behind it.
		int first = readings.FindIndex(reading => Near(reading.Color, background));
		var early = readings.Take(Math.Max(first, 0)).ToList();
		// The page's own colour at each point, once it was shown: its last reading.
		var own = Enumerable.Range(0, points.Length)
			.Select(point => readings.LastOrDefault(reading => reading.Point == point).Color).ToArray();
		var coverSeenUp = TimeSpan.FromTicks(Interlocked.Read(ref coverUpTicks)) - onScreen;
		var other = readings.Skip(Math.Max(first, 0))
			.Where(reading => !Near(reading.Color, background) &&
				(reading.At < coverSeenUp || !Near(reading.Color, own[reading.Point])))
			.ToList();
		Console.WriteLine(
			$"{readings.Count} readings of {points.Length} points in {rounds} rounds, {early.Count} before " +
				$"the window was composed, the page shown at {(shownAt - onScreen)?.TotalMilliseconds:F0} ms" +
				(late ? "; late: the window was on screen when found" : ""));
		Assert.IsTrue(first >= 0, "the page's background never showed");
		Assert.IsTrue(readings.Count >= 20, $"only {readings.Count} readings: another window covered this one");
		// The start itself read: a window that covered this one until the page was shown leaves only the finished page's
		// readings, a run that missed what it tests (Astra, review round 4). A reading done before UI Automation then saw
		// the cover still up was of the covered window; when UI Automation saw the page shown is no such proof.
		Assert.IsTrue(
			readings.Skip(first).Any(reading => reading.At < coverSeenUp),
			"a missed run: no reading of the window that the cover was seen up after (another window covered it then)");
		Assert.IsTrue(early.All(reading => Near(reading.Color, behind[reading.Point])),
			$"before the window's background showed, a reading that is not what was behind it: " +
				$"{early.FirstOrDefault(reading => !Near(reading.Color, behind[reading.Point]))}");
		Assert.AreEqual(
			0,
			other.Count,
			$"{other.Count} readings in another colour ({string.Join(", ", other.Take(5))}), of {readings.Count}");
	}

	/// <summary>
	/// Points of the client area where the stand-in page draws nothing (it writes in a column at the left), on the
	/// screen.
	/// </summary>
	static Point[] BlankPoints(nint window)
	{
		PiApp.GetClientRect(window, out var client);
		var points = new[] { (0.75, 0.55), (0.6, 0.9), (0.9, 0.35) };
		return [.. points.Select(point =>
		{
			var at = new PiApp.Win32Point
			{
				X = (int)(client.Right * point.Item1),
				Y = (int)(client.Bottom * point.Item2),
			};
			PiApp.ClientToScreen(window, ref at);
			return new Point(at.X, at.Y);
		})];
	}

	/// <summary>The whole screen as it was when made, to read pixels from later.</summary>
	sealed class ScreenSnapshot : IDisposable
	{
		readonly nint memory, bitmap, previous;

		public ScreenSnapshot()
		{
			int width = GetSystemMetrics(SM_CXSCREEN), height = GetSystemMetrics(SM_CYSCREEN);
			var screen = GetDC(0);
			memory = CreateCompatibleDC(screen);
			bitmap = CreateCompatibleBitmap(screen, width, height);
			previous = SelectObject(memory, bitmap);
			BitBlt(memory, 0, 0, width, height, screen, 0, 0, SRCCOPY);
			ReleaseDC(0, screen);
		}

		public Rgb Read(Point point) => FlashTests.Read(memory, point);

		public void Dispose()
		{
			SelectObject(memory, previous);
			DeleteObject(bitmap);
			DeleteDC(memory);
		}
	}

	/// <summary>The top-level WinUI window of the process <paramref name="id"/>, or 0 while it has none.</summary>
	static nint WinUIWindowOf(int id)
	{
		for (nint window = FindWindowEx(0, 0, "WinUIDesktopWin32WindowClass", null); window != 0;
			window = FindWindowEx(0, window, "WinUIDesktopWin32WindowClass", null))
		{
			GetWindowThreadProcessId(window, out uint owner);
			if (owner == id) return window;
		}
		return 0;
	}

	static bool Cloaked(nint window)
	{
		Marshal.ThrowExceptionForHR(DwmGetWindowAttribute(window, DWMWA_CLOAKED, out int cloaked, sizeof(int)));
		return cloaked != 0;
	}

	static Rgb Read(nint screen, Point point)
	{
		uint pixel = GetPixel(screen, point.X, point.Y);
		return new Rgb((byte)(pixel & 0xFF), (byte)((pixel >> 8) & 0xFF), (byte)((pixel >> 16) & 0xFF));
	}

	/// <summary>Within 3 of <paramref name="expected"/> in each channel: light's background is 7 from white.</summary>
	static bool Near(Rgb color, Rgb expected) =>
		Math.Abs(color.R - expected.R) <= 3 && Math.Abs(color.G - expected.G) <= 3 && Math.Abs(color.B - expected.B) <= 3;

	const uint DWMWA_CLOAKED = 14;

	[LibraryImport("user32.dll", EntryPoint = "FindWindowExW", StringMarshalling = StringMarshalling.Utf16)]
	private static partial nint FindWindowEx(nint parent, nint after, string? className, string? windowName);

	[LibraryImport("user32.dll")]
	private static partial uint GetWindowThreadProcessId(nint window, out uint process);

	[LibraryImport("user32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool IsWindowVisible(nint window);

	[LibraryImport("dwmapi.dll")]
	private static partial int DwmGetWindowAttribute(nint hwnd, uint attribute, out int value, int size);

	const uint GA_ROOT = 2;

	[LibraryImport("user32.dll")]
	private static partial nint WindowFromPoint(PiApp.Win32Point point);

	[LibraryImport("user32.dll")]
	private static partial nint GetAncestor(nint hwnd, uint flags);

	[LibraryImport("user32.dll")]
	private static partial nint GetDC(nint hwnd);

	[LibraryImport("user32.dll")]
	private static partial int ReleaseDC(nint hwnd, nint dc);

	[LibraryImport("gdi32.dll")]
	private static partial uint GetPixel(nint dc, int x, int y);

	const int SM_CXSCREEN = 0, SM_CYSCREEN = 1;
	const uint SRCCOPY = 0x00CC0020;

	[LibraryImport("user32.dll")]
	private static partial int GetSystemMetrics(int index);

	[LibraryImport("gdi32.dll")]
	private static partial nint CreateCompatibleDC(nint dc);

	[LibraryImport("gdi32.dll")]
	private static partial nint CreateCompatibleBitmap(nint dc, int width, int height);

	[LibraryImport("gdi32.dll")]
	private static partial nint SelectObject(nint dc, nint gdiObject);

	[LibraryImport("gdi32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool BitBlt(
		nint target, int x, int y, int width, int height, nint source, int sourceX, int sourceY, uint operation);

	[LibraryImport("gdi32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool DeleteObject(nint gdiObject);

	[LibraryImport("gdi32.dll")]
	[return: MarshalAs(UnmanagedType.Bool)]
	private static partial bool DeleteDC(nint dc);
}
