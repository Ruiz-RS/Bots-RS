const fs = require('fs');
const path = require('path');

const FILE_PATH = path.join(__dirname, 'config.json');

function loadAll() {
  if (!fs.existsSync(FILE_PATH)) return {};
  try {
    const raw = fs.readFileSync(FILE_PATH, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch (err) {
    console.error('No se pudo leer config.json, se usará configuración vacía:', err);
    return {};
  }
}

function saveAll(data) {
  try {
    fs.writeFileSync(FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Error al guardar config.json:', err);
  }
}

function getGuildConfig(guildId) {
  const all = loadAll();
  return all[guildId] || null;
}

function setGuildConfig(guildId, config) {
  const all = loadAll();
  all[guildId] = config;
  saveAll(all);
}

function deleteGuildConfig(guildId) {
  const all = loadAll();
  delete all[guildId];
  saveAll(all);
}

module.exports = { getGuildConfig, setGuildConfig, deleteGuildConfig };
