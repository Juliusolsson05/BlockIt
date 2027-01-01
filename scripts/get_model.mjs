// Downloads the AI model (2.8 GB) into extension/models. Run again to continue.
import { execFileSync } from 'node:child_process';
import { existsSync, renameSync, statSync } from 'node:fs';
import { SIZES, pieces } from '../src/model-files.js';

const FROM = 'https://huggingface.co/onnx-community/Qwen3.5-4B-ONNX-OPT/resolve/main';
for (const name of Object.keys(SIZES)) {
  for (const { file, from, size } of pieces(name)) {
    const path = `extension/models/${file}`;
    if (existsSync(path) && statSync(path).size === size) continue;
    console.log(`${file} (${Math.ceil(size / 1e6)} MB)`);
    execFileSync('curl', ['-fL', '--retry', '5', '-r', `${from}-${from + size - 1}`, '-o', `${path}.part`, `${FROM}/${name.includes('onnx') ? 'onnx/' : ''}${name}`], { stdio: 'inherit' });
    if (statSync(`${path}.part`).size !== size) throw new Error(`${file} is not complete. Run this again.`);
    renameSync(`${path}.part`, path);
  }
}
console.log('The model is ready.');
