import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const publicDir = path.join(rootDir, 'public');
const tmpOptDir = path.join('/tmp', 'misiku-opt-img');

console.log('1/3 Building Vite production bundle...');
execSync('npx vite build', { cwd: rootDir, stdio: 'inherit' });

console.log('2/3 Optimizing Owi images for single-file HTML...');
fs.mkdirSync(tmpOptDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

const imagesDir = path.join(rootDir, 'src', 'assets', 'images');
const imageFiles = fs.existsSync(imagesDir)
  ? fs.readdirSync(imagesDir).filter((f) => f.endsWith('.jpg') || f.endsWith('.jpeg') || f.endsWith('.png'))
  : [];

const imageDataUriMap = new Map();

for (const file of imageFiles) {
  const srcPath = path.join(imagesDir, file);
  const optPath = path.join(tmpOptDir, file);
  try {
    execSync(`ffmpeg -y -loglevel error -i "${srcPath}" -vf "scale=480:-1" -q:v 5 "${optPath}"`);
    const buf = fs.readFileSync(optPath);
    imageDataUriMap.set(`/src/assets/images/${file}`, `data:image/jpeg;base64,${buf.toString('base64')}`);
  } catch {
    const buf = fs.readFileSync(srcPath);
    imageDataUriMap.set(`/src/assets/images/${file}`, `data:image/jpeg;base64,${buf.toString('base64')}`);
  }
}

console.log('3/3 Assembling self-contained single-file HTML...');
let html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

// Inline stylesheets
html = html.replace(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/gi, (_match, href) => {
  const cleanHref = href.replace(/^\//, '');
  const cssPath = path.join(distDir, cleanHref);
  if (!fs.existsSync(cssPath)) return _match;
  const css = fs.readFileSync(cssPath, 'utf8');
  return `<style>\n${css}\n</style>`;
});

// Inline module script(s) and embed optimized images
html = html.replace(
  /<script[^>]+type="module"[^>]+src="([^"]+)"[^>]*><\/script>/gi,
  (_match, src) => {
    const cleanSrc = src.replace(/^\//, '');
    const jsPath = path.join(distDir, cleanSrc);
    if (!fs.existsSync(jsPath)) return _match;
    let js = fs.readFileSync(jsPath, 'utf8');

    for (const [assetPath, dataUri] of imageDataUriMap.entries()) {
      js = js.split(assetPath).join(dataUri);
    }

    // Escape closing script tags inside string literals
    const safeJs = js.replace(/<\/script/gi, '<\\/script');
    return `<script>window.__MISIKU_STANDALONE__=true;</script>\n<script type="module">\n${safeJs}\n</script>`;
  }
);

const outPath = path.join(publicDir, 'misiku-panggung-gagasan.html');
fs.writeFileSync(outPath, html, 'utf8');
fs.rmSync(tmpOptDir, { recursive: true, force: true });

const sizeKb = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Generated standalone HTML: ${outPath} (${sizeKb} KB)`);
