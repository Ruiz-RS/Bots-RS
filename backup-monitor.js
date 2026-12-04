require('dotenv').config();
const { fork } = require('child_process');
const path = require('path');
const fs = require('fs');

const PRIMARY_HEALTH_URL = process.env.PRIMARY_HEALTH_URL || 'http://de2.nodaroo.fun:7833/health';
const PRIMARY_RESUME_URL = process.env.PRIMARY_RESUME_URL || 'http://de2.nodaroo.fun:7833/resume';
const FAILOVER_KEY = (process.env.TOKEN || '').slice(0, 16);
const CHECK_INTERVAL_MS = 5000;
const REQUEST_TIMEOUT_MS = 4000;
const FAIL_THRESHOLD = 3;    // ~15s caído para activar respaldo
const RECOVER_THRESHOLD = 3; // ~15s estable en Nodaroo para volver a modo espera

const STATE_FILE = path.join(__dirname, 'failover_state.json');

let isBackupActive = false;
let consecutiveFailures = 0;
let consecutiveRecoveries = 0;
let children = [];
let shuttingDown = false;

function log(msg) {
  const time = new Date().toLocaleTimeString('es-MX', { hour12: false });
  console.log(`[${time}] ${msg}`);
}

function saveFailoverState(data) {
  try {
    if (data && data.voiceChannelId && data.lastSong) {
      fs.writeFileSync(STATE_FILE, JSON.stringify({
        guildId: data.guildId,
        voiceChannelId: data.voiceChannelId,
        textChannelId: data.textChannelId,
        lastSong: data.lastSong,
        updatedAt: Date.now(),
      }, null, 2));
    }
  } catch {}
}

function spawnBot(name, scriptPath, extraEnv = {}) {
  log(`[RESPALDO] Iniciando ${name}...`);
  const child = fork(scriptPath, [], {
    cwd: __dirname,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
  });

  child.on('exit', (code, signal) => {
    if (!isBackupActive || shuttingDown) return;
    log(`[RESPALDO] ${name} terminó (código: ${code}, señal: ${signal}). Reiniciando en 5s...`);
    setTimeout(() => {
      if (isBackupActive && !shuttingDown) {
        children = children.filter(c => c !== child);
        children.push(spawnBot(name, scriptPath, extraEnv));
      }
    }, 5000);
  });

  return child;
}

function activateBackup() {
  if (isBackupActive) return;
  isBackupActive = true;
  consecutiveRecoveries = 0;
  log('🚨 [ANTI-CAÍDA] ¡Nodaroo caído o sin conexión! Activando bots de respaldo en el celular...');

  children.push(spawnBot('RS Music (Respaldo)', path.join(__dirname, 'src', 'index.js'), { BACKUP_MODE: 'true' }));
  setTimeout(() => {
    if (isBackupActive && !shuttingDown) {
      children.push(spawnBot('Anti-Spam (Respaldo)', path.join(__dirname, 'antispam', 'index.js')));
    }
  }, 5000);
}

function readFailoverState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return null;
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (Date.now() - (state.updatedAt || 0) > 10 * 60 * 1000) return null;
    return state;
  } catch {
    return null;
  }
}

function deactivateBackup() {
  if (!isBackupActive) return;
  isBackupActive = false;
  consecutiveFailures = 0;
  log('🔄 [ANTI-CAÍDA] Nodaroo recuperado y en línea. Volviendo a modo espera en el celular...');

  const stateToHandBack = readFailoverState();

  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {}
  }
  children = [];

  // Enviar la última canción y canal de voz a Nodaroo para que reanude sin usar /play
  if (stateToHandBack && stateToHandBack.voiceChannelId && stateToHandBack.lastSong) {
    setTimeout(async () => {
      try {
        const res = await fetch(PRIMARY_RESUME_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-failover-key': FAILOVER_KEY,
          },
          body: JSON.stringify(stateToHandBack),
        });
        if (res.ok) {
          log(`🎵 [ANTI-CAÍDA] Sesión devuelta a Nodaroo: "${stateToHandBack.lastSong}"`);
        }
      } catch (err) {
        log(`⚠️ [ANTI-CAÍDA] No se pudo transferir sesión a Nodaroo: ${err.message}`);
      }
    }, 1500);
  }
}

async function checkPrimary() {
  if (shuttingDown) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(PRIMARY_HEALTH_URL, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    if (data && data.alive && data.botReady) {
      saveFailoverState(data);
      consecutiveFailures = 0;

      if (isBackupActive) {
        consecutiveRecoveries++;
        log(`[ANTI-CAÍDA] Nodaroo respondió listo (${consecutiveRecoveries}/${RECOVER_THRESHOLD})...`);
        if (consecutiveRecoveries >= RECOVER_THRESHOLD) {
          deactivateBackup();
        }
      }
      return;
    }

    // El contenedor responde pero el bot no está conectado a Discord (ej. rate-limit 429)
    throw new Error('Bot en Nodaroo aún no conectado a Discord');
  } catch (err) {
    clearTimeout(timer);
    consecutiveRecoveries = 0;
    consecutiveFailures++;

    if (!isBackupActive) {
      log(`⚠️ [ANTI-CAÍDA] Falla detectada en Nodaroo (${consecutiveFailures}/${FAIL_THRESHOLD}): ${err.message}`);
      if (consecutiveFailures >= FAIL_THRESHOLD) {
        activateBackup();
      }
    }
  }
}

console.log('==================================================');
console.log('🛡️  Monitor Anti-Caída (Nodaroo -> Celular Termux)');
console.log(`📡 Vigilando: ${PRIMARY_HEALTH_URL}`);
console.log('==================================================');

checkPrimary();
setInterval(checkPrimary, CHECK_INTERVAL_MS);

function shutdown() {
  shuttingDown = true;
  deactivateBackup();
  setTimeout(() => process.exit(0), 1000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
