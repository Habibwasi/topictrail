// `npm run mock-api`: the in-memory API from mockApi.ts on http://127.0.0.1:4010,
// for the manual checks in docs/specs/BAC-32-extension-sign-in-and-upload/validation.md.
// Unlike a generic spec mock it really stores items, so the queue empties.
// Any JWT is accepted; its `user_id` (or `sub`) is the user. Logs method, path and
// status only, never bodies or tokens.
// Type `o` + Enter to make it unreachable (connections are dropped, as when the
// server is down) and again to bring it back. Unlike stopping it, this keeps the
// stored consent, settings and items (validation M2).
import { createServer } from 'node:http';
import { BASE_URL, createMockApi } from './mockApi';

const PORT = Number(process.env.PORT ?? 4010);
const api = createMockApi();
let offline = false;

process.stdin.setEncoding('utf-8');
process.stdin.on('data', (input: string) => {
  if (input.trim().toLowerCase() !== 'o') return;
  offline = !offline;
  console.log(offline ? 'Offline: dropping every request (o + Enter to go back online)' : 'Online again');
});

function uidFromToken(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf-8'));
    return String(payload.user_id ?? payload.sub ?? '') || null;
  } catch {
    return null;
  }
}

const server = createServer(async (req, res) => {
  if (offline) {
    console.log(`${req.method} ${req.url} -> dropped (offline)`);
    req.socket.destroy();
    return;
  }
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors).end();
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = chunks.length > 0 ? Buffer.concat(chunks).toString('utf-8') : undefined;

  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  const uid = token ? uidFromToken(token) : null;
  if (token && uid) api.tokens.set(token, uid);

  const response = await api.fetch(`${BASE_URL}${req.url ?? '/'}`, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    body,
  });
  const text = await response.text();
  console.log(`${req.method} ${req.url} -> ${response.status}`);
  res.writeHead(response.status, { ...cors, 'Content-Type': response.headers.get('Content-Type') ?? 'application/json' });
  res.end(text);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`TopicTrail mock API on http://127.0.0.1:${PORT} (o + Enter: offline/online, Ctrl+C: stop)`);
});
