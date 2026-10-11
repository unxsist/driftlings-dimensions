using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Actors;

/**
 * A soft pool of shade on the ground under each Driftling (actors/contactShadows.ts): it sits them
 * on the ground and lifts them off busy grass, on every tier (the sun's shadows go with the low
 * one). Under one in the air (a fall, a lift) it stays on the ground below, fainter and wider the
 * higher it is. One MultiMesh draw for the whole crowd, from arrays made once. Warm brown, never
 * black (docs/art/ART_DIRECTION.md).
 */
public partial class ContactShadows : MultiMeshInstance3D
{
	readonly float[] _buffer;
	readonly int _max;
	int _n;

	/** Captures: `--shadows 0` leaves them out, to compare. */
	public static readonly bool Enabled = Main.Args.GetValueOrDefault("shadows") != "0";

	public ContactShadows(int max)
	{
		Name = "ContactShadows";
		_max = max;
		_buffer = new float[max * 16];
		Multimesh = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseColors = true, Mesh = new PlaneMesh { Size = Vector2.One }, InstanceCount = max, VisibleInstanceCount = 0 };
		MaterialOverride = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/contact_shadow.gdshader") };
		CastShadow = ShadowCastingSetting.Off;
		// (They're wherever the Driftlings are: never culled.)
		CustomAabb = new Aabb(new Vector3(-1e5f, -1e5f, -1e5f), new Vector3(2e5f, 2e5f, 2e5f));
	}

	public void Begin() => _n = 0;

	/** A pool under (x, z) on ground at `ground`, for a Driftling `height` above it, `size` big. */
	public void Put(float x, float ground, float z, float height, float size)
	{
		if (_n >= _max) return;
		var up = MathF.Max(0, height);
		var k = MathF.Max(0, 1 - up / 6);
		if (k <= 0) return;
		var r = 0.86f * size * (1 + up * 0.12f);
		var b = _buffer;
		var o = _n * 16;
		b[o] = r; b[o + 1] = 0; b[o + 2] = 0; b[o + 3] = x;
		b[o + 4] = 0; b[o + 5] = 1; b[o + 6] = 0; b[o + 7] = ground + 0.03f;
		b[o + 8] = 0; b[o + 9] = 0; b[o + 10] = r; b[o + 11] = z;
		b[o + 12] = 1; b[o + 13] = 1; b[o + 14] = 1; b[o + 15] = k * k;
		_n++;
	}

	public void End()
	{
		if (_n > 0) Multimesh.Buffer = _buffer;
		Multimesh.VisibleInstanceCount = _n;
	}
}
