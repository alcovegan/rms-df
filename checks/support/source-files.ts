import type { Tree } from './git.ts';

export const CODE_FOLDERS = ['apps', 'packages', 'scripts', 'checks', 'scenarios'] as const;

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const UNIT_TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;

/** Comments for the tools, and tests that are green because the code does not work. */
const SWITCHED_OFF =
  /(oxlint|eslint)-disable|@ts-(ignore|nocheck|expect-error)|stryker\s+disable|(v8|c8|istanbul) ignore|\b(test|it)[.\w]*\.fails\b|\bfails:\s*true/i;
/** Only a plain text between the brackets shows other tools what is loaded. */
const HIDDEN_IMPORT = /\bimport\s*\((?!\s*(['"])[^'"]+\1\s*[,)])|\bcreateRequire\b|(?<![.\w])require\s*\(/;
const CODE_OF_RMS = /@rms\/(?!training-)|\bpackages\/|\bapps\/(?!training-)/;

export function sourceFiles({ files }: Tree): string[] {
  return [...files].filter((path) => CODE_FOLDERS.some((folder) => path.startsWith(`${folder}/`)) && SOURCE_FILE.test(path));
}

/** Tests that Vitest runs. Files in `scenarios/` have similar names, but they are for Playwright. */
export function isUnitTest(path: string): boolean {
  return UNIT_TEST.test(path) && !path.startsWith('scenarios/');
}

function linesWith(text: string, pattern: RegExp): number[] {
  return text.split('\n').flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));
}

/** Numbers of the lines that switch a check off. */
export function findDisabledRules(source: string): number[] {
  return linesWith(source, SWITCHED_OFF);
}

/** Numbers of the lines that load a file whose name dependency-cruiser cannot see. */
export function findHiddenImports(source: string): number[] {
  return linesWith(source, HIDDEN_IMPORT);
}

/** Numbers of the lines where a training program names a file or a package of RMS, whatever it does with it. */
export function findUsesOfRms(source: string): number[] {
  return linesWith(source, CODE_OF_RMS);
}
