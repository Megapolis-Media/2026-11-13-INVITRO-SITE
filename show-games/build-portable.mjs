import { execFileSync } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { mechanics, staticFiles } from './mechanics.mjs';

if (process.platform !== 'win32' || !process.argv[2]) {
  throw new Error('На Windows укажите папку распакованного официального ZIP Node.js LTS для Windows x64.');
}
const project = fileURLToPath(new URL('../', import.meta.url));
const nodeFolder = resolve(process.argv[2]);
const nodeExe = join(nodeFolder, 'node.exe');
const license = join(nodeFolder, 'LICENSE');
const [major, arch, lts] = execFileSync(nodeExe, ['-p', '[process.versions.node.split(".")[0], process.arch, process.release.lts].join(" ")'], {
  encoding: 'utf8', windowsHide: true,
}).trim().split(' ');
if (arch !== 'x64' || Number(major) < 22 || !lts) {
  throw new Error('Для сборки нужен Node.js LTS 22 или новее для Windows x64.');
}
await readFile(license);

const work = join(project, 'work', 'show-games', 'portable');
const dist = join(project, 'dist', 'show-games');
await Promise.all([mkdir(work, { recursive: true }), mkdir(dist, { recursive: true })]);
const compressedNode = join(work, 'node.exe.gz');
await pipeline(createReadStream(nodeExe), createGzip(), createWriteStream(compressedNode));

const assets = [
  'show-games/server.mjs', 'show-games/http.mjs', 'show-games/mechanics.mjs', 'show-games/web/admin.html',
  ...staticFiles.values(),
  ...mechanics.flatMap(game => game.sources),
];
const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const output = join(dist, 'Invitro-Show-Games.exe');
execFileSync(compiler, [
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/utf8output',
  '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
  `/out:${output}`, `/win32manifest:${join(project, 'show-games/desktop/app.manifest')}`,
  `/resource:${compressedNode},NodeRuntime`, `/resource:${license},Bundle/NODE-LICENSE.txt`,
  ...[...new Set(assets)].map(path => `/resource:${join(project, path)},Bundle/${path}`),
  join(project, 'show-games/desktop/Launcher.cs'),
], { stdio: 'inherit', windowsHide: true });
console.log(output);
