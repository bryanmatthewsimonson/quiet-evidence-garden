import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Build-time resources only: no user data and no external CDN at runtime.
const require = createRequire(import.meta.url);
const out = "public/ocr";
mkdirSync(out, { recursive: true });
const tesseract = dirname(require.resolve("tesseract.js/package.json"));
const core = dirname(require.resolve("tesseract.js-core/package.json"));
const english = dirname(require.resolve("@tesseract.js-data/eng/package.json"));
copyFileSync(join(tesseract, "dist/worker.min.js"), `${out}/worker.min.js`);
for (const name of ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]) {
  copyFileSync(join(core, name), join(out, name));
}
copyFileSync(join(english, "4.0.0_best_int/eng.traineddata.gz"), `${out}/eng.traineddata.gz`);
mkdirSync("public/licenses", { recursive: true });
copyFileSync("node_modules/@vitrified/typescript-opentimestamps/LICENSE", "public/licenses/typescript-opentimestamps-LGPL.txt");
copyFileSync(join(tesseract, "LICENSE.md"), "public/licenses/tesseract-Apache-2.0.txt");
copyFileSync(join(core, "LICENSE"), "public/licenses/tesseract-core-license.txt");
copyFileSync(join(tesseract, "dist/worker.min.js.LICENSE.txt"), "public/licenses/ocr-worker-notices.txt");
for (const font of ["newsreader", "ibm-plex-sans", "ibm-plex-mono"]) {
  const folder = dirname(require.resolve(`@fontsource/${font}/package.json`));
  copyFileSync(join(folder, "LICENSE"), `public/licenses/${font}-OFL.txt`);
}
// On-device transcription engine (speech model weights are fetched once and cached by the browser).
mkdirSync("public/asr", { recursive: true });
const ort = "node_modules/onnxruntime-web";
for (const name of ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"]) {
  copyFileSync(join(ort, "dist", name), join("public/asr", name));
}
const hf = "node_modules/@huggingface/transformers";
copyFileSync(join(hf, "LICENSE"), "public/licenses/transformers-js-Apache-2.0.txt");
