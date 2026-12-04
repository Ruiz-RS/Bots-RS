const { SlashCommandBuilder } = require('discord.js');
const { isLavalinkAvailable, handleLavalinkError } = require('../utils/interactionHelpers');
const { getValidVolume } = require('../utils/volumeValidator');
const { resolveLinkMetadata } = require('../utils/linkResolver');
const logger = require('../utils/logger');

const ALLOWED_EXTENSIONS = /\.(mp3|mp4|wav|ogg|m4a|webm|flac|aac|opus)$/i;

function isValidMediaAttachment(attachment) {
    if (!attachment) return false;
    const contentType = (attachment.contentType || '').toLowerCase();
    if (contentType.startsWith('audio/') || contentType.startsWith('video/')) return true;
    return ALLOWED_EXTENSIONS.test(attachment.name || '');
}

function cleanAttachmentTitle(filename) {
    if (!filename) return 'Archivo multimedia';
    return filename
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim() || filename;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Reproduce una cancion, enlace o archivo (.mp3/.mp4).')
        .setDescriptionLocalizations({
            'es-ES': 'Reproduce una canción, enlace o archivo (.mp3/.mp4).',
            'es-419': 'Reproduce una canción, enlace o archivo (.mp3/.mp4).',
        })
        .addStringOption(option =>
            option.setName('query')
                .setDescription('La cancion o enlace que deseas reproducir (URL o busqueda).')
                .setDescriptionLocalizations({
                    'es-ES': 'La canción o enlace que deseas reproducir (URL o búsqueda).',
                    'es-419': 'La canción o enlace que deseas reproducir (URL o búsqueda).',
                })
                .setRequired(false)
                .setMaxLength(500))
        .addAttachmentOption(option =>
            option.setName('archivo')
                .setDescription('Archivo de audio o video (.mp3, .mp4, .wav, etc.) para reproducir.')
                .setDescriptionLocalizations({
                    'es-ES': 'Archivo de audio o video (.mp3, .mp4, .wav, etc.) para reproducir.',
                    'es-419': 'Archivo de audio o video (.mp3, .mp4, .wav, etc.) para reproducir.',
                })
                .setRequired(false))
        .addBooleanOption(option =>
            option.setName('next')
                .setDescription('Anadir la cancion para reproducirla a continuacion en la cola.')
                .setDescriptionLocalizations({
                    'es-ES': 'Añadir la canción para reproducirla a continuación en la cola.',
                    'es-419': 'Añadir la canción para reproducirla a continuación en la cola.',
                })
                .setRequired(false)),
    async execute(interaction) {
        const { client, guild, member, options } = interaction;
        const query = options.getString('query');
        const attachment = options.getAttachment('archivo');
        const playNext = options.getBoolean('next') || false;
        const voiceChannel = member.voice.channel;
        const lang = client.defaultLanguage;

        try {
            if (!voiceChannel) {
                return await interaction.reply({ content: client.languageManager.get(lang, 'NOT_IN_VOICE'), ephemeral: true });
            }

            if (!query && !attachment) {
                return await interaction.reply({ content: client.languageManager.get(lang, 'PLAY_MISSING_INPUT'), ephemeral: true });
            }

            if (attachment && !isValidMediaAttachment(attachment)) {
                return await interaction.reply({ content: client.languageManager.get(lang, 'INVALID_ATTACHMENT'), ephemeral: true });
            }

            // Check if Lavalink is available
            if (!isLavalinkAvailable(client)) {
                return await interaction.reply({
                    content: client.languageManager.get(lang, 'LAVALINK_UNAVAILABLE'),
                    ephemeral: true
                });
            }

            await interaction.deferReply();
            logger.cmd(`/play "${query || attachment?.name}" by ${member.user.tag} in #${interaction.channel.name} (Guild: ${guild.name})`);
            let player = client.lavalink.getPlayer(guild.id);

            if (!player) {
                // Crear reproductor con volumen inicial al 100%
                player = client.lavalink.createPlayer({
                    guildId: guild.id,
                    voiceChannelId: voiceChannel.id,
                    textChannelId: interaction.channel.id,
                    selfDeaf: true,
                    selfMute: false,
                    volume: getValidVolume(process.env.DEFAULT_VOLUME, 100),
                });
            }

            // Check if the bot is in a different voice channel
            if (player.voiceChannelId && player.voiceChannelId !== voiceChannel.id) {
                return interaction.editReply({
                    content: client.languageManager.get(lang, 'ERROR_SAME_VOICE_CHANNEL'),
                    ephemeral: true,
                });
            }
            
            // Connect if not connected
            if (!player.connected) {
                player.connect();
            }

            let res = null;

            // 1. Si se envió un archivo adjunto (.mp3, .mp4, etc.), cargarlo en Lavalink
            if (attachment) {
                const attachRes = await player.search({
                    query: attachment.url,
                }, interaction.user).catch(() => null);

                if (attachRes?.tracks?.length) {
                    const track = attachRes.tracks[0];
                    if (track.info) {
                        const rawTitle = track.info.title || '';
                        if (!rawTitle || rawTitle === 'Unknown title' || rawTitle.startsWith('http')) {
                            track.info.title = cleanAttachmentTitle(attachment.name);
                        }
                        if (!track.info.author || track.info.author === 'Unknown' || track.info.author === 'Unknown artist') {
                            track.info.author = member.user.username;
                        }
                    }
                    res = attachRes;
                }
            }

            // 2. Si hay búsqueda de texto o URL (y no se cargó ya como único resultado, o además del adjunto)
            if (query) {
                let queryRes = await player.search({
                    query: query,
                }, interaction.user).catch(() => null);

                if ((!queryRes || !queryRes.tracks || !queryRes.tracks.length) && (query.startsWith('http://') || query.startsWith('https://'))) {
                    const resolved = await resolveLinkMetadata(query);
                    if (resolved && resolved.searchQuery) {
                        queryRes = await player.search({
                            query: resolved.searchQuery,
                        }, interaction.user).catch(() => null);
                    }
                }

                // 3. Respaldo automático en SoundCloud si YouTube no devolvió resultados
                if ((!queryRes || !queryRes.tracks || !queryRes.tracks.length) && !query.startsWith('http://') && !query.startsWith('https://')) {
                    const scQuery = `scsearch:${query.replace(/^(ytmsearch:|ytsearch:|scsearch:)/i, '').trim()}`;
                    queryRes = await player.search({
                        query: scQuery,
                    }, interaction.user).catch(() => null);
                }

                if (queryRes?.tracks?.length) {
                    if (res && res.tracks?.length) {
                        // Si se enviaron ambos (archivo + query), añadir el archivo primero y luego la búsqueda
                        player.queue.add(res.tracks[0], playNext ? 0 : undefined);
                        res = queryRes;
                    } else {
                        res = queryRes;
                    }
                }
            }

            if (!res || !res.tracks || !res.tracks.length) {
                return interaction.editReply({ content: client.languageManager.get(lang, 'NO_RESULTS') });
            }

            player.queue.add(
                res.loadType === "playlist" ? res.tracks : res.tracks[0],
                playNext ? 0 : undefined
            );

            if (!player.playing) {
                player.play();
            }

            let replyContent;
            if (res.loadType === "playlist") {
                const key = playNext ? 'PLAYLIST_ADDED_NEXT' : 'PLAYLIST_ADDED';
                replyContent = client.languageManager.get(lang, key, res.playlist?.title || 'Playlist');
            } else {
                const trackTitle = res.tracks[0].info?.title || client.languageManager.get(lang, 'UNKNOWN_TITLE');
                const key = playNext ? 'SONG_ADDED_NEXT' : 'SONG_ADDED';
                replyContent = client.languageManager.get(lang, key, trackTitle);
            }

            await interaction.editReply({ content: replyContent });

            // Send or update the player controller
            const existingMessageId = client.playerController.playerMessages.get(guild.id);
            if (existingMessageId) {
                await client.playerController.updatePlayer(guild.id);
            } else {
                await client.playerController.sendPlayer(interaction.channel, player);
            }
            
        } catch (error) {
            if (error.code === 10062) {
                logger.warn('Interaction expired for /play command');
                return;
            }
            logger.error('Error in play command:', error);
            await handleLavalinkError(interaction, error, client);
        }
    },
};
