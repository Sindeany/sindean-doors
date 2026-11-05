/**
 * Maximum number of calls in one tRPC batch request.
 * The server rejects larger batches (tRPC `maxBatchSize`); the browser client
 * splits batches at the same size (`httpBatchLink.maxItems`) so normal pages
 * are unaffected.
 */
export const MAX_TRPC_BATCH_SIZE = 20;
