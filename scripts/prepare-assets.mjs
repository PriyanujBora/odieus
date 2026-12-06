// Puts the on-device search model into public/models, so it ships inside the
// extension and nothing is loaded from the network at runtime. It is downloaded
// once from a pinned Hugging Face revision and checked against SHA-256 hashes.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = join(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

// Embedding model, pinned. (The ONNX runtime is bundled by Vite from node_modules.)
const MODEL = 'Xenova/all-MiniLM-L6-v2';
const REVISION = '751bff37182d3f1213fa05d7196b954e230abad9';
const FILES = {
  'config.json': '7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7',
  'special_tokens_map.json': 'b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3',
  'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  'tokenizer_config.json': '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  'onnx/model_quantized.onnx': 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
};
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const modelOut = join(root, 'public', 'models', MODEL);
for (const [file, hash] of Object.entries(FILES)) {
  const dest = join(modelOut, file);
  if (existsSync(dest) && sha256(readFileSync(dest)) === hash) continue;
  const url = `https://huggingface.co/${MODEL}/resolve/${REVISION}/${file}`;
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== hash) throw new Error(`${file}: checksum mismatch, refusing to use it`);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, buf);
}
console.log('Search model assets ready.');
