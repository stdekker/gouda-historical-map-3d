// Browser privacy settings can hide the adapter. Keep manual opt-in available.
export function realismEnabled(adapter, saved, supported) {
  if (!supported) return false;
  if (saved === 'on' || saved === 'off') return saved === 'on';
  return !!adapter && !/swiftshader|llvmpipe|softpipe|swrast|software|basic render|warp\b|lavapipe|^webgl|^unknown/i.test(adapter);
}
