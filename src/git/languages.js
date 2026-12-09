import path from 'node:path';

const BY_EXTENSION = {
  JavaScript: ['js', 'mjs', 'cjs', 'jsx'],
  TypeScript: ['ts', 'tsx', 'mts', 'cts'],
  Python: ['py', 'ipynb'],
  Java: ['java'],
  Kotlin: ['kt', 'kts'],
  Swift: ['swift'],
  'C#': ['cs'],
  'C++': ['cpp', 'cc', 'cxx', 'hpp', 'hh'],
  C: ['c', 'h'],
  Go: ['go'],
  Rust: ['rs'],
  Ruby: ['rb'],
  PHP: ['php'],
  Dart: ['dart'],
  Scala: ['scala'],
  Elixir: ['ex', 'exs'],
  Haskell: ['hs'],
  Lua: ['lua'],
  R: ['r'],
  SQL: ['sql'],
  Shell: ['sh', 'bash', 'zsh'],
  PowerShell: ['ps1', 'psm1'],
  HTML: ['html', 'htm'],
  CSS: ['css', 'scss', 'sass', 'less'],
  Vue: ['vue'],
  Svelte: ['svelte'],
  Solidity: ['sol'],
  Terraform: ['tf'],
};

const LOOKUP = new Map(
  Object.entries(BY_EXTENSION).flatMap(([language, list]) => list.map((ext) => [ext, language])),
);

/** Programming language of a file, or null for data, docs, images and the like. */
export function languageOf(file) {
  return LOOKUP.get(path.extname(file).slice(1).toLowerCase()) ?? null;
}
