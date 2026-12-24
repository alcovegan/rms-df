import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { mappingOf, parseObject, textOf } from './json.js';

const GENERATED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', 'coverage']);
const TEST_FILE = /\.(test|spec)\.tsx?$/;
const SOURCE_FILE = /(?<!\.d|\.config)\.tsx?$/;

/** TypeScript sources of a package, without tests and configs, as paths relative to the repository. */
export function sourceFiles(repository: string, packagePath: string): string[] {
  const directory = join(repository, packagePath);
  if (!existsSync(directory)) throw new Error(`There is no ${packagePath} in the repository`);
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${packagePath}/${entry.name}`;
    if (entry.isDirectory()) return GENERATED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(repository, path);
    return SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name) ? [path] : [];
  });
}

export function firstSourceFile(repository: string, packagePath: string): string {
  const [first] = sourceFiles(repository, packagePath);
  if (!first) throw new Error(`There is no TypeScript source in ${packagePath}`);
  return first;
}

/** The file that a package shows to the others: `exports` of its `package.json`. */
export function packageEntry(repository: string, packagePath: string): string {
  const manifest = parseObject(readFileSync(join(repository, packagePath, 'package.json'), 'utf8'));
  const entry = textOf(manifest['exports']) || textOf(mappingOf(manifest['exports'])['.']);
  if (entry === '') throw new Error(`${packagePath}/package.json does not say what the package exports`);
  return `${packagePath}/${entry.replace(/^\.\//, '')}`;
}
