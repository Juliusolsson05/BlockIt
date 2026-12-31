import { cpSync } from 'node:fs';
import esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['background', 'content', 'offscreen', 'popup'].map((name) => `src/${name}.js`),
  outdir: 'extension', bundle: true, format: 'esm', target: 'chrome137', logLevel: 'warning',
  // Keeps the 18 MB runtime as a separate file instead of text inside the script.
  conditions: ['onnxruntime-web-use-extern-wasm'],
});
// Extensions may not load code from the web, so the runtime ships inside.
for (const type of ['mjs', 'wasm']) {
  const file = `ort-wasm-simd-threaded.jspi.${type}`;
  cpSync(`node_modules/onnxruntime-web/dist/${file}`, `extension/ort/${file}`);
}
