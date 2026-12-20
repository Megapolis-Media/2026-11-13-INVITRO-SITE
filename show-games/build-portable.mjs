import { execFileSync } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { mechanics, staticFiles } from './mechanics.mjs';

if (process.platform !== 'win32' || !process.argv[2] || !process.argv[3]) {
  throw new Error('Укажите папки распакованного Node.js LTS для Windows x64 и пакета Microsoft.Web.WebView2.');
}
const project = fileURLToPath(new URL('../', import.meta.url));
const desktop = join(project, 'show-games', 'desktop');
const program = await readFile(join(desktop, 'Program.cs'), 'utf8');
const version = /^\s*internal const string Version\s*=\s*"(\d+\.\d+\.\d+)";/m.exec(program)?.[1];
if (!version) throw new Error('В Program.cs должна быть версия приложения в формате X.Y.Z.');
const nodeFolder = resolve(process.argv[2]);
const nodeExe = join(nodeFolder, 'node.exe');
const license = join(nodeFolder, 'LICENSE');
const webView = resolve(process.argv[3]);
const webViewCore = join(webView, 'lib', 'net462', 'Microsoft.Web.WebView2.Core.dll');
const webViewForms = join(webView, 'lib', 'net462', 'Microsoft.Web.WebView2.WinForms.dll');
const webViewLoader = join(webView, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll');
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
  'show-games/server.mjs', 'show-games/http.mjs', 'show-games/live-game.mjs', 'show-games/mechanics.mjs', 'show-games/web/admin.html',
  ...staticFiles.values(),
  ...mechanics.flatMap(game => [...game.sources, game.control.html]),
];
const compiler = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const icon = join(desktop, 'mark.ico');
const output = join(dist, `Invitro-Show-Games-v${version}.exe`);
const compiled = join(work, 'Invitro-Show-Games.exe');
execFileSync(compiler, [
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/utf8output',
  '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:System.Web.Extensions.dll',
  `/reference:${webViewCore}`, `/reference:${webViewForms}`,
  `/out:${compiled}`, `/win32manifest:${join(desktop, 'app.manifest')}`,
  `/win32icon:${icon}`, `/resource:${icon},ShowGames.Icon`,
  `/resource:${compressedNode},NodeRuntime`, `/resource:${license},Bundle/NODE-LICENSE.txt`,
  `/resource:${webViewCore},Microsoft.Web.WebView2.Core.dll`,
  `/resource:${webViewForms},Microsoft.Web.WebView2.WinForms.dll`,
  `/resource:${webViewLoader},WebView2Loader.dll`,
  `/resource:${join(webView, 'LICENSE.txt')},Bundle/WEBVIEW2-LICENSE.txt`,
  `/resource:${join(webView, 'NOTICE.txt')},Bundle/WEBVIEW2-NOTICE.txt`,
  ...[...new Set(assets)].map(path => `/resource:${join(project, path)},Bundle/${path}`),
  ...['Program.cs', 'Launcher.cs', 'ServerProcess.cs'].map(name => join(desktop, name)),
], { stdio: 'inherit', windowsHide: true });
await copyFile(compiled, output);
console.log(output);
