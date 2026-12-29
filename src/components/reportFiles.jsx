// Month report files: download now as PDF or Excel.
import { requestFile } from '../sync/client.js';

const save = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
/** { period } or { from, to }, kind 'pdf' | 'xlsx', only: ids of the reports (empty: all that are chosen in Settings). */
export async function downloadReport(payload) {
  const { blob, name } = await requestFile('/reports/file', payload);
  save(blob, name || `MARCX report.${payload.kind}`);
}
