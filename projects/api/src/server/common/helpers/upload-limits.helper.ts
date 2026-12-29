/**
 * Limits of the upload routes. Each of them takes one file, sent as the only part of the form. A few more parts are
 * accepted for clients that send fields along; without a limit a request may carry any number of them.
 */
export const UPLOAD_LIMITS = { parts: 10 };
