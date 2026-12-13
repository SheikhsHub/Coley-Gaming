import { preview } from 'vite';
import { GET, POST } from '../api/room.js';

const backend = 'http://127.0.0.1:54321';
const parsed = new URL(process.env.VITE_SUPABASE_URL ?? backend);
if (parsed.origin !== backend || !process.env.SUPABASE_SECRET_KEY) {
  throw new Error('Set the local Supabase server key and use the loopback API on port 54321.');
}

const roomHandler = {
  name: 'gravity-beta-room-api',
  configurePreviewServer(server) {
    server.middlewares.use('/api/room', async (req, res) => {
      try {
        if (req.method !== 'GET' && req.method !== 'POST') {
          res.writeHead(405, { allow: 'GET, POST' }).end();
          return;
        }
        const method = req.method;
        const headers = new Headers();
        if (req.headers.authorization) headers.set('authorization', req.headers.authorization);
        const chunks = [];
        if (method === 'POST') {
          let length = 0;
          for await (const chunk of req) {
            length += chunk.length;
            if (length > 20_000) {
              res.writeHead(413, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: 'Request too large.' }));
              return;
            }
            chunks.push(chunk);
          }
        }
        const request = new Request('http://localhost/api/room', {
          method, headers, body: method === 'POST' ? Buffer.concat(chunks) : undefined,
        });
        const result = method === 'GET' ? await GET() : await POST(request);
        res.writeHead(result.status, Object.fromEntries(result.headers));
        res.end(await result.text());
      } catch (error) {
        console.error(error);
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'The beta room server encountered an error.' }));
      }
    });
  },
};

const server = await preview({
  plugins: [roomHandler],
  preview: {
    host: process.env.BETA_HOST ?? '127.0.0.1',
    port: Number(process.env.BETA_PORT ?? '4190'),
    strictPort: true,
    proxy: {
      '/auth/v1': { target: backend, changeOrigin: true },
      '/realtime/v1': { target: backend, changeOrigin: true, ws: true },
    },
  },
});
server.printUrls();
