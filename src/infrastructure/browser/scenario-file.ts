import {
  decodeScenarioFile, MAX_SCENARIO_FILE_BYTES, oversizedScenarioFile, SCENARIO_FORMAT_VERSION,
} from '../../application/scenario-file.js';

export async function readScenarioFile(file: File): Promise<ReturnType<typeof decodeScenarioFile>> {
  if (file.size > MAX_SCENARIO_FILE_BYTES) return oversizedScenarioFile();
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { ok: false, code: 'encoding', message: 'The selected file could not be read. Select it again to retry.' };
  }
  return decodeScenarioFile(new Uint8Array(bytes));
}

export function downloadScenarioFile(json: string): void {
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
  try {
    link.href = url;
    link.download = `chaoslab-scenario-v${SCENARIO_FORMAT_VERSION}.json`;
    link.hidden = true;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
