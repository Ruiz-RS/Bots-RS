const { SlashCommandBuilder } = require('discord.js');
const searchSessions = require('../utils/searchSessions');
const { isLavalinkAvailable, handleLavalinkError } = require('../utils/interactionHelpers');
const { createSearchEmbed, createSearchComponents } = require('../utils/embeds');
const { getValidVolume } = require('../utils/volumeValidator');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('search')
        .setDescription('Busca música y selecciona canciones para la cola.')
        .setDescriptionLocalizations({
            'es-ES': 'Busca música y selecciona canciones para la cola.',
            'es-419': 'Busca música y selecciona canciones para la cola.',
        })
        .addStringOption(option =>
            option.setName('query')
                .setDescription('Término de búsqueda musical (máx. 200 caracteres).')
                .setDescriptionLocalizations({
                    'es-ES': 'Término de búsqueda musical (máx. 200 caracteres).',
                    'es-419': 'Término de búsqueda musical (máx. 200 caracteres).',
                })
                .setRequired(true)
                .setMaxLength(200)),
    async execute(interaction) {
        const { client, guild, member, options } = interaction;
        const query = options.getString('query');
        const voiceChannel = member.voice.channel;
        const lang = client.defaultLanguage;

        try {
            if (!voiceChannel) {
                return await interaction.reply({
                    content: client.languageManager.get(lang, 'NOT_IN_VOICE'),
                    ephemeral: true
                });
            }

            if (!isLavalinkAvailable(client)) {
                return await interaction.reply({
                    content: client.languageManager.get(lang, 'LAVALINK_UNAVAILABLE'),
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });

            let player = client.lavalink.getPlayer(guild.id);
            if (!player) {
                player = client.lavalink.createPlayer({
                    guildId: guild.id,
                    voiceChannelId: voiceChannel.id,
                    textChannelId: interaction.channel.id,
                    selfDeaf: true,
                    selfMute: false,
                    volume: getValidVolume(process.env.DEFAULT_VOLUME, 100),
                });
            }

            if (player.voiceChannelId && player.voiceChannelId !== voiceChannel.id) {
                return interaction.editReply({
                    content: client.languageManager.get(lang, 'ERROR_SAME_VOICE_CHANNEL'),
                    ephemeral: true,
                });
            }

            const searchPlatform = process.env.DEFAULT_SEARCH_PLATFORM || 'ytmsearch';
            const res = await player.search({
                query: query,
                source: searchPlatform
            }, interaction.user);

            if (!res || !res.tracks.length) {
                return interaction.editReply({
                    content: client.languageManager.get(lang, 'NO_RESULTS'),
                    ephemeral: true
                });
            }

            const tracks = res.tracks.slice(0, 10);
            const embed = createSearchEmbed(tracks, query, interaction.user, client);
            const components = createSearchComponents(tracks, client);

            const message = await interaction.editReply({
                embeds: [embed],
                components: components,
                ephemeral: true
            });

            searchSessions.create(interaction.user.id, {
                tracks: tracks,
                player: player,
                messageId: message.id,
                channelId: interaction.channel.id,
                voiceChannelId: voiceChannel.id,
                guildId: guild.id,
            });

            logger.cmd(`/search "${query}" returned ${tracks.length} results for ${member.user.tag}`);

        } catch (error) {
            logger.error('Error in search command:', error);
            await handleLavalinkError(interaction, error, client);
        }
    },
};
