require('dotenv').config();
const { fork } = require('child_process');
const path = require('path');

console.log('==================================================');
console.log('🚀 Supervisor Multi-Bot (RS Music + Anti-Spam)...');
console.log('==================================================');

function startProcess(name, scriptPath) {
  console.log(`[SUPERVISOR] Iniciando ${name}...`);
  const child = fork(scriptPath, [], {
    cwd: __dirname,
    env: process.env,
    stdio: 'inherit',
  });

  child.on('error', (err) => {
    console.error(`[SUPERVISOR] Error en proceso ${name}:`, err);
  });

  child.on('exit', (code, signal) => {
    console.warn(`[SUPERVISOR] ${name} finalizó (código: ${code}, señal: ${signal}). Reiniciando en 5s...`);
    setTimeout(() => startProcess(name, scriptPath), 5000);
  });

  return child;
}

// 1. Iniciar RS Music
startProcess('RS Music', path.join(__dirname, 'src', 'index.js'));

// 2. Iniciar Anti-Spam RS con desfase de 7 segundos para evitar saturación de tasa simultánea
setTimeout(() => {
  startProcess('Anti-Spam', path.join(__dirname, 'antispam', 'index.js'));
}, 7000);
