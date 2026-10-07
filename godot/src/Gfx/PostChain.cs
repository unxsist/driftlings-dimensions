using System;
using System.Linq;
using Godot;
using Godot.Collections;

namespace Driftlings.Gfx;

/**
 * The game's own post chain (apps/game/src/v2/gfx/pipeline.ts), as a compositor effect on the
 * linear HDR picture, in the web build's order; Godot's own glow is off and its tone mapper set
 * to Linear, so nothing else touches the colours:
 *   bloom: three's soft bloom (a bright pass, five blurred mips, mixed by radius);
 *   tilt-shift: a sharp band round `FocusY`, two blur levels outside it (the miniature look);
 *   grade: vibrance, contrast and warmth, then a soft vignette;
 *   tone mapping: three.js's AgX, exactly (Godot's own is a different fit).
 * The blurs run at reduced resolution, separable, with the web build's sizes in screen pixels
 * at 1440 wide.
 */
[GlobalClass]
public partial class PostChain : CompositorEffect
{
	public float Tilt = 0.6f;
	public float TiltBand = 0.13f;
	public float FocusY = 0.5f;
	public float Vibrance = 0.48f;
	public float Contrast = 1.1f;
	public float Warmth = 0.06f;
	public float Vignette = 0.4675f;
	public float BloomStrength = 0.75f;
	public float BloomThreshold = 0.85f;
	public float Exposure = 1.071f;
	public bool Bloom = true;
	/** 0 at overview → 1 down among the Driftlings (from the camera's zoom): bloom eases off close up. */
	public float Close;

	/** The compute shaders, compiled once for the game's life (glslang at every level load is a stall). */
	static RenderingDevice? _rd;
	static Rid _blurShader, _blurPipe, _gradeShader, _gradePipe, _brightShader, _brightPipe, _mixShader, _mixPipe, _sampler;
	static readonly StringName Ctx = "driftlings_post";
	static readonly StringName[] Mip = [.. new[] { 0, 1, 2, 3, 4 }.Select(i => new StringName($"b{i}"))];
	static readonly StringName[] Scratch = [.. new[] { 0, 1, 2, 3, 4 }.Select(i => new StringName($"t{i}"))];
	static readonly StringName H1 = "h1", H2 = "h2", Q1 = "q1", Q2 = "q2", BrightTex = "bright";
	static readonly int[] Kernel = [3, 5, 7, 9, 11];

	/** One compute dispatch, its uniform set and push constants built once per size (no garbage a frame). */
	sealed class Pass(Rid pipe, Rid set, Vector2I size, int floats)
	{
		public readonly Rid Pipe = pipe, Set = set;
		public readonly Vector2I Size = size;
		public readonly float[] Values = new float[floats];
		public readonly byte[] Bytes = new byte[floats * 4];
	}

	Pass? _bright, _mix, _grade;
	readonly System.Collections.Generic.List<Pass> _bloomBlurs = [], _tiltBlurs = [];
	Vector2I _size;
	ulong _buffersId;
	Rid _color;

