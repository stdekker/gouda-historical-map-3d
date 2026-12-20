const software = /swiftshader|llvmpipe|softpipe|swrast|software|basic render|warp\b|lavapipe|^webgl|^unknown/i;
const phone = /mali|adreno|apple gpu|powervr|xclipse/i;

/**
 * Per-device budget. Phone GPUs get fewer cloud steps, a smaller shadow map,
 * at most 1.5 device pixels per CSS pixel and a shadow pass every other frame,
 * which leaves room for the environment light, fog and night glow.
 */
export function skyQuality(adapter) {
  const cpu = software.test(adapter);
  const mobile = !cpu && phone.test(adapter || '');
  const lite = !adapter || cpu || mobile;
  return {
    steps: lite ? 8 : 16,
    shadowSize: cpu ? 1024 : mobile ? 2048 : 4096,
    pixelRatio: cpu || mobile ? 1.5 : 2,
    shadowEvery: mobile ? 2 : 1,
  };
}

// Browser privacy settings can hide the adapter. Keep manual opt-in available.
export function realismEnabled(adapter, saved, supported) {
  if (!supported) return false;
  if (saved === 'on' || saved === 'off') return saved === 'on';
  return !!adapter && !software.test(adapter);
}
