#!/usr/bin/env node
/**
 * 未名河谷 · 课堂版启动器
 *
 * 零依赖：只使用 Node.js 自带模块。它负责：
 *   1. 用当前 Node（bootstrap 已确认 >= 24）启动已构建的本地服务器；
 *   2. 默认绑定 127.0.0.1:8788；被别的程序占用时顺延到下一个空闲端口；
 *   3. 已经有一套课堂服务在运行时直接复用它，浏览器刷新后地址不变；
 *   4. 服务脱离启动窗口在后台运行，关掉黑窗或误点控制台都不会停掉它；
 *   5. 日志和运行信息写在包的 data 目录里，另提供 --stop 正常停机。
 *
 * 用法：node tools/classroom/launch.mjs [--fresh] [--no-open] [--port <port>] [--foreground]
 *       node tools/classroom/launch.mjs --stop [--fresh]
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

const argv = process.argv.slice(2);
let fresh = false;
let noOpen = process.env.WORLD_SIM_CLASSROOM_NO_OPEN === '1';
let explicitPort = null;
let stopMode = false;
let foreground = process.env.WORLD_SIM_CLASSROOM_FOREGROUND === '1';
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--fresh') fresh = true;
  else if (arg === '--no-open') noOpen = true;
  else if (arg === '--stop') stopMode = true;
  else if (arg === '--foreground') foreground = true;
  else if (arg === '--port') {
    explicitPort = Number(argv[++i]);
    if (!Number.isInteger(explicitPort) || explicitPort < 1 || explicitPort > 65535) {
      console.error('[启动失败] --port 需要一个 1–65535 的整数。');
      process.exit(2);
    }
  } else if (arg === '--help' || arg === '-h') {
    console.log('用法: node tools/classroom/launch.mjs [--fresh] [--no-open] [--port <port>] [--foreground]');
    console.log('停止: node tools/classroom/launch.mjs --stop [--fresh]');
    process.exit(0);
  } else {
    console.error(`[启动失败] 不认识的参数：${arg}`);
    process.exit(2);
  }
}

const DEFAULT_PORT = 8788;
const dataDir = path.join(root, 'data');
const savesDir = path.join(dataDir, 'saves');
const runtimeDir = path.join(dataDir, 'runtime');
const logDir = path.join(dataDir, 'logs');
const runtimeFile = path.join(runtimeDir, fresh ? 'fresh-server.json' : 'server.json');
const logFile = path.join(logDir, 'classroom-server.log');
const entry = path.join(root, 'dist', 'src', 'server', 'index.js');
const page = path.join(root, 'dist', 'web', 'index.html');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readRuntime() {
  try {
    const value = JSON.parse(fs.readFileSync(runtimeFile, 'utf8'));
    if (!value || !Number.isInteger(value.port) || !Number.isInteger(value.pid) || !value.token) return null;
    return value;
  } catch {
    return null;
  }
}

function writeRuntime(value) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.writeFileSync(runtimeFile, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function removeRuntime() {
  try {
    fs.unlinkSync(runtimeFile);
  } catch {
    /* 已经不在了 */
  }
}

async function readHealth(port, timeoutMs = 1200, expectedInstanceId = null) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store'
    });
    if (!response.ok) return null;
    const value = await response.json();
    if (
      !value ||
      value.ok !== true ||
      typeof value.tick !== 'number' ||
      typeof value.revision !== 'number' ||
      typeof value.population !== 'number'
    ) {
      return null;
    }
    if (expectedInstanceId && value.instanceId !== expectedInstanceId) return null;
    return value;
  } catch {
    return null;
  }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => {
      probe.close(() => resolve(true));
    });
  });
}

function ephemeralPort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

function openBrowser(url) {
  if (noOpen) return;
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    console.log('  （自动打开浏览器失败；请手动复制上面的网址。）');
  }
}