	const string BlurSrc = @"
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0) uniform sampler2D src;
layout(rgba16f, set = 0, binding = 1) uniform restrict writeonly image2D dst;
layout(push_constant, std430) uniform Params {
	vec2 size;     // dst size
	vec2 dir;      // step in src uv per tap
	float sigma;   // in taps
	float radius;  // taps each side
	vec2 pad;
} p;
void main() {
	ivec2 px = ivec2(gl_GlobalInvocationID.xy);
	if (px.x >= int(p.size.x) || px.y >= int(p.size.y)) return;
	vec2 uv = (vec2(px) + 0.5) / p.size;
	vec3 acc = vec3(0.0);
	float wsum = 0.0;
	int r = int(p.radius);
	for (int i = -r; i <= r; i++) {
		float w = exp(-0.5 * float(i * i) / (p.sigma * p.sigma));
		acc += texture(src, uv + p.dir * float(i)).rgb * w;
		wsum += w;
	}
	imageStore(dst, px, vec4(acc / wsum, 1.0));
}";

	const string BrightSrc = @"
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0) uniform sampler2D src;
layout(rgba16f, set = 0, binding = 1) uniform restrict writeonly image2D dst;
layout(push_constant, std430) uniform Params { vec2 size; float threshold; float pad; } p;
void main() {
	ivec2 px = ivec2(gl_GlobalInvocationID.xy);
	if (px.x >= int(p.size.x) || px.y >= int(p.size.y)) return;
	vec3 c = texture(src, (vec2(px) + 0.5) / p.size).rgb;
	// Nothing absurd blooms (a stray NaN or huge sample would flash as a blob).
	float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	c = (l < 1e4 && l == l) ? min(c, vec3(32.0)) : vec3(0.0);
	l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	imageStore(dst, px, vec4(c * smoothstep(p.threshold, p.threshold + 0.01, l), 1.0));
}";

	const string MixSrc = @"
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(rgba16f, set = 0, binding = 0) uniform restrict image2D color;
layout(set = 0, binding = 1) uniform sampler2D m0;
layout(set = 0, binding = 2) uniform sampler2D m1;
layout(set = 0, binding = 3) uniform sampler2D m2;
layout(set = 0, binding = 4) uniform sampler2D m3;
layout(set = 0, binding = 5) uniform sampler2D m4;
layout(push_constant, std430) uniform Params { vec2 size; float strength; float radius; } p;
float factor(float f) { return mix(f, 1.2 - f, p.radius); }
void main() {
	ivec2 px = ivec2(gl_GlobalInvocationID.xy);
	if (px.x >= int(p.size.x) || px.y >= int(p.size.y)) return;
	vec2 uv = (vec2(px) + 0.5) / p.size;
	vec3 b = factor(1.0) * texture(m0, uv).rgb + factor(0.8) * texture(m1, uv).rgb + factor(0.6) * texture(m2, uv).rgb
		+ factor(0.4) * texture(m3, uv).rgb + factor(0.2) * texture(m4, uv).rgb;
	vec4 c = imageLoad(color, px);
	imageStore(color, px, vec4(c.rgb + b * p.strength, c.a));
}";

	const string GradeSrc = @"
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(rgba16f, set = 0, binding = 0) uniform restrict image2D color;
layout(set = 0, binding = 1) uniform sampler2D soft;
layout(set = 0, binding = 2) uniform sampler2D heavy;
layout(push_constant, std430) uniform Params {
	vec2 size;
	float tilt;
	float band;
	float focus_y;
	float vibrance;
	float contrast;
	float warmth;
	float vignette;
	float exposure;
	vec2 pad1;
} p;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// three.js's AgX (src/nodes/display/ToneMappingFunctions.js), exposure first.
vec3 agx_contrast(vec3 x) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 agx(vec3 color) {
	const mat3 srgb_to_2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
	const mat3 rec2020_to_srgb = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
	const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
	const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
	const float min_ev = -12.47393;
	const float max_ev = 4.026069;
	color *= p.exposure;
	color = srgb_to_2020 * color;
	color = inset * color;
	color = max(color, 1e-10);
	color = log2(color);
	color = (color - min_ev) / (max_ev - min_ev);
	color = clamp(color, 0.0, 1.0);
	color = agx_contrast(color);
	color = outset * color;
	color = pow(max(vec3(0.0), color), vec3(2.2));
	color = rec2020_to_srgb * color;
	return clamp(color, 0.0, 1.0);
}
void main() {
	ivec2 px = ivec2(gl_GlobalInvocationID.xy);
	if (px.x >= int(p.size.x) || px.y >= int(p.size.y)) return;
	vec2 uv = (vec2(px) + 0.5) / p.size;
	vec4 c = imageLoad(color, px);
	vec3 rgb = c.rgb;
	// Tilt-shift: distance from the focus band (screen y, from the bottom as three.js counts it).
	float dist = abs((1.0 - uv.y) - p.focus_y);
	float m1 = smoothstep(p.band, p.band + 0.12, dist) * p.tilt;
	float m2 = smoothstep(p.band + 0.1, p.band + 0.38, dist) * p.tilt;
	rgb = mix(mix(rgb, texture(soft, uv).rgb, m1), texture(heavy, uv).rgb, m2);
	// Grade: vibrance, contrast and warmth, then a soft vignette.
	float l = lum(rgb);
	vec3 sat = mix(vec3(l), rgb, 1.0 + p.vibrance);
	vec3 con = max((sat - 0.18) * p.contrast + 0.18, 0.0);
	vec3 warm = con * vec3(1.0 + p.warmth, 1.0, 1.0 - p.warmth);
	float v = length((uv - 0.5) * vec2(1.2, 1.0));
	float vig = smoothstep(0.35, 0.95, v) * p.vignette;
	imageStore(color, px, vec4(agx(warm * (1.0 - vig)), c.a));
}";

	public PostChain()
	{
		EffectCallbackType = EffectCallbackTypeEnum.PostTransparent;
		if (_rd == null) RenderingServer.CallOnRenderThread(Callable.From(Init));
	}

	/** Free the shared shaders (when the game quits). */
	public static void ReleaseShared()
	{
		if (_rd == null) return;
		// (Freeing a shader frees its pipeline with it.)
		foreach (var r in new[] { _blurShader, _gradeShader, _brightShader, _mixShader, _sampler })
			if (r.IsValid) _rd.FreeRid(r);
		_rd = null;
	}

	static Rid Compile(string src, out Rid pipe)
	{
		var source = new RDShaderSource { Language = RenderingDevice.ShaderLanguage.Glsl, SourceCompute = src };
		var spirv = _rd!.ShaderCompileSpirVFromSource(source);
		var err = spirv.CompileErrorCompute;
		if (!string.IsNullOrEmpty(err)) GD.PrintErr($"[post] {err}");
		var shader = _rd.ShaderCreateFromSpirV(spirv);
		pipe = _rd.ComputePipelineCreate(shader);
		return shader;
	}

	static void Init()
	{
		if (_rd != null) return;
		var rd = RenderingServer.GetRenderingDevice();
		if (rd == null) return;
		_rd = rd;
		_blurShader = Compile(BlurSrc, out _blurPipe);
		_gradeShader = Compile(GradeSrc, out _gradePipe);
		_brightShader = Compile(BrightSrc, out _brightPipe);
		_mixShader = Compile(MixSrc, out _mixPipe);
		_sampler = _rd.SamplerCreate(new RDSamplerState { MinFilter = RenderingDevice.SamplerFilter.Linear, MagFilter = RenderingDevice.SamplerFilter.Linear, RepeatU = RenderingDevice.SamplerRepeatMode.ClampToEdge, RepeatV = RenderingDevice.SamplerRepeatMode.ClampToEdge });
	}

	static RDUniform Img(int binding, Rid tex)
	{
		var u = new RDUniform { UniformType = RenderingDevice.UniformType.Image, Binding = binding };
		u.AddId(tex);
		return u;
	}

	static RDUniform Tex(int binding, Rid tex)
	{
		var u = new RDUniform { UniformType = RenderingDevice.UniformType.SamplerWithTexture, Binding = binding };
		u.AddId(_sampler);
		u.AddId(tex);
		return u;
	}

	static Pass Make(Rid shader, Rid pipe, Vector2I size, int floats, params RDUniform[] uniforms) =>
		new(pipe, UniformSetCacheRD.GetCache(shader, 0, new Array<RDUniform>(uniforms)), size, floats);

	/** A separable blur's half, from `src` into `dst` (its constants never change, so they're set here). */
	static Pass BlurPass(Rid src, Rid dst, Vector2I size, Vector2 dir, float sigma, float radius = -1)
	{
		var p = Make(_blurShader, _blurPipe, size, 8, Tex(0, src), Img(1, dst));
		Fill(p, size.X, size.Y, dir.X, dir.Y, sigma, radius >= 0 ? radius : MathF.Ceiling(sigma * 2.5f), 0, 0);
		return p;
	}

	static void Fill(Pass p, params ReadOnlySpan<float> v)
	{
		v.CopyTo(p.Values);
		Buffer.BlockCopy(p.Values, 0, p.Bytes, 0, p.Bytes.Length);
	}

	static void Dispatch(Pass p)
	{
		var list = _rd!.ComputeListBegin();
		_rd.ComputeListBindComputePipeline(list, p.Pipe);
		_rd.ComputeListBindUniformSet(list, p.Set, 0);
		_rd.ComputeListSetPushConstant(list, p.Bytes, (uint)p.Bytes.Length);
		_rd.ComputeListDispatch(list, (uint)((p.Size.X + 7) / 8), (uint)((p.Size.Y + 7) / 8), 1);
		_rd.ComputeListEnd();
	}

	/** The textures and every pass, for this size and colour buffer (on a resize, or new buffers). */
	void Build(RenderSceneBuffersRD buffers, Vector2I size, Rid color)
	{
		var half = new Vector2I(Math.Max(1, size.X / 2), Math.Max(1, size.Y / 2));
		var quarter = new Vector2I(Math.Max(1, size.X / 4), Math.Max(1, size.Y / 4));
		var fmt = RenderingDevice.DataFormat.R16G16B16A16Sfloat;
		var usage = (uint)(RenderingDevice.TextureUsageBits.StorageBit | RenderingDevice.TextureUsageBits.SamplingBit);
		// Bloom's mips: half, quarter … a 32nd, each with a scratch twin for the separable blur.
		var mips = new Vector2I[5];
		for (var i = 0; i < 5; i++) mips[i] = new Vector2I(Math.Max(1, size.X >> (i + 1)), Math.Max(1, size.Y >> (i + 1)));
		buffers.ClearContext(Ctx);
		Rid Make2(StringName n, Vector2I s)
		{
			buffers.CreateTexture(Ctx, n, fmt, usage, RenderingDevice.TextureSamples.Samples1, s, 1, 1, true, false);
			return buffers.GetTextureSlice(Ctx, n, 0, 0, 1, 1);
		}
		Rid h1 = Make2(H1, half), h2 = Make2(H2, half), q1 = Make2(Q1, quarter), q2 = Make2(Q2, quarter), bright = Make2(BrightTex, half);
		var b = new Rid[5];
		var t = new Rid[5];
		for (var i = 0; i < 5; i++)
		{
			b[i] = Make2(Mip[i], mips[i]);
			t[i] = Make2(Scratch[i], mips[i]);
		}
		// three's UnrealBloom-style soft bloom: a bright pass, then each mip blurred from the one
		// above (kernel 3, 5, 7, 9, 11 taps), mixed back by the radius 0.6.
		_bright = Make(_brightShader, _brightPipe, half, 4, Tex(0, color), Img(1, bright));
		_bloomBlurs.Clear();
		var src = bright;
		for (var i = 0; i < 5; i++)
		{
			_bloomBlurs.Add(BlurPass(src, t[i], mips[i], new Vector2(1f / mips[i].X, 0), Kernel[i] / 2f, Kernel[i]));
			_bloomBlurs.Add(BlurPass(t[i], b[i], mips[i], new Vector2(0, 1f / mips[i].Y), Kernel[i] / 2f, Kernel[i]));
			src = b[i];
		}
		_mix = Make(_mixShader, _mixPipe, size, 4, Img(0, color), Tex(1, b[0]), Tex(2, b[1]), Tex(3, b[2]), Tex(4, b[3]), Tex(5, b[4]));
		// Screen pixels at the web's 1440-wide reference: the blurs keep their look at any size.
		var k = size.X / 1440f;
		_tiltBlurs.Clear();
		// Soft: σ 3 screen pixels, at half resolution (σ 1.5 there).
		_tiltBlurs.Add(BlurPass(color, h1, half, new Vector2(1f / half.X, 0), 1.5f * k));
		_tiltBlurs.Add(BlurPass(h1, h2, half, new Vector2(0, 1f / half.Y), 1.5f * k));
		// Heavy: σ 9 screen pixels, at quarter resolution, from the soft one.
		_tiltBlurs.Add(BlurPass(h2, q1, quarter, new Vector2(1f / quarter.X, 0), 2.1f * k));
		_tiltBlurs.Add(BlurPass(q1, q2, quarter, new Vector2(0, 1f / quarter.Y), 2.1f * k));
		_grade = Make(_gradeShader, _gradePipe, size, 12, Img(0, color), Tex(1, h2), Tex(2, q2));
	}

	public override void _RenderCallback(int effectCallbackType, RenderData renderData)
	{
		if (_rd == null || !_gradePipe.IsValid) return;
		if (renderData.GetRenderSceneBuffers() is not RenderSceneBuffersRD buffers) return;
		var size = buffers.GetInternalSize();
		if (size.X == 0 || size.Y == 0 || buffers.GetViewCount() != 1) return;
		var color = buffers.GetColorLayer(0);
		if (size != _size || color != _color || buffers.GetInstanceId() != _buffersId || _grade == null)
		{
			Build(buffers, size, color);
			(_size, _color, _buffersId) = (size, color, buffers.GetInstanceId());
		}
		if (Bloom && BloomStrength > 0)
		{
			Fill(_bright!, _bright!.Size.X, _bright.Size.Y, BloomThreshold + Close * 0.2f, 0);
			Dispatch(_bright!);
			foreach (var p in _bloomBlurs) Dispatch(p);
			Fill(_mix!, size.X, size.Y, BloomStrength * (1 - Close * 0.7f), 0.6f);
			Dispatch(_mix!);
		}
		foreach (var p in _tiltBlurs) Dispatch(p);
		Fill(_grade!, size.X, size.Y, Tilt, TiltBand, FocusY, Vibrance, Contrast, Warmth, Vignette, Exposure, 0, 0);
		Dispatch(_grade!);
	}
}
