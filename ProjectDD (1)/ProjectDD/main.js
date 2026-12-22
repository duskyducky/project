const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const BACKGROUND = process.argv.includes('--background'); // set by the startup entry on Windows and macOS

// ---------- files the app keeps (settings, its own rclone login, a log of silent runs) ----------
const dataDir = () => { const d = app.getPath('userData'); fs.mkdirSync(d, { recursive: true }); return d; };
const cfgFile = () => path.join(dataDir(), 'config.json');
const logFile = () => path.join(dataDir(), 'sync.log');
const rcloneConf = () => path.join(dataDir(), 'rclone.conf'); // separate from any rclone setup you already have

const defaults = { remote: 'gdrive:', volume: '', waitMinutes: 5, startup: false, language: null, theme: 'system', accent: 'blue', clientId: '', clientSecret: '' };
const load = () => { try { return { ...defaults, ...JSON.parse(fs.readFileSync(cfgFile())) }; } catch { return { ...defaults }; } };
const save = (c) => fs.writeFileSync(cfgFile(), JSON.stringify(c, null, 2));

// "Work/Projects" has no remote name, so rclone would treat it as a LOCAL folder. Force the Drive remote.
function normalizeRemote(r) {
  r = (r || '').trim().replace(/^-+/, ''); // never let a value look like a command-line option
  if (!r) return 'gdrive:';
  return /^[^:\\/]{2,}:/.test(r) ? r : 'gdrive:' + r.replace(/^[\\/]+/, '');
}
// Each Drive folder gets its own subfolder on the volume so different jobs never get mixed together.
function jobName(remote) {
  const after = remote.slice(remote.indexOf(':') + 1).replace(/[\\/]+$/, '');
  const n = after.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim();
  return n || 'Entire Drive';
}

// Only these settings can be changed from the window.
const ALLOWED = {
  remote: normalizeRemote,
  volume: (v) => String(v || ''),
  language: (v) => (v === 'ar' ? 'ar' : 'en'),
  theme: (v) => (['system', 'light', 'dark'].includes(v) ? v : 'system'),
  accent: (v) => (['blue', 'green', 'purple', 'orange', 'rose', 'teal'].includes(v) ? v : 'blue'),
  waitMinutes: (v) => ([1, 5, 10, 30].includes(Number(v)) ? Number(v) : 5),
  clientId: (v) => String(v || '').replace(/\s+/g, '').slice(0, 200),     // your own Google OAuth key
  clientSecret: (v) => String(v || '').replace(/\s+/g, '').slice(0, 200),
};
function update(c) {
  const next = load();
  for (const k of Object.keys(ALLOWED)) if (c && c[k] !== undefined) next[k] = ALLOWED[k](c[k]);
  save(next);
  return next;
}

// ---------- rclone ----------
function rcloneBin() {
  const exe = IS_WIN ? 'rclone.exe' : 'rclone';
  if (process.resourcesPath) {
    const bundled = path.join(process.resourcesPath, exe);
    if (fs.existsSync(bundled)) return bundled;
  }
  return 'rclone';
}
// Apps opened from Finder have a tiny PATH, so add the usual Homebrew/system locations.
function env() {
  const extra = IS_MAC ? ['/opt/homebrew/bin', '/usr/local/bin'] : [];
  return { ...process.env, PATH: [process.env.PATH, ...extra].filter(Boolean).join(path.delimiter) };
}
const withConf = (args) => [...args, '--config', rcloneConf()];

const run = (args) => new Promise((res) => {
  const p = execFile(rcloneBin(), withConf(args),
    { env: env(), windowsHide: true, timeout: 300000, maxBuffer: 64 * 1024 * 1024 },
    (err, out, errout) => res({ err, out, errout }));
  if (p.stdin) { p.stdin.on('error', () => {}); p.stdin.end(); } // never wait for typed input
});

// ---------- window + messages ----------
const pad = (n) => String(n).padStart(2, '0');
function localStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}
let win = null, child = null;

