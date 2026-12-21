// The channel to a Pi on this PC (LocalPiChannel.cs), against a holder of the server's pipe in the test's process that
// speaks Pi Roam's lines: the pipe's name and the proof are Pi Roam's own (vectors from `apps/roam/src/local-pipe.ts`),
// whatever the path's letters' case; a holder that proves itself is asked and answers; one that cannot (a wrong proof,
// no key written) gets no request; the Pi's origin is its status's port, a starting Pi says so, and an owner link must
// be on that origin, at the owner's route under `/_pi-roam/` or the old `/_p4/`; no holder at all is no Pi, said at
// once.
using System.IO.Pipes;
using System.Text;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class LocalPiChannelTests
{
	/// <summary>A key as the server writes one: 64 hex digits.</summary>
	static readonly string Key = new('b', 64);

	public TestContext TestContext { get; set; } = null!;

	string directory = "";

	[TestInitialize]
	public void MakeDataDirectory()
	{
		directory = Path.Combine(Path.GetTempPath(), "pi-roam-local-pi-" + Guid.NewGuid().ToString("N"));
		Directory.CreateDirectory(directory);
	}

	[TestCleanup]
	public void RemoveDataDirectory() => Directory.Delete(directory, recursive: true);

	[TestMethod]
	public void ThePipesNameAndTheProofArePiRoamsWhateverThePathsCase()
	{
		Assert.AreEqual(
			"pi-roam-8fdd03cec1a75aba3896a42cbe2085e2",
			LocalPiChannel.PipeName(@"C:\Users\Ann\AppData\Local\Pi\pis\default"));
		Assert.AreEqual(
			"pi-roam-8fdd03cec1a75aba3896a42cbe2085e2",
			LocalPiChannel.PipeName(@"c:\users\ann\appdata\local\pi\pis\DEFAULT"));
		Assert.AreEqual(
			"94463ca6f8b6f20b1276af294b43b048027b198b48917df0b3b34785e7febc52",
			LocalPiChannel.ProofOf(new string('a', 64), "00112233445566778899aabbccddeeff"));
	}

	[TestMethod]
	public async Task AHolderThatProvesItselfIsAskedAndAnswers()
	{
		await File.WriteAllTextAsync(Path.Join(directory, "server.key"), Key, TestContext.CancellationToken);
		var asked = new List<string>();
		await using var holder = Holder.Start(directory, Key, request =>
		{
			asked.Add(request);
			return request.Contains("owner-link", StringComparison.Ordinal)
				? """{"kind":"answer","value":"http://127.0.0.1:8799/_pi-roam/sign-in/owner/#token"}"""
				: """{"kind":"running","pid":2,"workers":[],"port":8799,"version":"0.0.1","startedAt":1,"applying":null}""";
		});
		var channel = new LocalPiChannel(directory, "KEY");
		Assert.AreEqual(new Uri("http://127.0.0.1:8799"), await channel.ConnectAsync(TestContext.CancellationToken));
		Assert.AreEqual(
			new Uri("http://127.0.0.1:8799/_pi-roam/sign-in/owner/#token"),
			await channel.OwnerLinkAsync(TestContext.CancellationToken));
		CollectionAssert.AreEqual(
			new[] { """{"kind":"status"}""", """{"kind":"status"}""", """{"kind":"command","name":"owner-link"}""" },
			asked);
	}

	[TestMethod]
	public async Task AHolderThatCannotProveItselfGetsNoRequest()
	{
		await File.WriteAllTextAsync(Path.Join(directory, "server.key"), Key, TestContext.CancellationToken);
		var asked = new List<string>();
		await using var holder = Holder.Start(directory, new string('0', 64), request =>
		{
			asked.Add(request);
			return """{"kind":"running","port":1}""";
		});
		var failed = await Assert.ThrowsExactlyAsync<LocalPiException>(
			() => new LocalPiChannel(directory, "KEY").ConnectAsync(TestContext.CancellationToken));
		Assert.AreEqual(LocalPiFailure.Unproven, failed.Failure);
		Assert.IsEmpty(asked, "the request never reached that holder");
	}

	[TestMethod]
	public async Task NoKeyWrittenProvesNoHolder()
	{
		var asked = new List<string>();
		await using var holder = Holder.Start(directory, Key, request =>
		{
			asked.Add(request);
			return """{"kind":"running","port":1}""";
		});
		var failed = await Assert.ThrowsExactlyAsync<LocalPiException>(
			() => new LocalPiChannel(directory, "KEY").ConnectAsync(TestContext.CancellationToken));
		Assert.AreEqual(LocalPiFailure.Unproven, failed.Failure);
		Assert.IsEmpty(asked);
	}

	[TestMethod]
	public async Task AStartingPiSaysSoAndAnOwnerLinkMustBeOnItsOrigin()
	{
		await File.WriteAllTextAsync(Path.Join(directory, "server.key"), Key, TestContext.CancellationToken);
		string status = """{"kind":"starting","pid":2,"workers":[]}""";
		await using var holder = Holder.Start(directory, Key, request =>
			request.Contains("owner-link", StringComparison.Ordinal)
				? """{"kind":"answer","value":"http://127.0.0.1:9000/_pi-roam/sign-in/owner/#token"}"""
				: status);
		var channel = new LocalPiChannel(directory, "KEY");
		var starting = await Assert.ThrowsExactlyAsync<LocalPiException>(
			() => channel.ConnectAsync(TestContext.CancellationToken));
		Assert.AreEqual(LocalPiFailure.Starting, starting.Failure);
		status = """{"kind":"running","port":8799}""";
		var elsewhere = await Assert.ThrowsExactlyAsync<LocalPiException>(
			() => channel.OwnerLinkAsync(TestContext.CancellationToken));
		Assert.AreEqual(LocalPiFailure.Unexpected, elsewhere.Failure, "a link on another port is not the Pi's");
	}

	[TestMethod]
	public async Task AnOwnerLinkUnderEitherPrefixIsThePisAndNoOtherRoute()
	{
		// Pi Roam names its owner link under `/_pi-roam/`, and serves its sign-in routes under the old `/_p4/` too.
		await File.WriteAllTextAsync(Path.Join(directory, "server.key"), Key, TestContext.CancellationToken);
		string link = "";
		await using var holder = Holder.Start(directory, Key, request =>
			request.Contains("owner-link", StringComparison.Ordinal)
				? $$"""{"kind":"answer","value":"{{link}}"}"""
				: """{"kind":"running","port":8799}""");
		var channel = new LocalPiChannel(directory, "KEY");
		foreach (string path in new[] { "/_pi-roam/sign-in/owner/", "/_p4/sign-in/owner/" })
		{
			link = $"http://127.0.0.1:8799{path}#token";
			Assert.AreEqual(new Uri(link), await channel.OwnerLinkAsync(TestContext.CancellationToken), path);
		}
		link = "http://127.0.0.1:8799/_pi-roam/sign-in/invite/#token";
		var other = await Assert.ThrowsExactlyAsync<LocalPiException>(
			() => channel.OwnerLinkAsync(TestContext.CancellationToken));
		Assert.AreEqual(LocalPiFailure.Unexpected, other.Failure, "another route is no owner link");
	}

	[TestMethod]
	public async Task NoHolderIsNoPiSaidAtOnce()
	{
		var failed = await Assert.ThrowsExactlyAsync<LocalPiException>(
			() => new LocalPiChannel(directory, "KEY").ConnectAsync(TestContext.CancellationToken));
		Assert.AreEqual(LocalPiFailure.NoPi, failed.Failure);
	}

	/// <summary>
	/// A holder of the pipe of the server on a data directory that speaks Pi Roam's lines: reads a nonce, writes its
	/// proof under its key, and answers each request with what <c>answer</c> gives; one connection after another.
	/// </summary>
	sealed class Holder : IAsyncDisposable
	{
		readonly CancellationTokenSource stop = new();
		Task serving = Task.CompletedTask;

		public static Holder Start(string directory, string key, Func<string, string> answer)
		{
			var holder = new Holder();
			string name = LocalPiChannel.PipeName(directory);
			// The first instance listens before Start returns: the channel finds the pipe listed.
			var first = new NamedPipeServerStream(
				name, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances, PipeTransmissionMode.Byte,
				PipeOptions.Asynchronous);
			holder.serving = holder.ServeAsync(first, name, key, answer);
			return holder;
		}

		async Task ServeAsync(NamedPipeServerStream next, string name, string key, Func<string, string> answer)
		{
			for (; ; )
			{
				var pipe = next;
				try
				{
					await pipe.WaitForConnectionAsync(stop.Token);
				}
				catch (OperationCanceledException)
				{
					await pipe.DisposeAsync();
					return;
				}
				next = new NamedPipeServerStream(
					name, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances, PipeTransmissionMode.Byte,
					PipeOptions.Asynchronous);
				await using (pipe)
				{
					using var reader = new StreamReader(pipe, Encoding.UTF8, false, 1024, leaveOpen: true);
					string? nonce = await reader.ReadLineAsync(stop.Token);
					if (nonce is null) continue;
					await pipe.WriteAsync(Encoding.UTF8.GetBytes(LocalPiChannel.ProofOf(key, nonce) + "\n"), stop.Token);
					string? request = await reader.ReadLineAsync(stop.Token);
					if (request is null) continue;
					await pipe.WriteAsync(Encoding.UTF8.GetBytes(answer(request) + "\n"), stop.Token);
					// Held until the client read its answer and closed, as Pi Roam's holder ends a connection.
					await reader.ReadLineAsync(stop.Token);
				}
			}
		}

		public async ValueTask DisposeAsync()
		{
			await stop.CancelAsync();
			try
			{
				await serving;
			}
			catch (OperationCanceledException)
			{
				// Stopped while it read.
			}
			stop.Dispose();
		}
	}
}
