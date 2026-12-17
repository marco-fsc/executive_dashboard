export const MAX_CSV_BYTES = 400 * 1024 * 1024;

export function isCsvUploadPath(path: unknown): path is string {
  return typeof path === "string" && /^csv-uploads\/[a-f0-9-]{36}\.csv$/.test(path);
}
