using System;
using Godot;

namespace Driftlings.World;

/**
 * Coral Cove's lighthouse comes alive (apps/game/src/v2/world/lighthouse.ts): a warm light at its
 * lamp (`lighthouse_hub` in the kit) and two soft beams sweeping slowly round from it.
 */
public partial class Lighthouse : Node3D
{
	/** How long the beams reach (world units, at the kit's own size). */
	const float Reach = 9;
	readonly Node3D _turn = new() { Name = "Beams" };

	/** The lamp for a placed lighthouse, or null if the kit has no hub for it. */
	public static Lighthouse? For(Node3D lighthouse)
	{
		if (!Kits.Load("cove").TryGetValue("lighthouse_hub", out var hub)) return null;
		var at = lighthouse.Position + (hub.Position * lighthouse.Scale.X).Rotated(Vector3.Up, lighthouse.Rotation.Y);
		var l = new Lighthouse { Name = "Lighthouse", Position = at };
		l.AddChild(new OmniLight3D { LightColor = new Color("#ffc46a"), LightEnergy = 3.2f / MathF.PI, OmniRange = 9, OmniAttenuation = 1.6f });
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/lighthouse_beam.gdshader"), RenderPriority = 4 };
		var cone = new CylinderMesh { TopRadius = 0, BottomRadius = 1.1f, Height = Reach, RadialSegments = 20, Rings = 1, CapTop = false, CapBottom = false };
		foreach (var side in new[] { 1, -1 })
			l._turn.AddChild(new MeshInstance3D
			{
				Mesh = cone,
				MaterialOverride = mat,
				CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
				Rotation = new Vector3(0, 0, side * MathF.PI / 2),
				Position = new Vector3(side * Reach / 2, 0, 0),
			});
		l._turn.Rotation = new Vector3(0, lighthouse.Rotation.Y, 0);
		l.AddChild(l._turn);
		return l;
	}

	/** The beams sweep round (and stand still with reduced motion). */
	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Lighthouse");
		if (!Ui.Settings.Current.Access.ReduceMotion) _turn.RotateY(MathF.Min((float)delta, 0.1f) * 0.45f);
	}
}
