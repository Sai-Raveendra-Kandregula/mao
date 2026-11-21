import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const PAW_PRINT_INNER = `
    <circle cx="11" cy="4" r="2" />
    <circle cx="18" cy="8" r="2" />
    <circle cx="20" cy="16" r="2" />
    <path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z" />
`;

function createSvg(width, height, scale) {
  const cx = width / 2;
  const cy = height / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#000000" />
  <g transform="translate(${cx}, ${cy}) scale(${scale}) translate(-12, -12)" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    ${PAW_PRINT_INNER}
  </g>
</svg>`;
}

const assets = [
  { name: 'icon.png', width: 80, height: 80, scale: 2.2 },
  { name: 'largeIcon.png', width: 130, height: 130, scale: 3.6 },
  { name: 'bgImage.png', width: 1920, height: 1080, scale: 12.0 },
  { name: 'splashBackground.png', width: 1920, height: 1080, scale: 12.0 },
];

for (const asset of assets) {
  const svgContent = createSvg(asset.width, asset.height, asset.scale);
  const svgPath = path.join(ROOT_DIR, asset.name.replace('.png', '.svg'));
  const pngPath = path.join(ROOT_DIR, asset.name);

  fs.writeFileSync(svgPath, svgContent, 'utf-8');
  execSync(`pnpm dlx @resvg/resvg-js-cli "${svgPath}" "${pngPath}"`, { stdio: 'inherit' });
  fs.unlinkSync(svgPath);
  console.log(`Generated: ${pngPath} (${asset.width}x${asset.height})`);
}
