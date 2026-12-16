const software = /swiftshader|llvmpipe|softpipe|swrast|software|basic render|warp\b|lavapipe|^webgl|^unknown/i;

export function skyQuality(adapter) {
  const cpu = software.test(adapter);
  const lite = !adapter || cpu || /mali|adreno|apple gpu/i.test(adapter);
  return { steps: lite ? 8 : 16, shadowSize: cpu ? 1024 : 4096 };
}

// Browser privacy settings can hide the adapter. Keep manual opt-in available.
export function realismEnabled(adapter, saved, supported) {
  if (!supported) return false;
  if (saved === 'on' || saved === 'off') return saved === 'on';
  return !!adapter && !software.test(adapter);
}
