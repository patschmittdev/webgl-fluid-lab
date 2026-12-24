const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 uv;
out vec4 outputColor;
`;

export const KERR_SHADERS = {
  kerr: `${header}
uniform sampler2D dyeField;
uniform sampler2D obstacleField;
uniform bool hasSolids;
uniform float holeAspect;
uniform vec3 hole;
uniform float kerrSpin;
uniform float kerrHorizon;
uniform float kerrIsco;
uniform float diskDensity;
uniform float diskTurbulence;
uniform float doppler;
uniform float diskTemp;
uniform float lensing;
uniform float tilt;
uniform float holeTime;
uniform float holeFlare;
uniform float holeSteps;

const float MASS = 1.0;
const float OUTER = 14.0;
const float DISTANCE = 38.0;
const float FOV = 0.42;
const float FLUID_SPAN = 0.46;
const int MAX_STEPS = 160;

float hash13(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(cell);
  float n100 = hash13(cell + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(cell + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(cell + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(cell + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(cell + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(cell + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(cell + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
}

float fbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int octave = 0; octave < 4; octave += 1) {
    sum += amp * noise3(p);
    p = p * 2.07 + vec3(1.7, 9.2, 3.1);
    amp *= 0.5;
  }
  return sum;
}

vec3 blackbody(float heat) {
  float t = clamp(heat, 0.0, 1.6);
  vec3 cool = vec3(0.95, 0.22, 0.04);
  vec3 warm = vec3(1.25, 0.62, 0.18);
  vec3 hot = vec3(1.15, 1.02, 0.78);
  vec3 blue = vec3(0.72, 0.86, 1.25);
  vec3 color = mix(cool, warm, smoothstep(0.0, 0.45, t));
  color = mix(color, hot, smoothstep(0.4, 0.9, t));
  return mix(color, blue, smoothstep(0.95, 1.45, t));
}

vec3 starfield(vec3 direction) {
  vec3 sky = mix(vec3(0.002, 0.003, 0.008), vec3(0.006, 0.007, 0.014), direction.y * 0.5 + 0.5);
  vec3 scaled = direction * 220.0;
  vec3 cell = floor(scaled);
  vec3 local = fract(scaled) - 0.5;
  float pick = hash13(cell);
  if (pick > 0.994) {
    float glow = pow(hash13(cell + 19.0), 10.0);
    float spot = exp(-18.0 * dot(local, local));
    sky += vec3(0.75, 0.82, 1.0) * glow * spot * 1.8;
  }
  float band = exp(-18.0 * direction.y * direction.y) * (0.04 + 0.08 * fbm(direction * 6.0));
  return sky + vec3(0.18, 0.12, 0.08) * band;
}

vec2 diskToFluid(vec3 pos) {
  float scale = FLUID_SPAN / OUTER;
  return vec2(hole.x + pos.x * scale / holeAspect, hole.y + pos.z * scale);
}

vec3 photonAccel(vec3 pos, vec3 vel) {
  float r2 = max(dot(pos, pos), 0.0001);
  float r = sqrt(r2);
  vec3 angular = cross(pos, vel);
  float rs = 2.0 * MASS;
  vec3 pull = -1.5 * lensing * rs * dot(angular, angular) * pos / (r2 * r2 * r);
  float omega = 2.0 * kerrSpin * MASS * lensing / max(r2 * r, 0.0001);
  pull += 2.0 * cross(vec3(0.0, omega, 0.0), vel);
  return pull;
}

void advance(inout vec3 pos, inout vec3 vel, float h) {
  vec3 a1 = photonAccel(pos, vel);
  vec3 p2 = pos + vel * (0.5 * h);
  vec3 v2 = vel + a1 * (0.5 * h);
  vec3 a2 = photonAccel(p2, v2);
  vec3 p3 = pos + v2 * (0.5 * h);
  vec3 v3 = vel + a2 * (0.5 * h);
  vec3 a3 = photonAccel(p3, v3);
  vec3 p4 = pos + v3 * h;
  vec3 v4 = vel + a3 * h;
  vec3 a4 = photonAccel(p4, v4);
  pos += (vel + 2.0 * v2 + 2.0 * v3 + v4) * (h / 6.0);
  vel += (a1 + 2.0 * a2 + 2.0 * a3 + a4) * (h / 6.0);
  vel = normalize(vel);
}

float diskCoverage(vec3 pos, float radius) {
  float inner = max(kerrIsco, kerrHorizon + 0.15);
  float radial = smoothstep(inner, inner + 0.55, radius) * (1.0 - smoothstep(OUTER * 0.72, OUTER, radius));
  float thickness = 0.24 + 0.08 * diskDensity;
  float height = exp(-0.5 * (pos.y * pos.y) / (thickness * thickness));
  return radial * height;
}

vec3 shadeDisk(vec3 pos, vec3 rayDir, float radius, float travel) {
  float inner = max(kerrIsco, kerrHorizon + 0.15);
  float angle = atan(pos.z, pos.x);
  float swirl = angle - holeTime * (0.55 / pow(max(radius, inner), 1.5) + 0.12 * kerrSpin);
  vec3 noisePos = vec3(cos(swirl), pos.y * 3.0, sin(swirl)) * (1.6 + 0.18 * radius);
  float turbulence = mix(1.0, 0.35 + 1.3 * fbm(noisePos + holeTime * 0.07), diskTurbulence);
  vec2 fluid = diskToFluid(pos);
  float painted = 0.0;
  if (fluid.x > 0.0 && fluid.x < 1.0 && fluid.y > 0.0 && fluid.y < 1.0) {
    vec3 dye = max(texture(dyeField, fluid).rgb, vec3(0.0));
    painted = max(dye.r, max(dye.g, dye.b));
    if (hasSolids && texture(obstacleField, clamp(fluid, vec2(0.0), vec2(1.0))).r > 0.5) {
      turbulence *= 0.12;
    }
  }
  float density = diskCoverage(pos, radius) * diskDensity * turbulence * (1.0 + 1.8 * painted);
  if (density < 0.001) {
    return vec3(0.0);
  }
  float omega = 1.0 / (pow(radius, 1.5) + kerrSpin);
  vec3 orbit = omega * vec3(pos.z, 0.0, -pos.x);
  float speed = clamp(length(orbit), 0.0, 0.72);
  vec3 heading = speed > 0.0001 ? orbit / max(length(orbit), 0.0001) : vec3(0.0);
  vec3 toObserver = -normalize(rayDir);
  float los = clamp(dot(heading, toObserver) * speed, -0.78, 0.78);
  float gamma = inversesqrt(max(0.08, 1.0 - speed * speed));
  float dopplerShift = 1.0 / max(0.18, gamma * (1.0 - los));
  float gravity = sqrt(max(0.04, 1.0 - 2.0 * MASS / max(radius, kerrHorizon + 0.05)));
  float shift = mix(1.0, dopplerShift * gravity, doppler);
  float heat = diskTemp * pow(inner / max(radius, inner), 0.75) * shift;
  float beaming = mix(1.0, pow(max(shift, 0.05), 3.0), doppler);
  float fade = exp(-travel * 0.01);
  return blackbody(heat) * density * beaming * fade * (0.58 + 0.32 * holeFlare);
}

void cameraBasis(out vec3 eye, out vec3 forward, out vec3 right, out vec3 up) {
  float elevation = clamp(tilt, 4.0, 80.0) * 0.01745329252;
  eye = vec3(0.0, DISTANCE * sin(elevation), DISTANCE * cos(elevation));
  forward = normalize(-eye);
  vec3 worldUp = abs(forward.y) > 0.98 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  right = normalize(cross(forward, worldUp));
  up = cross(right, forward);
}

void main() {
  vec3 eye;
  vec3 forward;
  vec3 right;
  vec3 up;
  cameraBasis(eye, forward, right, up);
  vec2 screen = vec2((uv.x - 0.5) * holeAspect, uv.y - 0.5);
  vec3 pos = eye;
  vec3 vel = normalize(forward + (screen.x * right + screen.y * up) * FOV * 2.0);
  vec3 light = vec3(0.0);
  float transmittance = 1.0;
  float travel = 0.0;
  int steps = int(clamp(holeSteps, 24.0, float(MAX_STEPS)));
  bool captured = false;
  for (int i = 0; i < MAX_STEPS; i += 1) {
    if (i >= steps) {
      break;
    }
    float radius = length(pos);
    if (radius <= kerrHorizon * 1.02) {
      captured = true;
      break;
    }
    if (radius > 42.0 && dot(pos, vel) > 0.0) {
      break;
    }
    float h = mix(0.04, 0.72, smoothstep(kerrHorizon, 20.0, radius));
    if (abs(pos.y) < 1.6 || radius < 9.0) {
      h = min(h, 0.07);
    }
    vec3 nextPos = pos;
    vec3 nextVel = vel;
    advance(nextPos, nextVel, h);
    vec3 mid = 0.5 * (pos + nextPos);
    if (pos.y * nextPos.y < 0.0) {
      float cross = pos.y / (pos.y - nextPos.y);
      mid = mix(pos, nextPos, clamp(cross, 0.0, 1.0));
    }
    vec3 emit = shadeDisk(mid, nextVel, length(mid.xz), travel);
    float absorb = clamp(max(emit.r, max(emit.g, emit.b)) * 0.55, 0.0, 0.92);
    light += emit * transmittance * h * 2.4;
    transmittance *= 1.0 - absorb * min(h * 3.0, 1.0);
    pos = nextPos;
    vel = nextVel;
    travel += h;
    if (transmittance < 0.02) {
      break;
    }
  }
  vec3 sky = captured ? vec3(0.0) : starfield(vel);
  float ring = captured ? 0.0 : smoothstep(0.0, 1.0, 1.0 - abs(length(cross(eye, vel)) - 5.2) * 0.08);
  light += sky * transmittance;
  light += vec3(1.0, 0.82, 0.55) * ring * 0.015 * transmittance;
  outputColor = vec4(light, 1.0);
}
`,

  kerrShow: `${header}
uniform sampler2D kerrImage;
uniform sampler2D bloomField;
uniform vec3 background;
uniform float bloomIntensity;
uniform bool useBloom;
uniform bool useTransparency;

vec3 tonemap(vec3 color) {
  vec3 mapped = (color * (2.51 * color + 0.03)) / (color * (2.43 * color + 0.59) + 0.14);
  return clamp(mapped, 0.0, 1.0);
}

void main() {
  vec3 hdr = max(texture(kerrImage, uv).rgb, vec3(0.0));
  if (useBloom) {
    hdr += texture(bloomField, uv).rgb * bloomIntensity;
  }
  vec3 color = tonemap(hdr * 0.92);
  float alpha = useTransparency ? clamp(max(color.r, max(color.g, color.b)), 0.0, 1.0) : 1.0;
  outputColor = vec4(mix(background, color, alpha), alpha);
}
`,
};
