/** Shows whether the parts of the system work together. */
export const SYSTEM_ADDRESS = '/system';
export const SHIFTS_ADDRESS = '/shifts';

/** Where an address leads, if it has no page of its own. The start address is kept free for the morning screen. */
export function redirectFrom(path: string): string | undefined {
  return path === '/' ? SYSTEM_ADDRESS : undefined;
}
