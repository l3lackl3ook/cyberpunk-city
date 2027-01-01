const CLOTH = 11;
const clamp = (v) => Math.min(1, Math.max(0, v));

/** A full weight moves this far, in metres, for one unit of wind. */
export const GIVE = 0.5;

/** How far each piece of cloth may move, by where it hangs: metres of travel for a point of the model. */
const HANGS = {
  lantern: (x, y) => 0.3 * clamp(-y),
  laundry: (x, y, z, cloth) => (cloth ? 0.26 * clamp((0.13 - y) / 0.74) ** 1.3 : 0),
  awning: (x, y, z, cloth) => (cloth && z > 1.7 ? 0.085 * clamp(-y / 0.31) : 0),
  stall: (x, y, z, cloth) => (cloth && z > 1.02 ? 0.075 * clamp((2.2 - y) / 0.24) : 0),
  cart: (x, y, z, cloth) => (cloth && y > 2.1 && z > 0.75 ? 0.08 * clamp((2.4 - y) / 0.25) : 0),
  parasol: (x, y, z, cloth) => (cloth ? 0.05 * clamp((Math.hypot(x, z) - 0.9) / 0.65) : 0),
  gate: (x, y, z, cloth) => (cloth ? 0.08 * clamp((4.78 - y) / 0.22) : 0),
  tuktuk: (x, y, z, cloth) => (cloth ? 0.03 * clamp((2.17 - y) / 0.24) : 0),
};

/** One byte a vertex: how much the wind can do with it. */
export function softness(name, m) {
  const S = new Uint8Array(m.n);
  const hang = HANGS[name.split('_')[0]];
  if (hang) for (let i = 0; i < m.n; i++) S[i] = Math.round(255 * clamp(hang(m.P[i * 3], m.P[i * 3 + 1], m.P[i * 3 + 2], m.L[i * 2] === CLOTH) / GIVE));
  return S;
}

/** The ribbons on the prow come off the boat's own mesh, so that they can turn about the knot they hang from. */
export const KNOT = [0.04, 2.03, 4.2];
export function untie(ship) {
  const { P, L, I } = ship;
  const body = [];
  const loose = [];
  const ribbon = (i) => L[i * 2] === CLOTH && P[i * 3 + 2] > 3.9 && P[i * 3 + 1] > 0.6 && P[i * 3 + 1] < 2.1;
  for (let t = 0; t < I.length; t += 3) (ribbon(I[t]) && ribbon(I[t + 1]) && ribbon(I[t + 2]) ? loose : body).push(I[t], I[t + 1], I[t + 2]);
  const Q = P.map((v, i) => v - KNOT[i % 3]);
  return { ship: { ...ship, I: Uint32Array.from(body) }, ribbon: { ...ship, P: Q, I: Uint32Array.from(loose), lights: [], solids: [] } };
}

/** The wind in the shader: four springs shared by all cloth, the boat's downwash, and a flutter along the hems. */
export const BLOWN = /* glsl */`
#include <begin_vertex>
if (meta.z > 0.5) {
  #ifdef USE_INSTANCING
  mat4 put_ = modelMatrix * instanceMatrix;
  #else
  mat4 put_ = modelMatrix;
  #endif
  vec3 at_ = (put_ * vec4(position, 1.0)).xyz;
  float soft_ = meta.z * ${(GIVE / 255).toFixed(6)};
  int pick_ = int(fract(dot(put_[3].xz, vec2(0.371, 0.733))) * 4.0);
  float push_ = uSway[pick_] + 0.16 * uSway.x * sin(uTime * 7.3 + at_.x * 3.7 + at_.z * 2.9 + at_.y * 5.0);
  vec3 air_ = vec3(-0.857, 0.0, 0.514) * push_;
  vec2 off_ = at_.xz - uWash.xz;
  float far_ = max(length(off_), 0.6);
  air_.xz += off_ / far_ * uWash.w * max(0.0, 1.0 - far_ / 13.0) * max(0.0, 1.0 - max(0.0, uWash.y - at_.y) / 16.0) * (1.7 + 0.6 * sin(uTime * 21.0 + at_.x * 5.0 + at_.z * 4.0));
  float l_ = length(air_);
  air_ *= soft_ * min(1.0, 1.9 / max(l_, 0.001));
  air_.y += soft_ * 0.22 * min(l_ * l_, 2.6);
  transformed += transpose(mat3(put_)) * air_;
}`;
