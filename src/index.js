const path = require('path');
const http = require('http');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');
const { LavalinkManager } = require('lavalink-client');
const LanguageManager = require('./LanguageManager');
const PlayerController = require('./utils/PlayerController');
const LavalinkConnectionManager = require('./utils/LavalinkConnectionManager');
const PublicNodeProvider = require('./utils/PublicNodeProvider');
const searchSessions = require('./utils/searchSessions');
const { findAutoplayTracks } = require('./utils/autoplay');
const loadCommands = require('./handlers/commandHandler');
const registerEvents = require('./handlers/eventHandler');
const logger = require('./utils/logger');

const AUTOPLAY_TIMEOUT_MS = 15000;
const TRACK_END_CLEANUP_DELAY_MS = 500;

/**
 * Actualiza o elimina el estado (Voice Channel Status) del canal de voz
 */
async function updateVoiceChannelStatus(client, voiceChannelId, status) {
    if (!voiceChannelId) return;
    try {
        const text = (status || '').trim().substring(0, 100);
        const channel = client.channels.cache.get(voiceChannelId) || await client.channels.fetch(voiceChannelId).catch(() => null);
        if (channel && typeof channel.setStatus === 'function') {
            await channel.setStatus(text);
        } else {
            await client.rest.put(`/channels/${voiceChannelId}/voice-status`, {
                body: { status: text }
            });
        }
        logger.debug(`Voice channel status updated for ${voiceChannelId}: "${text}"`);
    } catch (e) {
        logger.debug(`Could not update voice status for ${voiceChannelId}: ${e.message}`);
    }
}

function isLocalLavalinkConfigured() {
    const host = process.env.LAVALINK_HOST;
    const port = process.env.LAVALINK_PORT;
    const password = process.env.LAVALINK_PASSWORD;
    return Boolean(host && host.trim() && port && port.trim() && password && password.trim());
}

async function getInitialNodes() {
    if (isLocalLavalinkConfigured()) {
        logger.info('Using local Lavalink server');
        return {
            mode: 'local',
            nodes: [{
                host: process.env.LAVALINK_HOST,
                port: parseInt(process.env.LAVALINK_PORT, 10),
                authorization: process.env.LAVALINK_PASSWORD,
                id: 'main-node',
                reconnectTimeout: 10000,
                reconnectTries: 3,
            }],
            provider: null,
        };
    }

    logger.info('No local Lavalink configured, fetching public Lavalink servers...');
    const provider = new PublicNodeProvider();
    const success = await provider.fetchNodes();

    if (!success || !provider.hasNodes()) {
        throw new Error('Failed to fetch public Lavalink nodes. Cannot start without a Lavalink server.');
    }

    provider.startAutoRefresh();
    const firstNode = provider.getNextNode();
    logger.warn('Using public Lavalink servers — search queries and track requests are sent to third-party servers');
    logger.info(`Selected public node: ${firstNode.secure ? 'wss' : 'ws'}://${firstNode.host}:${firstNode.port}`);

    return {
        mode: 'public',
        nodes: [firstNode],
        provider,
    };
}

function createClient() {
    const client = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildVoiceStates,
        ],
    });

    client.languageManager = new LanguageManager();
    client.defaultLanguage = process.env.DEFAULT_LANGUAGE || 'es';

    client.t = function (key, ...args) {
        return this.languageManager.get(this.defaultLanguage, key, ...args);
    };

    client.playerController = new PlayerController(client);
    client.activePlayers = new Map();
    client.autoplayEnabled = new Map();
    client.mode247 = new Map();
    client.lastMusicTrack = new Map();
    client.botUsedChannels = new Map();

    client.trackBotChannel = function (guildId, channelId) {
        if (!guildId || !channelId) return;
        if (!this.botUsedChannels.has(guildId)) {
            this.botUsedChannels.set(guildId, new Set());
        }
        this.botUsedChannels.get(guildId).add(channelId);
    };

    client.purgeBotMessages = async function (guildId, extraChannelId = null) {
        if (!guildId) return;
        const channelIds = new Set(this.botUsedChannels.get(guildId) || []);
        if (extraChannelId) channelIds.add(extraChannelId);

        const playerMsg = this.playerController.playerMessages.get(guildId);
        if (playerMsg?.channelId) channelIds.add(playerMsg.channelId);

        const player = this.lavalink?.getPlayer(guildId);
        if (player?.textChannelId) channelIds.add(player.textChannelId);

        await this.playerController.deletePlayer(guildId).catch(() => {});

        for (const chId of channelIds) {
            try {
                const channel = this.channels.cache.get(chId) || await this.channels.fetch(chId).catch(() => null);
                if (!channel || !channel.isTextBased()) continue;

                const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
                if (!fetched || fetched.size === 0) continue;

                const botMsgs = fetched.filter(m => m.author.id === this.user.id);
                if (botMsgs.size === 0) continue;

                if (botMsgs.size === 1) {
                    await botMsgs.first().delete().catch(() => {});
                } else {
                    await channel.bulkDelete(botMsgs, true).catch(async () => {
                        for (const [, msg] of botMsgs) {
                            await msg.delete().catch(() => {});
                        }
                    });
                }
            } catch {}
        }

        this.botUsedChannels.delete(guildId);
    };

    // Expone la función para actualizar y limpiar estados de canal de voz
    client.updateVoiceChannelStatus = (voiceChannelId, status) => updateVoiceChannelStatus(client, voiceChannelId, status);

    // Sin actividad en el perfil del bot según lo solicitado por el usuario
    client.updatePresence = function() {
        this.user.setPresence({
            activities: [],
            status: 'online',
        });
    };

    return client;
}

