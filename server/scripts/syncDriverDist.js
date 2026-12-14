import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const driverSrc = path.join(rootDir, 'driver');
const driverDist = path.join(rootDir, 'dist', 'driver');

const FILES = [
  'index.html',
  'manifest.json',
  'fg-logo.png',
  'fg-drivo-logo.png',
  'login-city-car.jpg',
];

function copyDirRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

fs.mkdirSync(driverDist, { recursive: true });
for (const file of FILES) {
  const src = path.join(driverSrc, file);
  const dest = path.join(driverDist, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  }
}
copyDirRecursive(path.join(driverSrc, 'vendor'), path.join(driverDist, 'vendor'));

const adminSrc = path.join(rootDir, 'admin');
const adminDist = path.join(rootDir, 'dist', 'admin');
copyDirRecursive(adminSrc, adminDist);
console.log('[postbuild] Synced driver and admin static assets (including vendored Leaflet) to dist');
