const { app, BrowserWindow, ipcMain, safeStorage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const https = require('https');
const { Client } = require('minecraft-launcher-core');

let win;
const gameRoot = path.join(app.getPath('appData'), '.foxlauncher', 'minecraft');
const dataRoot = path.join(app.getPath('userData'));
const tokenFile = path.join(dataRoot, 'ely-token.bin');

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 720, minWidth: 900, minHeight: 600,
    backgroundColor: '#11100f',
    title: 'Fox Launcher',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function requestJson(url, method='GET', body=null) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method,
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}
    }, res => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', c => raw += c);
      res.on('end', () => {
        let parsed = {};
        try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(parsed.errorMessage || parsed.error || `HTTP ${res.statusCode}`));
        } else resolve(parsed);
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const file = fs.createWriteStream(dest);
    https.get(url, response => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        file.close(); fs.rmSync(dest, {force:true}); return resolve(download(response.headers.location, dest));
      }
      if (response.statusCode !== 200) return reject(new Error(`Download HTTP ${response.statusCode}`));
      response.pipe(file);
      file.on('finish', () => file.close(resolve));
    }).on('error', reject);
  });
}

ipcMain.handle('versions:list', async () => {
  const manifest = await requestJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  return manifest.versions
    .filter(v => v.type === 'release' && /^1\\.(1[2-9]|[2-9][0-9])\\./.test(v.id))
    .map(v => ({ id: v.id, type: v.type, url: v.url, releaseTime: v.releaseTime }));
});

ipcMain.handle('versions:install-client', async (event, version) => {
  if (!/^[0-9A-Za-z._-]+$/.test(version.id)) throw new Error('Versão inválida.');
  const manifest = await requestJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
  const entry = manifest.versions.find(v => v.id === version.id && v.type === 'release');
  if (!entry) throw new Error('Versão não encontrada no manifesto oficial.');
  const metadata = await requestJson(entry.url);
  const client = metadata.downloads && metadata.downloads.client;
  if (!client || !client.url) throw new Error('O manifesto não contém o cliente desta versão.');
  const versionDir = path.join(gameRoot, 'versions', version.id);
  const jsonPath = path.join(versionDir, `${version.id}.json`);
  const jarPath = path.join(versionDir, `${version.id}.jar`);
  fs.mkdirSync(versionDir, { recursive: true });
  fs.writeFileSync(jsonPath, JSON.stringify(metadata, null, 2));
  if (!fs.existsSync(jarPath) || fs.statSync(jarPath).size !== client.size) {
    await download(client.url, jarPath);
  }
  return { ok: true, version: version.id, jarPath, jsonPath,
    note: 'Cliente e metadados baixados. Bibliotecas, assets e natives são preparados na etapa de inicialização.' };
});

ipcMain.handle('account:offline', async (_event, username) => {
  const clean = String(username || '').trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(clean)) throw new Error('Use um nome de 3 a 16 caracteres (letras, números e _).');
  return { type: 'offline', name: clean };
});

ipcMain.handle('account:elyby', async (_event, credentials) => {
  const username = String(credentials.username || '').trim();
  const password = String(credentials.password || '');
  if (!username || !password) throw new Error('Informe usuário/e-mail e senha.');
  const clientToken = crypto.randomUUID();
  const result = await requestJson('https://authserver.ely.by/auth/authenticate', 'POST',
    JSON.stringify({ username, password, clientToken, requestUser: true }));
  const profile = result.selectedProfile;
  if (!profile || !result.accessToken) throw new Error('A resposta do Ely.by não trouxe um perfil válido.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('A criptografia segura do Windows não está disponível; não vou salvar o token.');
  const saved = { accessToken: result.accessToken, clientToken: result.clientToken, profile };
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.writeFileSync(tokenFile, safeStorage.encryptString(JSON.stringify(saved)));
  return { type: 'elyby', name: profile.name, id: profile.id };
});

ipcMain.handle('account:logout', async () => {
  if (fs.existsSync(tokenFile)) fs.rmSync(tokenFile, {force:true});
  return { ok: true };
});

ipcMain.handle('game:launch', async (_event, payload) => {
  const version = String(payload.version || '');
  const username = String(payload.username || '');
  const accountType = payload.accountType;
  if (!/^[0-9A-Za-z._-]+$/.test(version)) throw new Error('Selecione uma versão válida.');
  if (!username) throw new Error('Selecione uma conta primeiro.');

  let authorization;
  let customArgs = [];
  if (accountType === 'elyby') {
    if (!fs.existsSync(tokenFile)) throw new Error('Entre novamente na sua conta Ely.by.');
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(tokenFile)));
    authorization = {
      access_token: saved.accessToken,
      client_token: saved.clientToken,
      uuid: saved.profile.id,
      name: saved.profile.name,
      user_properties: []
    };
    const injectorPath = path.join(gameRoot, 'fox-libraries', 'authlib-injector.jar');
    if (!fs.existsSync(injectorPath)) {
      await download('https://github.com/yushijinhun/authlib-injector/releases/latest/download/authlib-injector.jar', injectorPath);
    }
    customArgs = [`-javaagent:${injectorPath}=ely.by`];
  } else {
    const offlineUuid = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest('hex');
    authorization = {
      access_token: '0',
      client_token: '0',
      uuid: offlineUuid,
      name: username,
      user_properties: []
    };
  }

  const launcher = new Client();
  const opts = {
    authorization, root: gameRoot,
    version: { number: version, type: 'release' },
    memory: { min: '1G', max: payload.ram || '4G' },
    javaPath: payload.javaPath || undefined,
    customArgs,
    forge: payload.forgePath || undefined
  };
  launcher.on('debug', line => win?.webContents.send('game:log', String(line)));
  launcher.on('data', line => win?.webContents.send('game:log', String(line)));
  launcher.on('progress', p => win?.webContents.send('game:progress', p));
  launcher.launch(opts);
  return { ok: true, message: 'Inicialização solicitada. O launcher core irá completar os arquivos necessários.' };
});

ipcMain.handle('system:open-folder', async () => {
  fs.mkdirSync(gameRoot, {recursive:true});
  await shell.openPath(gameRoot);
  return gameRoot;
});
