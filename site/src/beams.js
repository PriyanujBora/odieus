/*
 * The hero light: diagonal ribbons of warm light that grow into place, drift
 * slowly and dissolve into grain at their edges. One full-screen shader on a
 * three.js plane; the page works the same without it.
 *
 * Built into site/beams.js by `npm run site:build`.
 */
import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer } from 'three';

const vertexShader = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform vec2 uRes;
  uniform float uTime;
  uniform float uReveal;
  uniform vec2 uPointer;

  // Ribbons across the light: position across, half width, start, end, brightness.
  const int COUNT = 11;
  const float X[COUNT] = float[COUNT](-0.44, -0.23, -0.02, 0.17, 0.34, 0.53, -0.72, -0.6, 0.7, 0.82, 0.93);
  const float W[COUNT] = float[COUNT](0.05, 0.095, 0.15, 0.07, 0.125, 0.06, 0.005, 0.004, 0.005, 0.004, 0.006);
  const float A0[COUNT] = float[COUNT](-0.62, -0.36, -0.58, -0.22, -0.78, -0.32, -1.3, -1.1, -1.2, -1.3, -1.0);
  const float A1[COUNT] = float[COUNT](0.14, 0.46, 0.34, 0.72, 0.06, 0.56, 0.9, 1.2, 1.1, 0.8, 1.3);
  const float B[COUNT] = float[COUNT](0.7, 0.95, 1.0, 0.9, 1.0, 0.75, 0.3, 0.22, 0.28, 0.22, 0.2);

  const vec3 AMBER = vec3(1.0, 0.74, 0.42);
  const vec3 ORANGE = vec3(1.0, 0.43, 0.12);
  const vec3 RUST = vec3(0.42, 0.09, 0.03);
  const vec3 RIM = vec3(0.16, 0.2, 0.52);

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = p * 2.03 + 17.0;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    uv += uPointer * 0.035;
    // Light falls from the top left to the bottom right.
    vec2 along = normalize(vec2(1.0, -1.0));
    vec2 across = vec2(-along.y, along.x);
    vec2 q = vec2(dot(uv, across), dot(uv, along));
    float t = uTime;

    float ragged = fbm(vec2(q.x * 5.0, q.y * 1.5 - t * 0.05)) - 0.5;
    float fine = fbm(vec2(q.x * 16.0, q.y * 3.0 + t * 0.08));

    vec3 col = vec3(0.0);
    float light = 0.0;
    for (int i = 0; i < COUNT; i++) {
      float fi = float(i);
      float w = W[i];
      float d = q.x - X[i] + 0.035 * sin(q.y * 1.4 + fi * 2.7 + t * 0.12);
      float body = smoothstep(w, w * 0.82, abs(d));
      // Each ribbon grows from its start toward its end as the page opens.
      float breathe = 0.06 * sin(t * 0.13 + fi * 1.9);
      float a0 = A0[i] + breathe;
      float a1 = mix(a0, A1[i] + breathe, uReveal);
      float edge = ragged * 0.55 + (fine - 0.5) * 0.18;
      float ends = smoothstep(a0, a0 + 0.42, q.y + edge) * smoothstep(a1, a1 - 0.42, q.y - edge);
      float shade = 0.35 + 0.65 * pow(smoothstep(-w, w, d), 0.8);
      float k = body * ends * B[i];
      light = max(light, k * shade);
      // A cool rim on the shadow side, as stage light does.
      float rim = smoothstep(w * 1.25, w * 0.75, abs(d)) * (1.0 - smoothstep(w * 0.75, w * 0.3, abs(d))) * step(d, 0.0);
      col += RIM * rim * ends * B[i] * 0.55;
    }

    // Grain: dim light breaks into specks, as on film.
    float g = hash(gl_FragCoord.xy + fract(t * 7.0) * 311.0);
    float specks = step(g, light * 1.25);
    light *= mix(1.0, specks, smoothstep(0.42, 0.04, light));
    light = clamp(light, 0.0, 1.0);

    vec3 c = mix(RUST, ORANGE, smoothstep(0.0, 0.5, light));
    c = mix(c, AMBER, smoothstep(0.55, 0.98, light));
    col += c * light;
    col += (hash(gl_FragCoord.yx + t) - 0.5) * 0.025;

    gl_FragColor = vec4(col * uReveal, 1.0);
  }
`;

/** `time` picks the moment a still frame shows, so each still canvas differs. */
export function startBeams(canvas, { still = false, time = 12 } = {}) {
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  renderer.setClearColor(0x000000, 1);
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = {
    uRes: { value: new Vector2() },
    uTime: { value: 0 },
    uReveal: { value: still ? 1 : 0 },
    uPointer: { value: new Vector2() },
  };
  scene.add(new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false })));

  // The light is soft, so drawing it at up to 1.25 device pixels per CSS pixel is plenty.
  const resize = () => {
    const ratio = Math.min(devicePixelRatio, 1.25);
    renderer.setPixelRatio(ratio);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    uniforms.uRes.value.set(canvas.clientWidth * ratio, canvas.clientHeight * ratio);
  };
  resize();
  new ResizeObserver(() => {
    resize();
    if (still) draw();
  }).observe(canvas);

  const target = new Vector2();
  if (!still) {
    addEventListener(
      'pointermove',
      (e) => target.set((e.clientX / innerWidth - 0.5) * 2, -(e.clientY / innerHeight - 0.5) * 2),
      { passive: true },
    );
  }

  const draw = () => renderer.render(scene, camera);
  if (still) {
    uniforms.uTime.value = time;
    draw();
    return { setVisible() {} };
  }

  const start = performance.now();
  let visible = true;
  let frame = 0;
  const tick = (now) => {
    frame = 0;
    const s = (now - start) / 1000;
    uniforms.uTime.value = 12 + s;
    // Ease out over 1.8 s.
    uniforms.uReveal.value = 1 - Math.pow(1 - Math.min(s / 1.8, 1), 3);
    uniforms.uPointer.value.lerp(target, 0.04);
    draw();
    if (visible && !document.hidden) frame = requestAnimationFrame(tick);
  };
  const resume = () => {
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', resume);
  resume();

  return {
    setVisible(v) {
      visible = v;
      resume();
    },
  };
}
