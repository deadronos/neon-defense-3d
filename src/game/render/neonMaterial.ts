import * as THREE from 'three';

/**
 * Shared defaults for the cheap neon instanced material. The shader performs
 * only a baked directional shade and a view-dependent rim/fresnel term, so no
 * scene lights or per-entity light objects are required.
 */
export const NEON_MATERIAL_DEFAULTS = {
  rimStrength: 0.65,
  rimPower: 2.2,
  keyStrength: 0.8,
  keyPower: 2,
  keyDirection: [0.35, 0.85, 0.4] as const,
  opacity: 1,
  groundDiscOpacity: 0.55,
} as const;

export interface NeonMaterialOptions {
  /** Constant tint multiplied with vertex and per-instance colors. */
  baseColor?: THREE.ColorRepresentation;
  /** Multiply the geometry `color` attribute when the geometry provides one. */
  vertexColors?: boolean;
  transparent?: boolean;
  opacity?: number;
  blending?: THREE.Blending;
  depthWrite?: boolean;
  depthTest?: boolean;
  side?: THREE.Side;
  /** Strength of the view-dependent rim/fresnel highlight. */
  rimStrength?: number;
  /** Exponent controlling how tightly the rim hugs silhouettes. */
  rimPower?: number;
  /** Baked top/key shade range; `0` keeps the body color flat. */
  keyStrength?: number;
  /** Exponent sharpening the baked key curve so shaded facets stay visible in HDR. */
  keyPower?: number;
  /** World-space direction for the baked shade term. */
  keyDirection?: readonly [number, number, number];
}

export const neonVertexShader = /* glsl */ `
  varying vec3 vNeonColor;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPosition;

  void main() {
    vec3 baseColor = vec3(1.0);
    #ifdef USE_COLOR
      baseColor *= color;
    #endif
    #ifdef USE_INSTANCING_COLOR
      baseColor *= instanceColor;
    #endif
    vNeonColor = baseColor;

    vec4 localPosition = vec4(position, 1.0);
    vec3 localNormal = normal;
    #ifdef USE_INSTANCING
      localPosition = instanceMatrix * localPosition;
      localNormal = mat3(instanceMatrix) * normal;
    #endif

    vec4 worldPosition = modelMatrix * localPosition;
    vWorldPosition = worldPosition.xyz;
    vWorldNormal = mat3(modelMatrix) * localNormal;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

export const neonFragmentShader = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform float uRimStrength;
  uniform float uRimPower;
  uniform float uKeyStrength;
  uniform float uKeyPower;
  uniform vec3 uKeyDirection;
  uniform float uOpacity;

  varying vec3 vNeonColor;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPosition;

  void main() {
    vec3 normal = normalize(vWorldNormal);
    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    float fresnel = pow(clamp(1.0 - abs(dot(normal, viewDirection)), 0.0, 1.0), uRimPower);
    float key = clamp(dot(normal, normalize(uKeyDirection)), 0.0, 1.0);
    float keyCurve = pow(key, uKeyPower);
    float shade = 1.0 - uKeyStrength + uKeyStrength * keyCurve;

    vec3 baseColor = vNeonColor * uBaseColor;
    vec3 finalColor = baseColor * shade + baseColor * fresnel * uRimStrength;
    gl_FragColor = vec4(finalColor, uOpacity);
    #include <colorspace_fragment>
  }
`;

/** Creates a cheap, light-free neon material that works with `ensureInstanceColor`. */
export const createNeonMaterial = (options: NeonMaterialOptions = {}): THREE.ShaderMaterial => {
  const opacity = options.opacity ?? NEON_MATERIAL_DEFAULTS.opacity;
  const keyDirection = options.keyDirection ?? NEON_MATERIAL_DEFAULTS.keyDirection;
  const direction = new THREE.Vector3(
    keyDirection[0],
    keyDirection[1],
    keyDirection[2],
  ).normalize();

  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: new THREE.Color(options.baseColor ?? '#ffffff') },
      uRimStrength: { value: options.rimStrength ?? NEON_MATERIAL_DEFAULTS.rimStrength },
      uRimPower: { value: options.rimPower ?? NEON_MATERIAL_DEFAULTS.rimPower },
      uKeyStrength: { value: options.keyStrength ?? NEON_MATERIAL_DEFAULTS.keyStrength },
      uKeyPower: { value: options.keyPower ?? NEON_MATERIAL_DEFAULTS.keyPower },
      uKeyDirection: { value: direction },
      uOpacity: { value: opacity },
    },
    vertexShader: neonVertexShader,
    fragmentShader: neonFragmentShader,
    vertexColors: options.vertexColors ?? true,
    transparent: options.transparent ?? opacity < 1,
    opacity,
    blending: options.blending ?? THREE.NormalBlending,
    depthWrite: options.depthWrite ?? true,
    depthTest: options.depthTest ?? true,
    side: options.side ?? THREE.FrontSide,
    toneMapped: false,
  });
};

export const groundDiscVertexShader = /* glsl */ `
  varying vec3 vDiscColor;
  varying vec2 vUv;

  void main() {
    vec3 baseColor = vec3(1.0);
    #ifdef USE_COLOR
      baseColor *= color;
    #endif
    #ifdef USE_INSTANCING_COLOR
      baseColor *= instanceColor;
    #endif
    vDiscColor = baseColor;
    vUv = uv;

    vec4 localPosition = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      localPosition = instanceMatrix * localPosition;
    #endif
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * localPosition;
  }
`;

export const groundDiscFragmentShader = /* glsl */ `
  uniform float uOpacity;

  varying vec3 vDiscColor;
  varying vec2 vUv;

  void main() {
    float radial = length(vUv - vec2(0.5)) * 2.0;
    float falloff = 1.0 - smoothstep(0.12, 1.0, radial);
    float alpha = uOpacity * falloff * falloff;
    if (alpha <= 0.001) discard;
    gl_FragColor = vec4(vDiscColor * falloff, alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * Soft additive ground glow used under enemies and towers. Radial falloff
 * avoids the hard edge a plain circled quad would show while staying cheap.
 */
export const createGroundDiscMaterial = (
  opacity: number = NEON_MATERIAL_DEFAULTS.groundDiscOpacity,
): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: opacity },
    },
    vertexShader: groundDiscVertexShader,
    fragmentShader: groundDiscFragmentShader,
    vertexColors: true,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
