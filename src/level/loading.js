// The page's one loading progress (load_progress.js) and the counter the fetchers pass their
// responses through, so the bar sees the bytes as they arrive.

import { createProgress } from './load_progress.js';

export const progress = createProgress();

/**
 * `response` with its body counted into the progress under `path` (the file's path from the
 * site's root, as in the manifests). It reads like the original (headers, status, blob, text).
 * A response without a body (a test double) or an HTTP error is returned as it is.
 */
export function track(response, path) {
  if (!response.body || !response.ok) return response;
  const id = path.replace(/^\.\//, '');
  const reader = response.body.getReader();
  let n = 0;
  const body = new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read(); // a failure here fails the body, as before
      if (done) { progress.done(id); controller.close(); return; }
      n += value.byteLength;
      progress.bytes(id, n);
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
