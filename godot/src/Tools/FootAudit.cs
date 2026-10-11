using System;
using Driftlings.Actors;
using Driftlings.Sim;
using Driftlings.Terrain;
using Godot;

namespace Driftlings.Tools;

/**
 * `--foot-audit`: how well the Driftlings meet the island as drawn (the web's scripts/clip-audit.mjs,
 * docs/clipping/), measured every drawn frame against the ground probe: for those on their feet, how
 * far the feet float over or sink into the ground under them; for everyone, how often part of the
 * body is in rock. Captures print it with the shot (`--footing 0`, `--airpaths 0`: as before).
 */
public static class FootAudit
{
	public static readonly bool On = Main.Args.ContainsKey("foot-audit");
	const int States = 32;
	static readonly long[] Samples = new long[States], Off = new long[States], Bare = new long[States], InRock = new long[States];
	static readonly float[] Float = new float[States], Sink = new float[States];
	/** Heights up the body (from the feet) that should be out of the rock. */
	static readonly float[] Body = [0.3f, 0.6f, 0.9f];

	/** One Driftling drawn this frame, its feet at `feet`. */
	public static void Sample(GroundProbe g, LState st, Ground mode, Vector3 feet)
	{
		var s = (int)st;
		if (s >= States) return;
		Samples[s]++;
		if (mode is Ground.Land or Ground.Deck or Ground.Dig)
		{
			if (g.Floor(feet.X, feet.Y, feet.Z, 0.6f, 1) is { } f)
			{
				var off = feet.Y - f;
				if (MathF.Abs(off) > 0.03f) Off[s]++;
				if (off > 0) Float[s] = MathF.Max(Float[s], off);
				else Sink[s] = MathF.Max(Sink[s], -off);
			}
			else Bare[s]++;
		}
		foreach (var up in Body)
			if (g.Density(feet.X, feet.Y + up, feet.Z) > 8)
			{
				InRock[s]++;
				break;
			}
	}

	/** The tally so far, a line per state. */
	public static void Report()
	{
		for (var s = 0; s < States; s++)
		{
			if (Samples[s] == 0) continue;
			double n = Samples[s];
			GD.Print($"[feet] {(LState)s,-8} {Samples[s],7} samples: feet off > 3 cm {Off[s] / n:P1}, no ground {Bare[s] / n:P1}, worst float {Float[s] * 100:0} cm, worst sink {Sink[s] * 100:0} cm; body in rock {InRock[s] / n:P1}");
		}
	}
}
