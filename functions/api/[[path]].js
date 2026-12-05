import { json } from './_session.js';
// Any /api/* path without its own handler: answer 404 JSON instead of the app's HTML.
export const onRequest = () => json({ error: 'Not found' }, 404);
