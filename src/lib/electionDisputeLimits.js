export const MAX_DISPUTE_VIDEO_BYTES = 2 * 1024 * 1024;
export const MAX_DISPUTE_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_DISPUTE_TOTAL_BYTES = 8 * 1024 * 1024;
export const MAX_DISPUTE_FILES = 3;

export function disputeFileError(files) {
  const selected = Array.from(files).filter((file) => file.name || file.size);
  if (selected.length > MAX_DISPUTE_FILES) return 'Choose no more than 3 evidence files.';
  if (selected.some((file) => file.type === 'video/mp4' && file.size > MAX_DISPUTE_VIDEO_BYTES)) {
    return 'Each video must be no larger than 2 MB.';
  }
  if (selected.some((file) => file.size > MAX_DISPUTE_FILE_BYTES)) {
    return 'Each evidence file must be no larger than 4 MB.';
  }
  if (selected.reduce((sum, file) => sum + file.size, 0) > MAX_DISPUTE_TOTAL_BYTES) {
    return 'Dispute evidence must total 8 MB or less.';
  }
  return '';
}
