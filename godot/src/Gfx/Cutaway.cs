using System;
using System.Collections.Generic;
using Driftlings.Terrain;
using Godot;

namespace Driftlings.Gfx;

/**
 * Keep the view clear without ever moving the camera (apps/game/src/v2/gfx/cutaway.ts): the
 * terrain, the grass and the home tree's crown dissolve in a soft dithered window between the
 * camera and the point it looks at, wider when zoomed out. Set once a frame, after the camera has
 * moved, as global shader parameters every material reads at once (shaders/cutaway.gdshaderinc),
 * and the terrain's batches the window can reach switched to the material that opens it.
 */
public partial class Cutaway : Node
{
	static readonly StringName Focus = "cut_focus", Camera = "cut_camera", Radius = "cut_radius", On = "cut_on";
	/** Captures: `--cutaway 0` leaves it shut, to compare. */
	static readonly bool Enabled = Main.Args.GetValueOrDefault("cutaway") != "0";
	CameraRig _rig = null!;
	TerrainView _terrain = null!;

	public static Cutaway Attach(Node parent, CameraRig rig, TerrainView terrain)
	{
		// (After the camera's own step: the rig is processed first.)
		var c = new Cutaway { Name = "Cutaway", _rig = rig, _terrain = terrain, ProcessPriority = 100 };
		parent.AddChild(c);
		return c;
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Cutaway");
		var on = Enabled;
		var cam = _rig.Camera.GlobalPosition;
		// The window follows what the camera looks at; wider when zoomed out.
		var focus = _rig.Target + new Vector3(0, 0.45f, 0);
		var radius = 3 - 1.4f * _rig.Zoom;
		RenderingServer.GlobalShaderParameterSet(On, on ? 1f : 0f);
		RenderingServer.GlobalShaderParameterSet(Focus, focus);
		RenderingServer.GlobalShaderParameterSet(Camera, cam);
		RenderingServer.GlobalShaderParameterSet(Radius, radius);
		_terrain.CutAround(cam, focus, radius, on);
	}

	/** Gone with the level: the window shuts (other scenes draw the same shaders). */
	public override void _ExitTree() => RenderingServer.GlobalShaderParameterSet(On, 0f);
}
