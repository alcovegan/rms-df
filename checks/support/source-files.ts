import { isSourceFile } from './file-names.ts';
import type { Tree } from './tree.ts';

const SWITCHED_OFF = /(oxlint|eslint)-disable|@ts-(ignore|nocheck|expect-error)|stryker\s+disable|(v8|c8|istanbul) ignore/i;
/** Only a plain text between the brackets shows other tools what is loaded. */
const HIDDEN_IMPORT = /\bimport\s*\((?!\s*(['"])[^'"]+\1\s*[,)])|\bcreateRequire\b|(?<![.\w])require\s*\(/;
const CODE_OF_RMS = /@rms\/(?!training-)|\bpackages\/|\bapps\/(?!training-)/;
/** The config of dependency-cruiser can only be written in JavaScript. */
const CONFIG_IN_JAVASCRIPT = '.dependency-cruiser.cjs';

export function sourceFiles({ files }: Tree): string[] {
  return [...files].filter((path) => isSourceFile(path) && path !== CONFIG_IN_JAVASCRIPT);
}

function linesWith(text: string, pattern: RegExp): number[] {
  return text.split('\n').flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));
}

/** Numbers of the lines with a comment that switches a check off. */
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