function cleanupGuildPlayer(client, guildId) {
    const active = client.activePlayers.get(guildId);
    if (active && active.voiceChannelId) {
        updateVoiceChannelStatus(client, active.voiceChannelId, '');
    }
    const player = client.lavalink.getPlayer(guildId);
    if (player && player.voiceChannelId) {
        updateVoiceChannelStatus(client, player.voiceChannelId, '');
    }
    client.purgeBotMessages(guildId).catch(() => {});
    client.activePlayers.delete(guildId);
    client.autoplayEnabled.delete(guildId);
    client.mode247.delete(guildId);
    client.lastMusicTrack.delete(guildId);
    client.updatePresence();
}

async function setupLavalink(client) {
    const { mode, nodes, provider } = await getInitialNodes();
    client.lavalinkMode = mode;
    client.publicNodeProvider = provider;

    client.lavalink = new LavalinkManager({
        nodes,
        sendToShard: (guildId, payload) => {
            const guild = client.guilds.cache.get(guildId);
            if (guild) guild.shard.send(payload);
        },
        autoSkip: true,
        playerOptions: {
            clientBasedPositionUpdateInterval: 1000,
            defaultSearchPlatform: process.env.DEFAULT_SEARCH_PLATFORM || "ytmsearch",
            onEmptyQueue: {
                autoPlayFunction: async (player, lastPlayedTrack) => {
                    const isAutoplay = client.autoplayEnabled.get(player.guildId);
                    const is247 = client.mode247.get(player.guildId);
                    if (!isAutoplay && !is247) return;

                    try {
                        const fallbackSeed = client.lastMusicTrack.get(player.guildId);
                        const tracks = await findAutoplayTracks(player, lastPlayedTrack, fallbackSeed);
                        if (!client.autoplayEnabled.get(player.guildId) && !client.mode247.get(player.guildId)) return;
                        if (!tracks.length) return;

                        for (const track of tracks) {
                            track.userData = { autoplay: true };
                        }
                        await player.queue.add(tracks);
                    } catch (err) {
                        logger.error('Autoplay failed:', err);
                    }
                },
            }
        },
    });

    client.lavalinkConnectionManager = new LavalinkConnectionManager(client);
    client.lavalinkConnectionManager.initialize();

    client.lavalink.nodeManager.on('connect', (node) => {
        client.lavalinkConnectionManager.onConnect(node);
    });

    client.lavalink.nodeManager.on('error', (node, error) => {
        client.lavalinkConnectionManager.onError(node, error);
    });

    client.lavalink.nodeManager.on('disconnect', (node, reason) => {
        client.lavalinkConnectionManager.onDisconnect(node, reason);
        for (const [guildId] of client.activePlayers.entries()) {
            const player = client.lavalink?.getPlayer(guildId);
            const chId = player?.textChannelId || client.playerController.playerMessages.get(guildId)?.channelId;
            if (chId) {
                notifyConnectionLoss(client, chId);
            }
        }
    });
}

