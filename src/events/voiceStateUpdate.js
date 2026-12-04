const { Events } = require('discord.js');
const searchSessions = require('../utils/searchSessions');

// Keep track of disconnect timers per guild
const emptyChannelTimeouts = new Map();
const EMPTY_CHANNEL_TIMEOUT_MS = parseInt(process.env.EMPTY_CHANNEL_DESTROY_MS || "60000", 10);

module.exports = {
    emptyChannelTimeouts,
    name: Events.VoiceStateUpdate,
    async execute(oldState, newState) {
        const client = oldState.client;
        const botId = client.user.id;

        // --- 1. Bot desconectado o movido de canal de voz ---------------------------------
        if (oldState.id === botId) {
            const guildId = oldState.guild.id;

            // El bot cambió o salió del canal de voz anterior: limpiar el estado de ese canal
            if (oldState.channelId && oldState.channelId !== newState.channelId) {
                if (client.updateVoiceChannelStatus) {
                    client.updateVoiceChannelStatus(oldState.channelId, '');
                }
            }

            // El bot fue movido a otro canal de voz: reactivar 24/7 y estado en el nuevo canal
            if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
                if (emptyChannelTimeouts.has(guildId)) {
                    clearTimeout(emptyChannelTimeouts.get(guildId));
                    emptyChannelTimeouts.delete(guildId);
                }

                const player = client.lavalink.getPlayer(guildId);
                if (player) {
                    player.voiceChannelId = newState.channelId;

                    if (process.env.MODE_247_DEFAULT !== 'false' || client.mode247.get(guildId)) {
                        client.mode247.set(guildId, true);
                        client.autoplayEnabled.set(guildId, true);
                    }

                    const active = client.activePlayers.get(guildId);
                    if (active) {
                        active.voiceChannelId = newState.channelId;
                        const songName = `${active.title || 'Música'}${active.author ? ' - ' + active.author : ''}`.trim();
                        if (client.updateVoiceChannelStatus) {
                            client.updateVoiceChannelStatus(newState.channelId, `🎵 ${songName}`);
                        }
                    }

                    if (player.paused) {
                        await player.resume().catch(() => {});
                    }

                    setTimeout(() => client.playerController.updatePlayer(guildId).catch(() => {}), 300);
                }
                return;
            }

            // El bot salió completamente de voz
            if (oldState.channelId && !newState.channelId) {

                const player = client.lavalink.getPlayer(guildId);
                if (player) {
                    if (client.updateVoiceChannelStatus && player.voiceChannelId) {
                        client.updateVoiceChannelStatus(player.voiceChannelId, '');
                    }
                    player.destroy();
                }

                await client.purgeBotMessages(guildId).catch(() => {});
                searchSessions.cleanupGuildSessions(guildId);
                
                client.activePlayers.delete(guildId);
                client.autoplayEnabled.delete(guildId);
                client.mode247.delete(guildId);
                client.lastMusicTrack.delete(guildId);
                client.updatePresence();

                if (emptyChannelTimeouts.has(guildId)) {
                    clearTimeout(emptyChannelTimeouts.get(guildId));
                    emptyChannelTimeouts.delete(guildId);
                }
            }
            return;
        }

        // --- 2. Usuarios saliendo del canal del bot -----------------------------------------
        const botMember = oldState.guild.members.me;
        if (!botMember || !botMember.voice.channel) return;

        const botChannel = botMember.voice.channel;

        if (
            oldState.channelId !== botChannel.id &&
            newState.channelId !== botChannel.id
        ) {
            return;
        }

        const guildId = botChannel.guild.id;
        const nonBotMembers = botChannel.members.filter((m) => !m.user.bot);

        if (nonBotMembers.size === 0) {
            // En modo 24/7 el bot nunca abandona el canal por estar vacío
            if (client.mode247?.get(guildId)) {
                return;
            }
            if (!emptyChannelTimeouts.has(guildId)) {
                const timeout = setTimeout(async () => {
                    emptyChannelTimeouts.delete(guildId);

                    // Limpiar el estado del canal de voz antes de abandonar
                    if (client.updateVoiceChannelStatus && botChannel) {
                        client.updateVoiceChannelStatus(botChannel.id, '');
                    }

                    const player = client.lavalink.getPlayer(guildId);
                    if (player) {
                        if (client.updateVoiceChannelStatus && player.voiceChannelId) {
                            client.updateVoiceChannelStatus(player.voiceChannelId, '');
                        }
                        player.destroy();
                    }

                    await client.purgeBotMessages(guildId).catch(() => {});
                    searchSessions.cleanupGuildSessions(guildId);
                    
                    client.activePlayers.delete(guildId);
                    client.autoplayEnabled.delete(guildId);
                    client.updatePresence();
                }, EMPTY_CHANNEL_TIMEOUT_MS);

                emptyChannelTimeouts.set(guildId, timeout);
            }
        } else {
            if (emptyChannelTimeouts.has(guildId)) {
                clearTimeout(emptyChannelTimeouts.get(guildId));
                emptyChannelTimeouts.delete(guildId);
            }
        }
    },
};
