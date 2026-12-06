// Vercel Function entry: every /api/* request is rewritten here (see vercel.json).
import { handle } from '../server/app.js';

export default function handler(req, res) {
  return handle(req, res);
}
