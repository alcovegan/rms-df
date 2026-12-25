/** The id in an address. The server decides whether there is such a thing. */
export function decodeId(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    // Not even an address. The server does not know it either.
    return text;
  }
}
