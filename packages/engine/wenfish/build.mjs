// 将 wenfish.ts 转换为可读、不压缩、保留全部中文注释的单文件 wenfish.js。
// 优先使用 Node.js 22.6+/24 内置的 stripTypeScriptTypes（零外部依赖）；
// 若未来在旧版 Node 中运行，则尝试回退到已安装的 esbuild。
// 用法：node wenFish/build.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as nodeModule from 'node:module';

const dir = path.dirname(fileURLToPath(import.meta.url));
const input = path.join(dir, 'wenfish.ts');
const output = path.join(dir, 'wenfish.js');

const source = readFileSync(input, 'utf8');
let js;

if (typeof nodeModule.stripTypeScriptTypes === 'function') {
  js = nodeModule.stripTypeScriptTypes(source, {
    mode: 'strip',
    sourceMap: false,
  });
} else {
  const { transform } = await import('esbuild');
  const result = await transform(source, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
    minify: false,
    keepNames: true,
    legalComments: 'inline',
  });
  js = result.code;
}

writeFileSync(output, js, 'utf8');
console.log(`已生成 ${output}（${(Buffer.byteLength(js, 'utf8') / 1024).toFixed(1)} KB）`);
