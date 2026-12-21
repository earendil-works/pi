// The application: one window showing the Pi its command line chooses (PiWindow.xaml.cs, PiChoice in Pi.Core); for a
// command line pi-roam would refuse, the window says why and closes, never showing another Pi. A failure nobody handles
// ends the app (`End`, Unawaited in Pi.Core): its one line goes to `crash.log` in the app's data folder first, so a
// crash leaves a trace; one WinUI raises as unhandled is logged the same way before WinUI ends the app.
using Microsoft.UI.Xaml;
using Pi.Core;

namespace Pi;

/// <summary>The application.</summary>
public partial class App : Application
{
	PiWindow? window;

	/// <summary>The application, its resources loaded.</summary>
	public App()
	{
		InitializeComponent();
		UnhandledException += (_, args) => Log(args.Exception);
	}

	/// <inheritdoc/>
	protected override void OnLaunched(LaunchActivatedEventArgs args)
	{
		window = new PiWindow(PiChoice.Of(Environment.GetCommandLineArgs(), Environment.CurrentDirectory));
		window.Activate();
	}

	/// <summary>
	/// Ends the app at once with <paramref name="error"/>: its line in the crash log, then the process ends (Windows
	/// Error Reporting records it), never thrown into whatever called (a WebView2 event handler takes a throw as an
	/// error code and goes on).
	/// </summary>
	public static void End(Exception error)
	{
		try
		{
			Log(error);
		}
		finally
		{
			// Also when the log cannot be written.
			Environment.FailFast(
				$"{AppPackage.Variant.DisplayName} ended: {error.GetType().FullName} 0x{error.HResult:X8}");
		}
	}

	/// <summary>
	/// Appends <paramref name="error"/>'s line to the crash log (CrashLine in Pi.Core: never its message, which may
	/// quote an owner link or a sign-in).
	/// </summary>
	static void Log(Exception error)
	{
		Directory.CreateDirectory(AppPackage.DataFolder);
		File.AppendAllText(
			Path.Combine(AppPackage.DataFolder, "crash.log"),
			CrashLine.Of(error, DateTimeOffset.Now) + Environment.NewLine);
	}
}
