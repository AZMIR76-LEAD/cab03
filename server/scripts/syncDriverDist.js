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

fs.mkdirSync(driverDist, { recursive: true });
for (const file of FILES) {
  const src = path.join(driverSrc, file);
  const dest = path.join(driverDist, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  }
}

const adminSrc = path.join(rootDir, 'admin');
const adminDist = path.join(rootDir, 'dist', 'admin');
if (fs.existsSync(adminSrc)) {
  fs.mkdirSync(adminDist, { recursive: true });
  for (const file of fs.readdirSync(adminSrc)) {
    const src = path.join(adminSrc, file);
    const dest = path.join(adminDist, file);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, dest);
    }
  }
}
console.log('[postbuild] Synced driver and admin static assets to dist');
