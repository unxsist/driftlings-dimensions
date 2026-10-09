using System;
using Godot;

namespace Driftlings.World;

/**
 * A little campfire (apps/game/src/v2/world/campfire.ts): a ring of stones, crossed logs, a
 * flickering flame, warm light and embers drifting up. For the title island's glade.
 */
public partial class Campfire : Node3D
{
	readonly OmniLight3D _light;
	readonly GlowParticles _embers = new(40);
	readonly float[] _seeds = new float[40];
	float _t;

	public Campfire(Vector3 at)
	{
		Name = "Campfire";
		Position = at;
		var stone = new StandardMaterial3D { AlbedoColor = new Color("#9d968a"), Roughness = 0.95f };
		for (var k = 0; k < 9; k++)
		{
			var a = k / 9f * MathF.Tau;
			var r = 0.16f + k % 3 * 0.03f;
			var s = new MeshInstance3D { Mesh = new SphereMesh { Radius = r, Height = r * 2, RadialSegments = 6, Rings = 3 }, MaterialOverride = stone };
			s.Position = new Vector3(MathF.Cos(a) * 0.55f, 0.08f, MathF.Sin(a) * 0.55f);
			s.Rotation = new Vector3(k, k * 2, 0);
			s.Scale = new Vector3(1, 0.7f, 1);
			AddChild(s);
		}
		var bark = new StandardMaterial3D { AlbedoColor = new Color("#6b4a2e"), Roughness = 0.9f };
		for (var k = 0; k < 4; k++)
		{
			var log = new MeshInstance3D { Mesh = new CylinderMesh { TopRadius = 0.07f, BottomRadius = 0.08f, Height = 0.8f, RadialSegments = 7, Rings = 1 }, MaterialOverride = bark };
			log.Rotation = new Vector3(0, k / 4f * MathF.Tau, MathF.PI / 2 - 0.35f);
			log.Position = new Vector3(0, 0.16f, 0);
			AddChild(log);
		}
		// Two flame cones, their tips licking up and down.
		var flame = GD.Load<Shader>("res://shaders/fx/flame.gdshader");
		foreach (var (r, h, c, sp) in new[] { (0.26f, 0.75f, "#ff9a3c", 7f), (0.15f, 0.55f, "#ffe08a", 11f) })
		{
			var m = new ShaderMaterial { Shader = flame };
			m.SetShaderParameter("tint", new Color(c));
			m.SetShaderParameter("height", h);
			m.SetShaderParameter("speed", sp);
			AddChild(new MeshInstance3D { Mesh = new CylinderMesh { TopRadius = 0, BottomRadius = r, Height = h, RadialSegments = 10, Rings = 4, CapTop = false, CapBottom = false }, MaterialOverride = m, Position = new Vector3(0, 0.2f + h / 2, 0), CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		}
		_light = new OmniLight3D { LightColor = new Color("#ffa04a"), LightEnergy = 5 / MathF.PI, OmniRange = 7, OmniAttenuation = 1.5f, Position = new Vector3(0, 0.7f, 0) };
		AddChild(_light);
		AddChild(_embers);
		for (var i = 0; i < 40; i++) _seeds[i] = i * 0.6180339f % 1;
	}

	public override void _Process(double delta)
	{
		if (!Ui.Settings.Current.Access.ReduceMotion) _t += MathF.Min((float)delta, 0.1f);
		var t = _t;
		_light.LightEnergy = (5 + MathF.Sin(t * 13) * 0.6f + MathF.Sin(t * 7.3f) * 0.8f) / MathF.PI;
		// (Placed round the fire: the embers ride along with it.)
		float[] P = _embers.Pos, C = _embers.Col;
		for (var i = 0; i < _embers.Count; i++)
		{
			var life = (t * 0.35f + _seeds[i]) % 1;
			var a = i * 2.4f + t * 0.6f;
			P[i * 4] = MathF.Cos(a) * 0.15f * (1 + life);
			P[i * 4 + 1] = 0.4f + life * 2.6f;
			P[i * 4 + 2] = MathF.Sin(a) * 0.15f * (1 + life);
			P[i * 4 + 3] = 0.025f + (1 - life) * 0.02f;
			C[i * 4] = 1;
			C[i * 4 + 1] = 0.62f + life * 0.2f;
			C[i * 4 + 2] = 0.25f;
			C[i * 4 + 3] = (1 - life) * 0.9f;
		}
		_embers.Commit();
	}
}
