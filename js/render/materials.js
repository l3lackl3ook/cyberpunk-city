import { Color, Matrix4, MeshStandardMaterial, Vector2, Vector3, Vector4 } from '../../vendor/three/three.module.min.js';

const c = (hex) => new Color(hex);

/** One set of uniforms shared by every surface in the city. */
export const U = {
  uTime: { value: 0 },
  uField: { value: null },
  uFieldDir: { value: null },
  uFieldMin: { value: new Vector3() },
  uFieldInv: { value: new Vector3(1, 1, 1) },
  uNeon: { value: 1 },
  uWet: { value: 1 },
  uDawn: { value: 0 },
  uFogDensity: { value: 0.0125 },
  uFogFall: { value: 0.022 },
  uHazeLow: { value: c(0x2a4a6a) },
  uHazeHigh: { value: c(0x2b2458) },
  uSkyLight: { value: c(0x6f7fc4) },
  uGroundLight: { value: c(0x1c2036) },
  uKeyLight: { value: c(0x8ea4e6) },
  uKeyDir: { value: new Vector3(0.35, 0.86, 0.37).normalize() },
  uSpark: { value: new Vector4(0, -100, 0, 1) },
  uSparkColor: { value: new Color(0, 0, 0) },
  uSway: { value: new Vector4() },
  uWash: { value: new Vector4(0, -100, 0, 0) },
  uMirror: { value: null },
  uMirrorVP: { value: new Matrix4() },
  uMirrorOn: { value: 1 },
  uScreen: { value: new Vector2(1, 1) },
};

export const GLSL_WORLD = /* glsl */`
uniform float uTime, uNeon, uWet, uDawn, uFogDensity, uFogFall;
uniform highp sampler3D uField;
uniform highp sampler3D uFieldDir;
uniform vec3 uFieldMin, uFieldInv;
uniform vec3 uHazeLow, uHazeHigh, uSkyLight, uGroundLight, uKeyLight, uKeyDir;
uniform vec4 uSpark;
uniform vec3 uSparkColor;

vec3 fieldAt(vec3 p) { return texture(uField, (p - uFieldMin) * uFieldInv).rgb * uNeon; }

vec3 hazeColor(vec3 v) {
  float up = smoothstep(-0.04, 0.42, v.y);
  return mix(uHazeLow, uHazeHigh, up);
}

float hazeAmount(vec3 cam, vec3 v, float dist) {
  float s = v.y * uFogFall;
  float k = abs(s) < 1e-5 ? dist : (1.0 - exp(-dist * s)) / s;
  return 1.0 - exp(-uFogDensity * exp(-max(cam.y, 0.0) * uFogFall) * k);
}

vec3 haze(vec3 color, vec3 p, vec3 cam) {
  vec3 d = p - cam;
  float dist = length(d);
  vec3 v = d / max(dist, 1e-4);
  return mix(color, hazeColor(v), clamp(hazeAmount(cam, v, dist), 0.0, 1.0));
}
`;

const LIGHTING = /* glsl */`
{
  vec3 nW = inverseTransformDirection(normal, viewMatrix);
  vec3 q = (vWorld + nW * 0.95 - uFieldMin) * uFieldInv;
  vec3 neon = texture(uField, q).rgb * uNeon;
  vec4 nd = texture(uFieldDir, q);
  vec3 L = normalize(nd.xyz * 2.0 - 1.0 + 1e-4);
  float along = dot(nW, L);
  float lit = mix(0.72, clamp(along * 0.62 + 0.38, 0.0, 1.0) * 1.25, nd.a);
  float hemi = nW.y * 0.5 + 0.5;
  vec3 sky = mix(uGroundLight, uSkyLight, hemi);
  float key = max(dot(nW, uKeyDir), 0.0);
  vec3 sparkVec = uSpark.xyz - vWorld;
  float sparkD = length(sparkVec);
  vec3 sparkL = sparkVec / max(sparkD, 1e-3);
  vec3 spark = uSparkColor * pow(clamp(1.0 - sparkD / uSpark.w, 0.0, 1.0), 2.0);
  vec3 flat_ = BRDF_Lambert(material.diffuseColor) * PI;
  reflectedLight.indirectDiffuse += flat_ * (neon * lit + sky + uKeyLight * key + spark * (dot(nW, sparkL) * 0.5 + 0.5)) * FIELD_AO;
  vec3 vL = normalize((viewMatrix * vec4(L, 0.0)).xyz);
  float spec = saturate(dot(geometryNormal, vL)) * nd.a;
  reflectedLight.directSpecular += neon * spec * 2.2 * BRDF_GGX(vL, geometryViewDir, geometryNormal, material) * FIELD_AO;
  vec3 kL = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
  reflectedLight.directSpecular += uKeyLight * saturate(dot(geometryNormal, kL)) * 1.6 * BRDF_GGX(kL, geometryViewDir, geometryNormal, material) * FIELD_AO;
#ifdef RIM
  float edge = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0);
  reflectedLight.indirectSpecular += (neon * 0.55 + sky * 1.6) * edge * RIM * (0.35 + 0.65 * hemi);
#endif
}
`;

/** Teach a standard material about the light field, the haze and the rain. */
export function inhabit(mat, { ao = '1.0', rim = 0, wet = 0, vertex = '', move = '', fragment = {}, uniforms = {}, key = '' } = {}) {
  if (mat.userData.inhabited) return mat;
  mat.userData.inhabited = true;
  if (rim) mat.defines = { ...mat.defines, RIM: rim.toFixed(2) };
  mat.fog = false;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${vertex.split('//--')[0]}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 world_ = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        world_ = instanceMatrix * world_;
        #endif
        vWorld = (modelMatrix * world_).xyz;
        ${vertex.split('//--')[1] || ''}`);
    if (move) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', move);
    let f = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\n${GLSL_WORLD}\n${fragment.head || ''}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${LIGHTING.replaceAll('FIELD_AO', `(${ao})`)}`)
      .replace('#include <opaque_fragment>', `${fragment.light || ''}\n#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vWorld, cameraPosition);`)
      .replace('#include <tonemapping_fragment>', '')
      .replace('#include <colorspace_fragment>', '')
      .replace('#include <fog_fragment>', '');
    if (wet) {
      f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float soak_ = uWet * ${wet.toFixed(2)};
        roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, soak_);
        diffuseColor.rgb *= 1.0 - 0.28 * soak_;`);
    }
    for (const [mark, code] of Object.entries(fragment.at || {})) f = f.replace(`#include <${mark}>`, code);
    s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `inhabit|${ao}|${rim}|${wet}|${key}`;
  return mat;
}

export const standard = (props, how) => inhabit(new MeshStandardMaterial(props), how);
