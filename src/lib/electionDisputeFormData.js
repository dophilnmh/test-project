import { MAX_DISPUTE_TOTAL_BYTES } from './electionDisputeLimits.js';

export const MAX_DISPUTE_REQUEST_BYTES = MAX_DISPUTE_TOTAL_BYTES + 128 * 1024;

export class DisputeRequestTooLarge extends Error {
  constructor() {
    super('Dispute evidence must total 8 MB or less.');
  }
}

export async function readDisputeFormData(request, limit = MAX_DISPUTE_REQUEST_BYTES) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Dispute form data is required.');
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new DisputeRequestTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(new Blob(chunks), {
    headers: { 'Content-Type': request.headers.get('content-type') || '' },
  }).formData();
}
