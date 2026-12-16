// A `.wgsl` module is its file's TEXT: plugin-build inlines each one into the renderer bundle as a
// string (`@vibefield/plugin-build`'s `wgsl()`), and the pack's vitest config loads them the same way. The comment
// pad is the one object in the pack with WGSL of its own, so the declaration lies beside its shaders (shaders.ts names
// it, for any program that compiles them).
declare module "*.wgsl" {
  const text: string;
  export default text;
}
