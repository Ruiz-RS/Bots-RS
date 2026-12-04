const logger = require('./logger');

const API_URL = 'https://lavalink-list.ajieblogs.eu.org/All';
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

// Lista de nodos v4 de alta disponibilidad verificados y probados
const VERIFIED_FALLBACK_NODES = [
    { host: "lavalink.jirayu.net", port: 443, password: "youshallnotpass", secure: true, version: "v4" },
    { host: "lavalink-v4.triniumhost.com", port: 443, password: "free", secure: true, version: "v4" },
    { host: "lava-v4.millohost.my.id", port: 443, password: "https://discord.gg/mjS5J2K3ep", secure: true, version: "v4" },
    { host: "lavalinkv4.serenetia.com", port: 443, password: "https://seretia.link/discord", secure: true, version: "v4" },
    { host: "lavalink.nazha.online", port: 443, password: "nazhafreelava", secure: true, version: "v4" },
];

class PublicNodeProvider {
    constructor() {
        this.nodes = [...VERIFIED_FALLBACK_NODES];
        this.currentIndex = 0;
        this.refreshInterval = null;
    }

    async fetchNodes() {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

            const response = await fetch(API_URL, { signal: controller.signal });
            clearTimeout(timeout);

            if (!response.ok) {
                throw new Error(`API returned ${response.status}`);
            }

            const data = await response.json();
            if (Array.isArray(data)) {
                const secureV4Nodes = data.filter(node =>
                    node.version === 'v4' && node.host && node.port && node.password && node.secure === true
                );

                if (secureV4Nodes.length > 0) {
                    this.nodes = secureV4Nodes;
                    logger.info(`Fetched ${secureV4Nodes.length} public Lavalink v4 SSL nodes`);
                    return true;
                }
            }
        } catch (error) {
            logger.debug(`Could not refresh dynamic node list (${error.message}), using verified fallback nodes.`);
        }

        this.nodes = [...VERIFIED_FALLBACK_NODES];
        return true;
    }

    getNextNode() {
        const pool = this.nodes.length > 0 ? this.nodes : VERIFIED_FALLBACK_NODES;
        const node = pool[this.currentIndex % pool.length];
        this.currentIndex = (this.currentIndex + 1) % pool.length;

        return {
            host: node.host,
            port: node.port,
            authorization: node.password,
            secure: node.secure !== false,
            id: 'main-node',
            retryAmount: 5,
            retryDelay: 3000,
        };
    }

    hasNodes() {
        return true;
    }

    startAutoRefresh() {
        if (this.refreshInterval) return;

        this.refreshInterval = setInterval(() => {
            this.fetchNodes();
        }, REFRESH_INTERVAL_MS);
    }

    destroy() {
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = null;
        }
    }
}

module.exports = PublicNodeProvider;
