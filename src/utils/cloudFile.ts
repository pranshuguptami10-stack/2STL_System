export function sanitizeFilename(name: string): string {
  // 1. Remove dangerous characters
  // 2. Keep extensions consistent
  // 3. Add timestamp for uniqueness
  const clean = name.replace(/[^a-z0-9.]/gi, '-').toLowerCase();
  const timestamp = Date.now();
  return `${timestamp}-${clean}`;
}

export function validateFileExtension(filename: string, allowed: string[]): boolean {
  const ext = filename.split('.').pop()?.toLowerCase();
  return ext ? allowed.includes(ext) : false;
}