function fileLog(line) { // silent (startup) runs have no window, so keep a small log file instead
  try {
    const f = logFile();
    try { if (fs.statSync(f).size > 1e6) fs.renameSync(f, f + '.old'); } catch {}
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${line}\n`);
  } catch {}
}
// Messages go to the window as {key, p}; the window translates them into the chosen language.
function send(key, p) {
  if (win && !win.isDestroyed()) win.webContents.send('log', { key, p });
  else fileLog(key === 'raw' ? p.text : key + (p ? ' ' + JSON.stringify(p) : ''));
}
// Must be an absolute path, so it can never be mistaken for an option or a relative folder.
const isDir = (p) => { try { return path.isAbsolute(p) && fs.statSync(p).isDirectory(); } catch { return false; } };

// mode "add": add new/changed files into DriveBackup/<job>, keep everything already there (replaced files go to _versions)
// mode "new": make a brand-new dated folder DriveBackup_Snapshots/<job>/<date> holding all current files
function runSync(cfg, mode) {
  return new Promise((resolve) => {
    if (child) { send('already_running'); return resolve(false); }
    if (!cfg.volume || !isDir(cfg.volume)) { send('no_volume'); return resolve(false); }
    const remote = normalizeRemote(cfg.remote);
    const job = jobName(remote);
    const stamp = localStamp();
    let dest, args;
    if (mode === 'new') {
      dest = path.join(cfg.volume, 'DriveBackup_Snapshots', job, stamp);
      args = ['copy', remote, dest, '-v', '--stats', '5s', '--stats-one-line'];
    } else {
      dest = path.join(cfg.volume, 'DriveBackup', job);
      const versions = path.join(cfg.volume, 'DriveBackup_versions', job, stamp);
      // "copy" never deletes. Overwritten files are moved to --backup-dir, not lost.
      args = ['copy', remote, dest, '--backup-dir', versions, '-v', '--stats', '5s', '--stats-one-line'];
    }
    try { fs.mkdirSync(dest, { recursive: true }); }
    catch (e) { send('cannot_write', { msg: e.message }); return resolve(false); }
    send('copying', { remote, dest });
    const p = spawn(rcloneBin(), withConf(args), { env: env(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child = p;
    p.on('error', () => { child = null; send('rclone_missing'); resolve(false); });
    const pipe = (d) => d.toString().split(/[\r\n]+/).filter(Boolean).forEach((text) => send('raw', { text }));
    p.stdout.on('data', pipe); p.stderr.on('data', pipe);
    p.on('close', (code) => { child = null; send(code === 0 ? 'done' : 'done_errors'); resolve(code === 0); });
  });
}

// ---------- run at startup ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plistPath = () => path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.projectdd.app.plist');
function setStartup(on) {
  if (IS_MAC) { // a LaunchAgent works on every macOS version and lets us pass --background
    const f = plistPath();
    if (on) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.projectdd.app</string>
<key>ProgramArguments</key><array><string>${esc(process.execPath)}</string><string>--background</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>
`);
    } else fs.rmSync(f, { force: true });
  } else {
    app.setLoginItemSettings({ openAtLogin: !!on, args: ['--background'] });
  }
}

// ---------- IPC ----------
ipcMain.handle('get-config', () => load());
ipcMain.handle('save-config', (_, c) => update(c));
ipcMain.handle('pick-volume', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('check-rclone', async () => !(await run(['version'])).err);
ipcMain.handle('drive-status', async () => {
  const { err, out } = await run(['listremotes']);
  return !err && /^gdrive:\s*$/m.test(out);
});
ipcMain.handle('sync', (_, c) => { update(c); return runSync(load(), c && c.mode === 'new' ? 'new' : 'add'); });
ipcMain.handle('connect-drive', async () => {
  const cfg = load();
  const own = !!(cfg.clientId && cfg.clientSecret);
  send(own ? 'using_own' : 'opening_signin');
  await run(['config', 'delete', 'gdrive']); // start clean so the new key is really used (ignore "not found")
  const args = ['config', 'create', 'gdrive', 'drive', 'scope=drive'];
  if (own) args.push('client_id=' + cfg.clientId, 'client_secret=' + cfg.clientSecret);
  const { err, errout } = await run(args);
  if (err) {
    // show rclone's own error text (never err.message: it contains the command line with the secret)
    String(errout || '').split(/\r?\n/).filter(Boolean).slice(-4).forEach((text) => send('raw', { text }));
    send('connect_hint');
  }
  return !err;
});
ipcMain.handle('open-link', (_, url) => {
  const OK = ['https://console.cloud.google.com/', 'https://rclone.org/drive/'];
  if (OK.some((u) => String(url).startsWith(u))) { shell.openExternal(String(url)); return true; }
  return false;
});
ipcMain.handle('list-folders', async () => {
  const { err, out } = await run(['lsjson', 'gdrive:', '--dirs-only']);
  if (err) return null;
  try { return JSON.parse(out).map((d) => d.Name).sort((a, b) => a.localeCompare(b)); } catch { return null; }
});
ipcMain.handle('set-startup', (_, on) => {
  try { setStartup(!!on); save({ ...load(), startup: !!on }); return true; }
  catch { return false; }
});

// ---------- startup (silent) run ----------
const quitIfNoWindow = () => { if (!win || win.isDestroyed()) app.quit(); };
async function background() {
  if (IS_MAC && app.dock) app.dock.hide();
  const cfg = load();
  const deadline = Date.now() + cfg.waitMinutes * 60000;
  fileLog('startup run: waiting for the drive');
  while (!(cfg.volume && isDir(cfg.volume))) {
    if (Date.now() > deadline) { fileLog('drive never appeared, nothing done'); return quitIfNoWindow(); }
    await new Promise((r) => setTimeout(r, 10000));
  }
  await runSync(cfg, 'add'); // startup sync only ever adds
  quitIfNoWindow();
}

function createWindow() {
  if (IS_MAC && app.dock) app.dock.show();
  const icon = path.join(__dirname, 'build', 'icon.png');
  win = new BrowserWindow({
    width: 580, height: 780, minWidth: 460, minHeight: 600, title: 'Project: D_D',
    icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  win.on('closed', () => { win = null; });
  win.loadFile('index.html');
}

app.on('before-quit', () => { if (child) { try { child.kill(); } catch {} } }); // don't leave rclone running

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
    else if (app.isReady()) createWindow(); // opened while a silent startup sync is running: show the window
  });
  app.whenReady().then(() => { if (BACKGROUND) background(); else createWindow(); });
  app.on('window-all-closed', () => app.quit());
}
