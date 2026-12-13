const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { formatDuration } = require('./embeds');
const logger = require('./logger');

class PlayerController {
    constructor(client) {
        this.client = client;
        this.playerMessages = new Map(); // Guild ID -> Message ID
        this.sendingPlayers = new Set(); // Lock para evitar botoneras duplicadas
    }

    createPlayerEmbed(player, track) {
        const lang = this.client.defaultLanguage;
        const title = track.info?.title || 'Sin título';
        const uri = track.info?.uri || null;
        const author = track.info?.author || 'Desconocido';
        const duration = formatDuration(track.info?.duration || 0);
        const queueCount = player.queue.tracks.length;

        const requesterText = track.userData?.autoplay
            ? this.client.languageManager.get(lang, 'AUTOPLAY_REQUESTER')
            : track.userData?.requester
                ? `<@${track.userData.requester.id}>`
                : 'RS Music';

        const titleLine = uri ? `### [${title}](${uri})` : `### ${title}`;
        const description = [
            titleLine,
            `${author}  ·  \`${duration}\``,
            '',
            `**Cola:** \`${queueCount}\`  ·  **${this.client.languageManager.get(lang, 'PLAYER_REQUESTED_BY')}:** ${requesterText}`,
        ].join('\n');

        const footerParts = [this.client.languageManager.get(lang, 'PLAYER_VOLUME', player.volume)];
        if (player.repeatMode && player.repeatMode !== 'off') {
            footerParts.push(
                player.repeatMode === 'track'
                    ? `Bucle: ${this.client.languageManager.get(lang, 'LOOP_STATUS_TRACK')}`
                    : `Bucle: ${this.client.languageManager.get(lang, 'LOOP_STATUS_QUEUE')}`
            );
        }
        if (this.client.autoplayEnabled.get(player.guildId)) {
            footerParts.push(this.client.languageManager.get(lang, 'AUTOPLAY_STATUS'));
        }
        if (this.client.mode247?.get(player.guildId)) {
            footerParts.push(this.client.languageManager.get(lang, 'MODE_247_STATUS'));
        }

        const embed = new EmbedBuilder()
            .setColor(0x9333EA)
            .setAuthor({ name: this.client.languageManager.get(lang, 'PLAYER_TITLE') })
            .setDescription(description)
            .setThumbnail(track.info?.artworkUrl || null)
            .setFooter({ text: footerParts.join('  •  ') })
            .setTimestamp();

        return embed;
    }

    createPlayerButtons(player) {
        const isPaused = player.paused;
        const loopIcon = player.repeatMode === 'track' ? '🔂' : player.repeatMode === 'queue' ? '🔁' : '➡️';
        
        const row1 = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('player:back')
                    .setEmoji('⏮️')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('player:playpause')
                    .setEmoji(isPaused ? '▶️' : '⏸️')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId('player:skip')
                    .setEmoji('⏭️')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('player:stop')
                    .setEmoji('⏹️')
                    .setStyle(ButtonStyle.Danger)
            );

        const row2 = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('player:shuffle')
                    .setEmoji('🔀')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('player:loop')
                    .setEmoji(loopIcon)
                    .setStyle(player.repeatMode !== 'off' ? ButtonStyle.Success : ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('player:queue')
                    .setEmoji('📜')
                    .setStyle(ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('player:clear')
                    .setEmoji('🗑️')
                    .setStyle(ButtonStyle.Secondary)
            );

        return [row1, row2];
    }

    async sendPlayer(channel, player) {
        const track = player.queue.current;
        if (!track) return;

        if (this.sendingPlayers.has(player.guildId)) {
            return this.updatePlayer(player.guildId);
        }
        this.sendingPlayers.add(player.guildId);

        try {
            // Verificar si ya existen botoneras anteriores del bot y eliminar las que ya no funcionan
            try {
                const recent = await channel.messages.fetch({ limit: 25 }).catch(() => null);
                if (recent) {
                    const oldPanels = recent.filter(
                        m => m.author.id === this.client.user.id && m.components && m.components.length > 0
                    );
                    for (const [, oldMsg] of oldPanels) {
                        await oldMsg.delete().catch(() => {});
                    }
                }
            } catch {}

            const embed = this.createPlayerEmbed(player, track);
            const components = this.createPlayerButtons(player);

            const message = await channel.send({ embeds: [embed], components });
            this.playerMessages.set(player.guildId, {
                messageId: message.id,
                channelId: channel.id,
            });
            return message;
        } finally {
            this.sendingPlayers.delete(player.guildId);
        }
    }

    async updatePlayer(guildId) {
        const player = this.client.lavalink.getPlayer(guildId);
        if (!player || !player.queue.current) return;

        const playerMessage = this.playerMessages.get(guildId);
        if (!playerMessage) return;

        const channel = this.client.channels.cache.get(playerMessage.channelId);
        if (!channel) return;

        try {
            const message = channel.messages.cache.get(playerMessage.messageId)
                || await channel.messages.fetch(playerMessage.messageId);
            const embed = this.createPlayerEmbed(player, player.queue.current);
            const components = this.createPlayerButtons(player);
            
            await message.edit({ embeds: [embed], components });
        } catch (error) {
            logger.error('Error updating player:', error);
            this.playerMessages.delete(guildId);
        }
    }

    async deletePlayer(guildId) {
        const playerMessage = this.playerMessages.get(guildId);
        if (!playerMessage) return;

        const channel = this.client.channels.cache.get(playerMessage.channelId);
        if (channel) {
            try {
                const message = await channel.messages.fetch(playerMessage.messageId);
                await message.delete();
            } catch (error) {
                // We can ignore errors here, as the message might have been deleted manually.
            }
        }

        this.playerMessages.delete(guildId);
    }

}

module.exports = PlayerController; 