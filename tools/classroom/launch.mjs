#!/usr/bin/env node
/**
 * 未名河谷 · 课堂版启动器
 *
 * 零依赖：只使用 Node.js 自带模块。它负责：
 *   1. 用当前 Node（bootstrap 已确认 >= 24）启动已构建的本地服务器；
 *   2. 自动选一个空闲的本地端口，避免和别的程序冲突；
 *   3. 等服务器健康检查通过后，用默认浏览器打开观察台。
 *
 * 用法：node tools/classroom/launch.mjs [--fresh] [--no-open] [--port <port>]
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

const argv = process.argv.slice(2);
let fresh = false;
let noOpen = process.env.WORLD_SIM_CLASSROOM_NO_OPEN === '1';
let explicitPort = null;
for (let i = 0; i < argv.length; i += 1) {
  const arg = argv[i];
  if (arg === '--fresh') fresh = true;
  else if (arg === '--no-open') noOpen = true;
  else if (arg === '--port') {
    explicitPort = Number(argv[++i]);
    if (!Number.isInteger(explicitPort) || explicitPort < 1 || explicitPort > 65535) {
      console.error('[启动失败] --port 需要一个 1–65535 的整数。');
      process.exit(2);
    }
  } else if (arg === '--help' || arg === '-h') {
    console.log('用法: node tools/classroom/launch.mjs [--fresh] [--no-open] [--port <port>]');
    process.exit(0);
  } else {
    console.error(`[启动失败] 不认识的参数：${arg}`);
    process.exit(2);
  }
}

const entry = path.join(root, 'dist', 'src', 'server', 'index.js');
const page = path.join(root, 'dist', 'web', 'index.html');
for (const required of [entry, page]) {
  if (!fs.existsSync(required)) {
    console.error(`[启动失败] 缺少构建产物：${required}`);
    console.error('请用完整课堂包（带 dist 目录），或在源码仓库运行 npm run build。');
    process.exit(1);
  }
}

const savesDir = path.join(root, 'data', 'saves');
fs.mkdirSync(savesDir, { recursive: true });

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

function freePort() {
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const main = async () => {
  const port = explicitPort ?? (await freePort());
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

  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...process.env,
      WORLD_SIM_PORT: String(port),
      WORLD_SIM_DB: dbPath,
      WORLD_SIM_SEED: process.env.WORLD_SIM_SEED ?? '20261224'
    },
    stdio: 'inherit',
    windowsHide: false
  });

  let exited = false;
  let exitCode = null;
  let exitSignal = null;
  child.once('exit', (code, signal) => {
    exited = true;
    exitCode = code;
    exitSignal = signal;
  });

  const stopChild = (signal) => {
    if (exited) return;
    try {
      child.kill(signal);
    } catch {
      /* 已经退出 */
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
    try {
      process.on(signal, () => stopChild(signal));
    } catch {
      /* 某些平台没有该信号 */
    }
  }
  process.on('exit', () => stopChild('SIGTERM'));

  let health = null;
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (exited) break;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(1500)
      });
      if (response.ok) {
        health = await response.json();
        break;
      }
    } catch {
      /* 服务器还在启动 */
    }
    await sleep(400);
  }

  if (!health) {
    stopChild('SIGTERM');
    console.error('');
    console.error('[启动失败] 服务器没有在 120 秒内就绪。');
    if (exited) console.error(`服务器退出码：${exitCode ?? '(无)'}，信号：${exitSignal ?? '(无)'}`);
    else console.error(`可尝试手动访问 ${url} 查看是否仍在生成世界。`);
    process.exit(1);
  }

  console.log('');
  console.log('┌────────────────────────────────────────────────────┐');
  console.log('│  ✔ 未名河谷已经启动                                │');
  console.log('└────────────────────────────────────────────────────┘');
  console.log(`  浏览器打开： ${url}`);
  console.log(`  当前世界：   第 ${health.tick ?? '?'} 小时 · ${health.population ?? '?'} 人正在活着`);
  console.log('');
  console.log('  · 如果浏览器没有自动打开，请复制上面的网址到浏览器。');
  console.log('  · 请保持这个窗口开着；要结束演示时按 Ctrl+C，或直接关闭这个窗口。');
  console.log('');

  if (!noOpen) {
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

  while (!exited) await sleep(300);
  if (exitCode !== 0 && exitSignal === null) {
    console.error(`[未名河谷] 服务器退出，返回值 ${exitCode}。`);
    process.exit(exitCode ?? 1);
  }
  console.log('[未名河谷] 服务器已停止。');
};

main().catch((error) => {
  console.error('[启动失败]', error?.message ?? error);
  process.exit(1);
});