function registerLavalinkEvents(client) {
    const queueEndTimeouts = new Map();

    // Cuando empieza una nueva canción (o cambian de canción)
    client.lavalink.on("trackStart", (player, track) => {
        if (queueEndTimeouts.has(player.guildId)) {
            clearTimeout(queueEndTimeouts.get(player.guildId));
            queueEndTimeouts.delete(player.guildId);
        }

        if (!client.autoplayEnabled.has(player.guildId)) {
            const autoplayDefault = process.env.AUTOPLAY_DEFAULT !== 'false';
            client.autoplayEnabled.set(player.guildId, autoplayDefault);
        }

        if (!client.mode247.has(player.guildId)) {
            const mode247Default = process.env.MODE_247_DEFAULT !== 'false';
            client.mode247.set(player.guildId, mode247Default);
        }

        if (track.info?.sourceName !== 'http' && track.info?.author && track.info.author !== 'Unknown') {
            client.lastMusicTrack.set(player.guildId, track);
        }

        client.playerController.updatePlayer(player.guildId);

        client.activePlayers.set(player.guildId, {
            title: track.info?.title,
            author: track.info?.author,
            artworkUrl: track.info?.artworkUrl,
            duration: track.info?.duration,
            startedAt: Date.now(),
            voiceChannelId: player.voiceChannelId,
        });

        // Mantener el perfil del bot limpio sin actividades
        client.updatePresence();

        // Actualizar el estado del canal de voz a la nueva canción
        const songName = `${track.info?.title || 'Música'}${track.info?.author ? ' - ' + track.info?.author : ''}`.trim();
        updateVoiceChannelStatus(client, player.voiceChannelId, `🎵 ${songName}`);

        // Si corre en modo respaldo (celular), guardar la pista actual para poder devolverla a Nodaroo al recuperarse
        if (process.env.BACKUP_MODE === 'true' && player.voiceChannelId && track.info?.title) {
            try {
                const stateFile = path.join(__dirname, '..', 'failover_state.json');
                fs.writeFileSync(stateFile, JSON.stringify({
                    guildId: player.guildId,
                    voiceChannelId: player.voiceChannelId,
                    textChannelId: player.textChannelId || null,
                    lastSong: `${track.info.title}${track.info.author ? ' ' + track.info.author : ''}`.trim(),
                    updatedAt: Date.now(),
                }, null, 2));
            } catch {}
        }

        logger.track(`Now playing: ${track.info?.title} — ${track.info?.author}`);
    });

    // Cuando termina una canción
    client.lavalink.on("trackEnd", (player, track, reason) => {
        logger.debug(`Track ended: ${track.info?.title} (reason: ${reason?.reason || reason})`);
        if (reason === "replaced" || reason === "stopped") return;

        setTimeout(() => {
            if (player.queue.current) {
                client.playerController.updatePlayer(player.guildId);
            } else if (!client.autoplayEnabled.get(player.guildId) && !client.mode247.get(player.guildId)) {
                // Si no hay más canciones sonando, limpiar el estado del canal de voz
                updateVoiceChannelStatus(client, player.voiceChannelId, '');
                cleanupGuildPlayer(client, player.guildId);
            }
        }, TRACK_END_CLEANUP_DELAY_MS);
    });

    // Cuando termina la cola completa
    client.lavalink.on("queueEnd", (player) => {
        const guildId = player.guildId;
        const isAutoplay = client.autoplayEnabled.get(guildId);
        const is247 = client.mode247.get(guildId);

        if (queueEndTimeouts.has(guildId)) {
            clearTimeout(queueEndTimeouts.get(guildId));
            queueEndTimeouts.delete(guildId);
        }

        if (is247 || isAutoplay) {
            const timeout = setTimeout(async () => {
                queueEndTimeouts.delete(guildId);

                const currentPlayer = client.lavalink.getPlayer(guildId);
                if (!currentPlayer || currentPlayer.queue.current || currentPlayer.playing) return;

                // En modo 24/7, intentar recuperar la reproducción automáticamente en lugar de salir
                if (client.mode247.get(guildId)) {
                    try {
                        const seed = client.lastMusicTrack.get(guildId);
                        let tracks = seed ? await findAutoplayTracks(currentPlayer, seed, seed) : [];
                        if (!tracks.length) {
                            const fallbackRes = await currentPlayer.search({ query: 'ytmsearch:lofi hip hop radio' }).catch(() => null);
                            if (fallbackRes?.tracks?.length) {
                                tracks = [fallbackRes.tracks[Math.floor(Math.random() * Math.min(5, fallbackRes.tracks.length))]];
                            }
                        }
                        if (tracks.length > 0) {
                            for (const t of tracks) t.userData = { autoplay: true };
                            await currentPlayer.queue.add(tracks);
                            if (!currentPlayer.playing) await currentPlayer.play();
                            return;
                        }
                    } catch (err) {
                        logger.warn(`24/7 recovery failed for guild ${guildId}: ${err.message}`);
                    }
                    // Mantener el reproductor vivo en el canal de voz en modo 24/7
                    return;
                }

                if (currentPlayer.voiceChannelId) {
                    updateVoiceChannelStatus(client, currentPlayer.voiceChannelId, '');
                }
                cleanupGuildPlayer(client, guildId);
            }, AUTOPLAY_TIMEOUT_MS);
            queueEndTimeouts.set(guildId, timeout);
            return;
        }

        // Limpiar el estado del canal de voz
        if (player.voiceChannelId) {
            updateVoiceChannelStatus(client, player.voiceChannelId, '');
        }
        cleanupGuildPlayer(client, guildId);
    });

    client.lavalink.on("trackStuck", (player, track, payload) => {
        logger.warn(`Track stuck: ${track?.info?.title} (threshold: ${payload.thresholdMs}ms)`);
    });

    client.lavalink.on("trackError", (player, track, payload) => {
        logger.error(`Track error: ${track?.info?.title} — ${payload.exception?.message || payload.error || 'Unknown error'}`);
    });
}