function announce(url, health) {
  console.log('');
  console.log('┌────────────────────────────────────────────────────┐');
  console.log('│  ✔ 未名河谷已经启动                                │');
  console.log('└────────────────────────────────────────────────────┘');
  console.log(`  浏览器打开： ${url}`);
  console.log(`  当前世界：   第 ${health.tick ?? '?'} 小时 · ${health.population ?? '?'} 人正在活着`);
  console.log('');
  console.log('  · 如果浏览器没有自动打开，请复制上面的网址到浏览器。');
  console.log('  · 启动窗口可以直接关掉；服务在后台继续运行，不要再关掉 Node 进程。');
  console.log('  · 要结束演示时，双击「4-停止课堂展示.cmd」。');
  console.log('');
}

function tailLog(lines = 24) {
  try {
    const text = fs.readFileSync(logFile, 'utf8').trimEnd().split(/\r?\n/);
    return text.slice(-lines).join('\n');
  } catch {
    return '';
  }
}

async function stopServer() {
  const runtime = readRuntime();
  if (!runtime) {
    console.log('[课堂展示] 没有找到由新版启动器放在后台的服务。');
    return 0;
  }
  try {
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/shutdown`, {
      method: 'POST',
      headers: { 'x-world-sim-token': runtime.token },
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.error(`[停止失败] 后台服务没有接受停机请求（HTTP ${response.status}）。${text.slice(0, 160)}`);
      return 1;
    }
    for (let i = 0; i < 30; i += 1) {
      await sleep(200);
      if (!(await readHealth(runtime.port, 500))) break;
    }
    removeRuntime();
    console.log(`[课堂展示] 已停止后台服务（原先的地址 127.0.0.1:${runtime.port}）。`);
    console.log('  已经打开的页面需要重新启动课堂展示才能继续读取；存档仍保留在 data/saves/world.sqlite。');
    return 0;
  } catch {
    // 进程已经不在了，清理过期的运行标记即可。
    removeRuntime();
    console.log('[课堂展示] 后台服务已经不在运行，已清理运行标记。');
    return 0;
  }
}

async function chooseFreePort() {
  for (let port = DEFAULT_PORT; port < DEFAULT_PORT + 30 && port <= 65535; port += 1) {
    if (await isPortFree(port)) return port;
  }
  return ephemeralPort();
}

async function main() {
  for (const required of [entry, page]) {
    if (!fs.existsSync(required)) {
      console.error(`[启动失败] 缺少构建产物：${required}`);
      console.error('请用完整课堂包（带 dist 目录），或在源码仓库运行 npm run build。');
      process.exit(1);
    }
  }
  fs.mkdirSync(savesDir, { recursive: true });

  // 普通启动：先找已经在这份课堂包里运行的服务，端口换了也不另起一份。
  if (!fresh) {
    const candidates = [];
    const previous = readRuntime();
    if (previous) candidates.push(previous.port);
    if (!candidates.includes(DEFAULT_PORT)) candidates.push(DEFAULT_PORT);
    for (const port of candidates) {
      const health = await readHealth(port);
      if (!health) continue;
      const url = `http://127.0.0.1:${port}/`;
      console.log('');
      console.log(`[课堂展示] 已经在运行，直接复用：${url}`);
      console.log(`  当前世界：第 ${health.tick} 小时 · ${health.population} 人正在活着。`);
      console.log('  如果旧标签页打不开，用这个地址刷新或新开即可。');
      openBrowser(url);
      return;
    }
  }

  let dbPath;
  let saveLabel;
  if (fresh) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
    dbPath = path.join(savesDir, `classroom-fresh-${stamp}.sqlite`);
    saveLabel = '全新世界（默认种子，5,000 人）';
  } else {
    dbPath = path.join(savesDir, 'world.sqlite');
    saveLabel = fs.existsSync(dbPath) ? '课堂演示存档（会接着你上次的进度继续）' : '全新世界（尚无存档）';
  }

  const port = explicitPort ?? (await chooseFreePort());
  const url = `http://127.0.0.1:${port}/`;
  console.log('');
  console.log('══════════════════════════════════════════════════════');
  console.log('  未名河谷 · 课堂展示');
  console.log('══════════════════════════════════════════════════════');
  console.log(`Node.js : ${process.version}`);
  console.log(`存档    : ${saveLabel}`);
  console.log(`本机地址: ${path.relative(root, dbPath)}`);
  console.log('');
  console.log('正在启动本地服务器，请稍候…（第一次生成世界可能需要几秒）');

  const token = randomBytes(18).toString('hex');
  const instanceId = randomBytes(8).toString('hex');
  const stopChild = (signal) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      child.kill(signal);
    } catch {
      /* 已经退出 */
    }
  };
  let child;

  if (foreground) {
    child = spawn(process.execPath, [entry], {
      cwd: root,
      env: {
        ...process.env,
        WORLD_SIM_PORT: String(port),
        WORLD_SIM_DB: dbPath,
        WORLD_SIM_SEED: process.env.WORLD_SIM_SEED ?? '20261224',
        WORLD_SIM_CONTROL_TOKEN: token,
        WORLD_SIM_INSTANCE_ID: instanceId
      },
      stdio: 'inherit',
      windowsHide: false
    });
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
      try {
        process.on(signal, () => stopChild(signal));
      } catch {
        /* 某些平台没有该信号 */
      }
    }
    process.on('exit', () => stopChild('SIGTERM'));
  } else {
    fs.mkdirSync(logDir, { recursive: true });
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 4 * 1024 * 1024) {
      try {
        fs.renameSync(logFile, path.join(logDir, 'classroom-server.previous.log'));
      } catch {
        /* 旧的日志被占用就算了，继续追加 */
      }
    }
    const logFd = fs.openSync(logFile, 'a');
    fs.writeSync(logFd, `\n[launcher ${new Date().toISOString()}] starting port=${port} db=${path.relative(root, dbPath)}\n`);
    child = spawn(process.execPath, [entry], {
      cwd: root,
      detached: true,
      windowsHide: true,
      env: {
        ...process.env,
        WORLD_SIM_PORT: String(port),
        WORLD_SIM_DB: dbPath,
        WORLD_SIM_SEED: process.env.WORLD_SIM_SEED ?? '20261224',
        WORLD_SIM_CONTROL_TOKEN: token,
        WORLD_SIM_INSTANCE_ID: instanceId
      },
      stdio: ['ignore', logFd, logFd]
    });
    fs.closeSync(logFd);
    child.unref();
  }

  let exited = false;
  let exitCode = null;
  let exitSignal = null;
  child.once('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  let health = null;
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (exited) break;
    const observed = await readHealth(port, 1500, instanceId);
    if (observed) {
      health = observed;
      break;
    }
    await sleep(250);
  }

  if (!health) {
    stopChild('SIGTERM');
    console.error('');
    console.error('[启动失败] 服务器没有在 120 秒内就绪。');
    if (exited) console.error(`服务器退出码：${exitCode ?? '(无)'}，信号：${exitSignal ?? '(无)'}`);
    else console.error(`可尝试手动访问 ${url} 查看是否仍在生成世界。`);
    if (!foreground) {
      console.error(`启动日志：${logFile}`);
      const tail = tailLog();
      if (tail) console.error('--- 日志末尾 ---\n' + tail);
    }
    process.exit(1);
  }

  if (!foreground) {
    writeRuntime({
      pid: child.pid,
      port,
      url,
      token,
      instanceId,
      fresh,
      startedAt: new Date().toISOString(),
      packageRoot: root
    });
  }
  announce(url, health);
  openBrowser(url);

  if (!foreground) return;
  while (!exited) await sleep(300);
  if (exitCode !== 0 && exitSignal === null) {
    console.error(`[未名河谷] 服务器退出，返回值 ${exitCode}。`);
    process.exit(exitCode ?? 1);
  }
  console.log('[未名河谷] 服务器已停止。');
}

try {
  if (stopMode) process.exit(await stopServer());
  await main();
} catch (error) {
  console.error('[启动失败]', error?.message ?? error);
  process.exit(1);
}
