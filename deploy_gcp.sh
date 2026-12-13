#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo " Bots RS - Despliegue Google Cloud e2-micro"
echo "=========================================="

# 1. Crear swap de 1 GB si no existe (evita OOM en VM e2-micro)
if [ ! -f /swapfile ]; then
    echo "[1/5] Creando swap de 1 GB..."
    sudo fallocate -l 1G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
else
    echo "[1/5] Swap ya configurado."
fi

# 2. Instalar dependencias del sistema y Node.js 22 LTS
echo "[2/5] Instalando git, curl y Node.js 22..."
sudo apt-get update -y
sudo apt-get install -y curl git
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d'.' -f1 | tr -d 'v')" -lt 20 ]; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

# 3. Instalar PM2 globalmente
if ! command -v pm2 >/dev/null 2>&1; then
    echo "[3/5] Instalando PM2..."
    sudo npm install -g pm2
else
    echo "[3/5] PM2 ya instalado."
fi

# 4. Clonar o actualizar repositorio
APP_DIR="$HOME/Bots-RS"
if [ -d "$APP_DIR/.git" ]; then
    echo "[4/5] Actualizando repositorio existente..."
    cd "$APP_DIR"
    git pull origin main
else
    echo "[4/5] Clonando https://github.com/Ruiz-RS/Bots-RS.git..."
    git clone https://github.com/Ruiz-RS/Bots-RS.git "$APP_DIR"
    cd "$APP_DIR"
fi

npm install --omit=dev

# 5. Validar .env
if [ ! -f "$APP_DIR/.env" ]; then
    cp "$APP_DIR/.env.example" "$APP_DIR/.env"
    echo ""
    echo "Falta configurar tus tokens en $APP_DIR/.env"
    echo "Editalo con: nano $APP_DIR/.env"
    echo "Y luego ejecuta:"
    echo "  cd $APP_DIR && pm2 start start.js --name bots-rs && pm2 save"
    exit 0
fi

echo "[5/5] Iniciando Bots RS con PM2..."
pm2 delete bots-rs >/dev/null 2>&1 || true
pm2 start start.js --name bots-rs
pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u "$USER" --hp "$HOME" >/dev/null 2>&1 || true

echo ""
echo "Despliegue completado. Logs en vivo: pm2 logs bots-rs"
