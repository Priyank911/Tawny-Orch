/** Electron wraps every failure in its own words. People only need ours. */
export function messageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']*': /, '').replace(/^(?:[A-Z]\w*)?Error: /, '') || 'Something went wrong.';
}

export const tawny = window.tawny;
