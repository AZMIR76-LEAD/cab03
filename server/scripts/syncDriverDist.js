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
console.log('[postbuild] Synced driver static assets to dist/driver');
