/** Saves text as a CSV file on the user's device. */
export function downloadCsv(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Revoking right away cancels the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
