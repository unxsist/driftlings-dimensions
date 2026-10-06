using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Tools;

/**
 * The hitch recorder: every frame's time, the garbage it made, the collections it caused and the
 * render pipelines compiled while drawing it, with what the game was doing just before. Any frame
 * over 33 ms goes to `user://hitches.log` (on a player's machine, the file to send back); F3 shows
 * the worst one. `--alloc-check` prints a summary every five seconds, for checking that steady
 * play makes no garbage.
 */
public partial class HitchLog : Node
{
	/** A hitch: over 33 ms (`--hitch-ms` to change it, e.g. on a slow machine). */
	static readonly double Slow = double.Parse(Main.Args.GetValueOrDefault("hitch-ms", "33"), System.Globalization.CultureInfo.InvariantCulture) / 1000;
	static HitchLog? _live;
	/** What happened lately (a spawn, a carve, a click…), for the log to say what came before a hitch. */
	readonly Queue<(double at, string what)> _notes = new();
	string _level = "";
	double _clock;
	long _bytes = GC.GetAllocatedBytesForCurrentThread();
	int _g0 = GC.CollectionCount(0), _g1 = GC.CollectionCount(1), _g2 = GC.CollectionCount(2);
	double _pipes = Pipelines();
	Godot.FileAccess? _file;
	// Summary window (`--alloc-check`) and the F3 overlay's figures.
	double _sumT, _sumWorst;
	long _sumBytes;
	int _sumFrames, _sumGc, _sumPipes, _sumSlow;
	public double Worst { get; private set; }
	public int SlowFrames { get; private set; }
	public int Collections { get; private set; }
	public int PipelinesInPlay { get; private set; }

	public static HitchLog Attach(Node parent, string level)
	{
		var h = new HitchLog { Name = "HitchLog", _level = level, ProcessPriority = int.MaxValue };
		parent.AddChild(h);
		_live = h;
		return h;
	}

	/** Note an event, if a recorder is running. */
	public static void Note(string what) => _live?.Add(what);

	void Add(string what)
	{
		_notes.Enqueue((_clock, what));
		while (_notes.Count > 24) _notes.Dequeue();
	}

	static double Pipelines() =>
		Performance.GetMonitor(Performance.Monitor.PipelineCompilationsDraw) + Performance.GetMonitor(Performance.Monitor.PipelineCompilationsSpecialization);

	public override void _ExitTree()
	{
		if (_live == this) _live = null;
		_file?.Close();
	}

	public override void _Process(double delta)
	{
		_clock += delta;
		var bytes = GC.GetAllocatedBytesForCurrentThread();
		int g0 = GC.CollectionCount(0), g1 = GC.CollectionCount(1), g2 = GC.CollectionCount(2);
		var pipes = Pipelines();
		var made = bytes - _bytes;
		int dg0 = g0 - _g0, dg1 = g1 - _g1, dg2 = g2 - _g2;
		var dp = (int)(pipes - _pipes);
		(_bytes, _g0, _g1, _g2, _pipes) = (bytes, g0, g1, g2, pipes);
		// The first frames after load draw everything for the first time: counted, never logged.
		var settled = _clock > 1.5;
		if (settled)
		{
			Worst = Math.Max(Worst, delta);
			Collections += dg0;
			PipelinesInPlay += dp;
		}
		_sumT += delta;
		_sumFrames++;
		_sumBytes += made;
		_sumGc += dg0;
		_sumPipes += dp;
		_sumWorst = Math.Max(_sumWorst, delta);
		if (settled && delta > Slow)
		{
			SlowFrames++;
			_sumSlow++;
			Write($"{_clock,8:0.00} s  {delta * 1000,5:0} ms  gc {dg0}/{dg1}/{dg2}  alloc {made / 1024} KB  pipelines {dp}  after: {Recent()}");
		}
		if (_sumT >= 5 && Main.Args.ContainsKey("alloc-check"))
		{
			GD.Print($"[hitch] {_sumFrames / _sumT:0} fps, worst {_sumWorst * 1000:0} ms, {_sumSlow} slow; {_sumBytes / Math.Max(1, _sumFrames) / 1024.0:0.0} KB a frame, {_sumGc} GCs, {_sumPipes} pipelines compiled");
			(_sumT, _sumWorst, _sumBytes, _sumFrames, _sumGc, _sumPipes, _sumSlow) = (0, 0, 0, 0, 0, 0, 0);
		}
	}

	string Recent()
	{
		var parts = new List<string>();
		foreach (var (at, what) in _notes)
			if (_clock - at < 1.0) parts.Add(what);
		return parts.Count > 0 ? string.Join(", ", parts) : "nothing noted";
	}

	int _written;

	void Write(string line)
	{
		// (A slow machine is slow every frame: the first thousand say enough.)
		if (++_written > 1000) return;
		if (_file == null)
		{
			_file = Godot.FileAccess.Open("user://hitches.log", Godot.FileAccess.FileExists("user://hitches.log") ? Godot.FileAccess.ModeFlags.ReadWrite : Godot.FileAccess.ModeFlags.Write);
			if (_file == null) return;
			_file.SeekEnd();
			_file.StoreLine($"--- {Time.GetDatetimeStringFromSystem()} {_level} · {ProjectSettings.GetSetting("application/config/version")} · {RenderingServer.GetVideoAdapterName()} · {DisplayServer.WindowGetSize().X}×{DisplayServer.WindowGetSize().Y}");
		}
		_file.StoreLine(line);
		_file.Flush();
		GD.Print($"[hitch] {line}");
	}
}
