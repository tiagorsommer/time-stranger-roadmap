/**
 * Digimon Story: Time Stranger — Local Companion Server (Somente Leitura)
 *
 * Uso:
 *   node companion.js
 *   node companion.js "C:\Program Files (x86)\Steam\steamapps\common\Digimon Story Time Stranger\gamedata\savedata\<ID>\0000.bin"
 *
 * - Serve o guia em http://localhost:4173
 * - Detecta automaticamente seu save da Steam (ou usa save-test/0000.bin)
 * - Nunca modifica nem escreve nada no seu save (100% somente leitura)
 * - Toda vez que você salva no jogo, o navegador sincroniza automaticamente em tempo real!
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 4173;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bin': 'application/octet-stream'
};

function findDefaultSave() {
  if (process.argv[2] && fs.existsSync(process.argv[2])) {
    return path.resolve(process.argv[2]);
  }
  const preferredSave = 'C:\\Games\\Digimon Story - Time Stranger\\gamedata\\savedata\\76561197960271872\\0000.bin';
  if (fs.existsSync(preferredSave)) {
    return preferredSave;
  }
  const steamCandidates = [
    'C:\\Games\\Digimon Story - Time Stranger\\gamedata\\savedata',
    'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Digimon Story Time Stranger\\gamedata\\savedata',
    'C:\\Program Files\\Steam\\steamapps\\common\\Digimon Story Time Stranger\\gamedata\\savedata',
    'D:\\SteamLibrary\\steamapps\\common\\Digimon Story Time Stranger\\gamedata\\savedata',
    'E:\\SteamLibrary\\steamapps\\common\\Digimon Story Time Stranger\\gamedata\\savedata',
    'F:\\SteamLibrary\\steamapps\\common\\Digimon Story Time Stranger\\gamedata\\savedata'
  ];
  let best = null;
  let bestMtime = 0;
  for (const base of steamCandidates) {
    if (!fs.existsSync(base)) continue;
    try {
      for (const dir of fs.readdirSync(base)) {
        const sub = path.join(base, dir);
        if (!fs.statSync(sub).isDirectory()) continue;
        for (const f of fs.readdirSync(sub)) {
          if (/^\d{4}\.bin$/i.test(f)) {
            const full = path.join(sub, f);
            const st = fs.statSync(full);
            if (st.size >= 3000000 && st.mtimeMs > bestMtime) {
              bestMtime = st.mtimeMs;
              best = full;
            }
          }
        }
      }
    } catch {}
  }
  if (best) return best;
  const fallback = path.join(ROOT, 'save-test', '0000.bin');
  return fs.existsSync(fallback) ? fallback : null;
}

const SAVE_PATH = findDefaultSave();
const sseClients = new Set();

function broadcast(eventName, payload = '1') {
  for (const res of sseClients) {
    try {
      res.write(`event: ${eventName}\ndata: ${payload}\n\n`);
    } catch {}
  }
}

// Watch ONLY index.html with real mtime/size check so reading assets/NTFS never triggers spurious reloads!
const INDEX_PATH = path.join(ROOT, 'index.html');
let uiTimer = null;
let lastHtmlSig = '';
try {
  const st0 = fs.statSync(INDEX_PATH);
  lastHtmlSig = `${st0.size}:${st0.mtimeMs}`;
  fs.watch(ROOT, (evt, fname) => {
    if (!fname || fname.toLowerCase() !== 'index.html') return;
    clearTimeout(uiTimer);
    uiTimer = setTimeout(() => {
      try {
        const st = fs.statSync(INDEX_PATH);
        const sig = `${st.size}:${st.mtimeMs}`;
        if (sig !== lastHtmlSig && st.size > 10000) {
          lastHtmlSig = sig;
          broadcast('ui-reload', 'index.html');
        }
      } catch {}
    }, 220);
  });
} catch {}

// Watch the save file in read-only mode so every in-game save pushes a live sync!
let saveTimer = null;
let lastSaveSig = '';
if (SAVE_PATH) {
  const triggerSaveSync = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const st = fs.statSync(SAVE_PATH);
        const sig = `${st.size}:${st.mtimeMs}`;
        if (sig !== lastSaveSig && st.size >= 3000000) {
          lastSaveSig = sig;
          console.log(`[Sync] Save atualizado detectado: ${path.basename(SAVE_PATH)} (${new Date().toLocaleTimeString()})`);
          broadcast('save-updated', JSON.stringify({ file: path.basename(SAVE_PATH), mtime: st.mtimeMs }));
        }
      } catch {}
    }, 350);
  };
  try {
    const st = fs.statSync(SAVE_PATH);
    lastSaveSig = `${st.size}:${st.mtimeMs}`;
    fs.watch(path.dirname(SAVE_PATH), (evt, fname) => {
      if (fname && path.basename(SAVE_PATH).toLowerCase() === fname.toLowerCase()) triggerSaveSync();
    });
  } catch {}
  // Lightweight polling fallback (every 2.5s) in case Windows fs.watch misses atomic rename saves
  setInterval(triggerSaveSync, 2500);
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath === '/__events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    res.write(':\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (urlPath === '/__save') {
    if (!SAVE_PATH || !fs.existsSync(SAVE_PATH)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Nenhum arquivo de save detectado' }));
      return;
    }
    fs.readFile(SAVE_PATH, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Save-Name': path.basename(SAVE_PATH),
        'X-Save-Source': SAVE_PATH.includes('save-test') ? 'save-test' : 'steam-live'
      });
      res.end(data);
    });
    return;
  }

  const filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const isStaticAsset = ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico'].includes(ext);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isStaticAsset ? 'public, max-age=3600' : 'no-store'
    });
    res.end(data);
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.log(`\n✦ O Time Stranger Companion já está rodando em http://localhost:${PORT}!`);
    console.log(`✦ Basta abrir http://localhost:${PORT} no navegador.\n`);
    process.exit(0);
  }
  throw err;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n✦ Time Stranger Companion rodando em http://localhost:${PORT}`);
  if (SAVE_PATH) {
    console.log(`✦ Observando save (somente leitura): ${SAVE_PATH}\n`);
  } else {
    console.log(`✦ Nenhum save detectado automaticamente — arraste seu 0000.bin na página.\n`);
  }
});