function setupShutdown(client) {
    const shutdown = async (signal) => {
        logger.info(`Received ${signal}, shutting down gracefully...`);

        // Limpiar el estado de los canales de voz y mensajes antes de apagarse
        for (const player of client.lavalink.players.values()) {
            if (player.voiceChannelId) {
                await updateVoiceChannelStatus(client, player.voiceChannelId, '');
            }
            await client.purgeBotMessages(player.guildId);
            await player.destroy();
        }

        client.lavalinkConnectionManager.destroy();

        if (client.publicNodeProvider) {
            client.publicNodeProvider.destroy();
        }

        searchSessions.destroy();

        for (const node of client.lavalink.nodeManager.nodes.values()) {
            await node.destroy();
        }

        await client.destroy();

        process.exit(0);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

function startHealthServer(client) {
    if (process.env.BACKUP_MODE === 'true') return null;
    const port = parseInt(process.env.HEALTH_PORT || process.env.SERVER_PORT || '0', 10);
    if (!port) return null;

    const failoverKey = (process.env.TOKEN || '').slice(0, 16);

    const server = http.createServer((req, res) => {
        if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
            const firstEntry = client.activePlayers.entries().next().value;
            let payload = {
                alive: true,
                botReady: Boolean(client.isBotReady && client.isReady()),
                uptime: Math.floor(process.uptime()),
                guildId: null,
                voiceChannelId: null,
                textChannelId: null,
                lastSong: null,
            };

            if (firstEntry) {
                const [guildId, info] = firstEntry;
                const player = client.lavalink?.getPlayer(guildId);
                payload.guildId = guildId;
                payload.voiceChannelId = player?.voiceChannelId || info.voiceChannelId || null;
                payload.textChannelId = player?.textChannelId || null;
                payload.lastSong = info.title ? `${info.title}${info.author ? ' ' + info.author : ''}`.trim() : null;
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(payload));
            return;
        }

        if (req.method === 'POST' && req.url === '/resume') {
            if (req.headers['x-failover-key'] !== failoverKey) {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
                return;
            }

            let body = '';
            req.on('data', chunk => {
                body += chunk;
                if (body.length > 8192) req.destroy();
            });
            req.on('end', async () => {
                try {
                    const state = JSON.parse(body || '{}');
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true }));
                    await resumePlaybackState(client, state);
                } catch (err) {
                    if (!res.headersSent) {
                        res.writeHead(400, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ ok: false, error: err.message }));
                    }
                }
            });
            return;
        }

        res.writeHead(404);
        res.end('Not found');
    });

    server.on('error', (err) => {
        logger.warn(`Health server error on port ${port}: ${err.message}`);
    });

    server.listen(port, '0.0.0.0', () => {
        logger.info(`[ANTI-CAÍDA] Health server activo en puerto ${port}`);
    });

    return server;
}

const resumeInProgress = new Set();
const lastLossAlert = new Map();

