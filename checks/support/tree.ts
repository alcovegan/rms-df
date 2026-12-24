/** Files of the repository at one moment. */
export interface Tree {
  readonly files: ReadonlySet<string>;
  read(path: string): string;
}

export interface ChangedFile {
  readonly path: string;
  /** A renamed file is a deleted one and an added one. */
  readonly status: 'added' | 'edited' | 'deleted';
}
