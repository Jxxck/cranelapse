// Bundles the CLI, packs the player into one HTML template, and copies both into the Claude Code plugin.
import { build } from 'esbuild';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');

await build({
  entryPoints: ['src/cli/main.ts'], outfile: 'dist/cli.js', bundle: true, platform: 'node', format: 'esm', target: 'node20',
  define: { VERSION: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
  banner: { js: '#!/usr/bin/env node' },
});
chmodSync('dist/cli.js', 0o755);

const player = await build({
  entryPoints: ['src/player/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, legalComments: 'none',
});
const js = player.outputFiles[0].text.replaceAll('</script', '<\\/script');
const font = readFileSync('node_modules/@fontsource-variable/mona-sans/files/mona-sans-latin-wdth-normal.woff2').toString('base64');
const css = readFileSync('src/player/style.css', 'utf8').replace('FONT', `data:font/woff2;base64,${font}`);
const license = (path) => readFileSync(path, 'utf8').trim();
const three = license('node_modules/three/LICENSE');
const mona = license('node_modules/@fontsource-variable/mona-sans/LICENSE');
const notice = `<!--
Made with Cranelapse.

Includes three.js (https://threejs.org)
${three}

Includes Mona Sans (https://github.com/github/mona-sans)
${mona.replaceAll('--', '- -')}
-->`;
writeFileSync('THIRD_PARTY_NOTICES.md', `# Third-party notices

The player inside every exported film contains:

## three.js

${three}

## Mona Sans

${mona}
`);
const html = readFileSync('src/player/index.html', 'utf8')
  .replace('<!--NOTICE-->', () => notice)
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js);
writeFileSync('dist/player.html', html);
console.log(`dist/player.html ${Math.round(html.length / 1024)} KB`);

// The plugin is installed straight from git, so its copy is committed. The .mjs name lets Node run it without a package.json.
const skill = 'plugin/skills/film/scripts';
mkdirSync(skill, { recursive: true });
copyFileSync('dist/cli.js', `${skill}/cranelapse.mjs`);
copyFileSync('dist/player.html', `${skill}/player.html`);
copyFileSync('LICENSE', 'plugin/LICENSE');
copyFileSync('THIRD_PARTY_NOTICES.md', 'plugin/THIRD_PARTY_NOTICES.md');
