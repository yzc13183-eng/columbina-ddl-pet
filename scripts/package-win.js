const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const electronDistDir = path.join(rootDir, 'node_modules', 'electron', 'dist');
const outDir = path.join(rootDir, 'dist', 'Columbina-DDL-Pet');
const appDestDir = path.join(outDir, 'resources', 'app');

if (!fs.existsSync(electronDistDir)) {
  console.error('未找到 node_modules/electron/dist，请先安装 electron。');
  process.exit(1);
}

console.log('正在清理旧打包目录...');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

console.log('正在复制 Electron 运行时...');
fs.cpSync(electronDistDir, outDir, { recursive: true });

const defaultAsar = path.join(outDir, 'resources', 'default_app.asar');
if (fs.existsSync(defaultAsar)) {
  fs.rmSync(defaultAsar, { force: true });
}

console.log('正在复制项目源码与哥伦比娅素材...');
fs.mkdirSync(appDestDir, { recursive: true });
fs.copyFileSync(path.join(rootDir, 'package.json'), path.join(appDestDir, 'package.json'));
fs.cpSync(path.join(rootDir, 'src'), path.join(appDestDir, 'src'), { recursive: true });
fs.cpSync(path.join(rootDir, 'assets'), path.join(appDestDir, 'assets'), { recursive: true });

const origExe = path.join(outDir, 'electron.exe');
const targetExe = path.join(outDir, 'Columbina-DDL-Pet.exe');
if (fs.existsSync(origExe)) {
  fs.renameSync(origExe, targetExe);
}

console.log(`打包完成！可执行文件位于：${targetExe}`);
