import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const outputDirectory = resolve(process.argv[2] ?? 'release');
const packageJson = JSON.parse(await readFile(resolve('package.json'), 'utf8'));
// Installers of older versions may still lie in the same folder.
const candidates = (await readdir(outputDirectory)).filter((name) => name.toLowerCase().endsWith('.exe') &&
  !name.toLowerCase().includes('uninstall') && name.includes(`-${packageJson.version}-`));
if (candidates.length !== 1) {
  throw new Error(`Expected exactly one ${packageJson.version} Windows setup .exe in ${outputDirectory}; found ${candidates.length}.`);
}

const fileName = candidates[0];
const filePath = join(outputDirectory, fileName);
const [contents, metadata] = await Promise.all([readFile(filePath), stat(filePath)]);
const sha512 = createHash('sha512').update(contents).digest('base64');
const manifest = [
  `version: ${JSON.stringify(packageJson.version)}`,
  'files:',
  `  - url: ${JSON.stringify(fileName)}`,
  `    sha512: ${sha512}`,
  `    size: ${metadata.size}`,
  `path: ${JSON.stringify(fileName)}`,
  `sha512: ${sha512}`,
  `releaseDate: ${new Date().toISOString()}`,
  ''
].join('\n');
await writeFile(join(outputDirectory, 'latest.yml'), manifest, 'utf8');
console.log(`Wrote Windows update manifest for ${fileName} (${metadata.size} bytes).`);