async function notifyConnectionLoss(client, textChannelId) {
    if (!textChannelId) return;
    const now = Date.now();
    const last = lastLossAlert.get(textChannelId) || 0;
    if (now - last < 15000) return;
    lastLossAlert.set(textChannelId, now);

    try {
        const channel = client.channels.cache.get(textChannelId)
            || await client.channels.fetch(textChannelId).catch(() => null);
        if (!channel || !channel.isTextBased()) return;

        // Eliminar alertas duplicadas recientes del bot si ya hay una
        const recent = await channel.messages.fetch({ limit: 15 }).catch(() => null);
        if (recent) {
            const oldAlerts = recent.filter(
                m => m.author.id === client.user.id && m.content.includes('el bot sufrio perdida de conexion')
            );
            for (const [, oldAlert] of oldAlerts) {
                await oldAlert.delete().catch(() => {});
            }
        }

        await channel.send({
            content: '@everyone el bot sufrio perdida de conexion, favor de conectarse y no se pierda la llamada',
            allowedMentions: { parse: ['everyone'] },
        });
    } catch (err) {
        logger.warn(`[ANTI-CAÍDA] No se pudo enviar alerta @everyone: ${err.message}`);
    }
}

async function resumePlaybackState(client, state) {
    if (!state?.guildId || !state?.voiceChannelId || !state?.lastSong) return;
    if (resumeInProgress.has(state.guildId)) return;
    resumeInProgress.add(state.guildId);

    try {
        // Esperar a que el bot y Lavalink estén completamente conectados
        for (let i = 0; i < 20; i++) {
            const connectedNodes = [...client.lavalink.nodeManager.nodes.values()].filter(n => n.connected);
            if (client.isBotReady && connectedNodes.length > 0 && client.lavalinkConnectionManager?.isAvailable?.()) {
                break;
            }
            await new Promise(r => setTimeout(r, 1000));
        }

        // Pequeña pausa de estabilización para que el nodo Lavalink acepte búsquedas
        await new Promise(r => setTimeout(r, 1200));

        const existing = client.lavalink.getPlayer(state.guildId);
        if (existing && existing.playing) return;

        logger.info(`[ANTI-CAÍDA] Reanudando música en canal ${state.voiceChannelId}: "${state.lastSong}"`);
        const player = existing || client.lavalink.createPlayer({
            guildId: state.guildId,
            voiceChannelId: state.voiceChannelId,
            textChannelId: state.textChannelId || undefined,
            selfDeaf: true,
            selfMute: false,
            volume: parseInt(process.env.DEFAULT_VOLUME || '100', 10),
        });

        if (!player.connected) {
            await player.connect();
        }
        client.mode247.set(state.guildId, true);
        client.autoplayEnabled.set(state.guildId, true);
        client.trackBotChannel?.(state.guildId, state.textChannelId);

        let res = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            res = await player.search({ query: state.lastSong }).catch(() => null);
            if (!res?.tracks?.length) {
                res = await player.search({ query: `scsearch:${state.lastSong}` }).catch(() => null);
            }
            if (res?.tracks?.length) break;
            await new Promise(r => setTimeout(r, 1500));
        }

        if (res?.tracks?.length) {
            await player.queue.add(res.tracks[0]);
            if (!player.playing) await player.play();

            if (state.textChannelId) {
                const textChannel = client.channels.cache.get(state.textChannelId)
                    || await client.channels.fetch(state.textChannelId).catch(() => null);
                if (textChannel) {
                    await notifyConnectionLoss(client, state.textChannelId);
                    await client.playerController.sendPlayer(textChannel, player).catch(() => {});
                }
            }
        }
    } catch (err) {
        logger.warn(`[ANTI-CAÍDA] No se pudo reanudar estado previo: ${err.message}`);
    } finally {
        resumeInProgress.delete(state.guildId);
    }
}

async function resumeFromFailoverIfNeeded(client) {
    if (process.env.BACKUP_MODE !== 'true') return;
    const stateFile = path.join(__dirname, '..', 'failover_state.json');
    if (!fs.existsSync(stateFile)) return;

    try {
        const raw = fs.readFileSync(stateFile, 'utf8');
        const state = JSON.parse(raw);
        if (Date.now() - (state.updatedAt || 0) > 10 * 60 * 1000) return;
        await resumePlaybackState(client, state);
    } catch (err) {
        logger.warn(`[ANTI-CAÍDA] No se pudo leer failover_state.json: ${err.message}`);
    }
}

async function bootstrap() {
    const client = createClient();
    client.isBotReady = false;
    await setupLavalink(client);
    registerLavalinkEvents(client);
    loadCommands(client);
    registerEvents(client);
    setupShutdown(client);

    client.once('clientReady', () => {
        client.isBotReady = true;
        resumeFromFailoverIfNeeded(client);
    });

    startHealthServer(client);
    await client.login(process.env.TOKEN);
}

process.on('unhandledRejection', (error) => {
    logger.error('Unhandled promise rejection:', error);
});

process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception:', error);
});

bootstrap().catch(err => {
    logger.error('Failed to start bot:', err);
    process.exit(1);
});
