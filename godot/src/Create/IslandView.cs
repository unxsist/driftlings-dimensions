using System;
using System.Collections.Generic;
using Driftlings.Levels;
using Decor = Driftlings.World.Decor;
using Driftlings.Sim;
using Driftlings.Terrain;
using Driftlings.World;
using Godot;

namespace Driftlings.Create;

/**
 * The island as the game draws it, while it's being made (world/dressing.ts redress, as Main
 * builds a level): its terrain, water, scenery and grass, its roots and ivy, the homesteads, the
 * portal and the home, and the links' props. Built afresh each time the island grows (so an island
 * that grew or shrank never keeps stale pieces), on the main thread from what the worker grew.
 */
public partial class IslandView : Node3D
{
	public Decor? Decor { get; private set; }
	public Stage? Stage { get; private set; }

	public static IslandView Build(Node3D parent, Grown g, WorldShell shell)
	{
		var v = new IslandView { Name = "Island" };
		parent.AddChild(v);
		var w = g.World;
		var theme = shell.Theme;
		TerrainView.Build(v, w);
		Water.Build(v, w);
		// The level's stage: the strict compile when the level compiles, the loose one while it's half-made.
		var level = w.Level;
		try
		{
			level = Compiler.Compile(new LevelSpec(g.Spec)).Level;
		}
		catch (Exception)
		{
			/* half-made: the loose level will do */
		}
		Vector3 NodeAt(int n) => new(level.Nodes[n].Pos.X / 1024f, level.Nodes[n].Pos.Y / 1024f, level.Nodes[n].Pos.Z / 1024f);
		var homes = new List<Vector3>();
		var entrances = new List<Vector3>();
		for (var n = 0; n < level.Nodes.Length; n++) if (level.Nodes[n].Exit) homes.Add(NodeAt(n));
		if (level.Nodes.Length > 0) entrances.Add(NodeAt(level.EntranceNode));
		v.Decor = Decor.Build(v, w, theme, shell.SunDir, homes, entrances);
		v.Decor.SetDay(shell.Day);
		if (theme.Id != "mushroom" && level.Edges.Length > 0) Homestead.Build(v, w, level, v.Decor.Placed, homes, entrances);
		Hanging.Build(v, w, theme, theme.Id == "mushroom");
		if (level.Nodes.Length > 0 && level.Edges.Length > 0 && level.EntranceEdge < level.Edges.Length)
		{
			try
			{
				v.Stage = Stage.Build(v, level);
				Play.LinkProps.Build(v, level, w.HeightAt, Gfx.Quality.Starting() == Gfx.Tier.Low);
			}
			catch (Exception e)
			{
				GD.PushWarning($"[create] the stage didn't go up: {e.Message}");
			}
		}
		return v;
	}
}
