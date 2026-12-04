const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const { skipWithAutoplay } = require('../utils/PlayerActions');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('skip')
        .setDescription('Salta la cancion actual.')
        .setDescriptionLocalizations({
            'es-ES': 'Salta la canción actual.',
            'es-419': 'Salta la canción actual.',
        }),
    async execute(interaction) {
        const { client } = interaction;
        const lang = client.defaultLanguage;

        const player = await requirePlayer(interaction);
        if (!player) return;

        logger.cmd(`/skip by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        await interaction.deferReply({ ephemeral: true });
        const skipped = await skipWithAutoplay(client, player);

        return interaction.editReply({
            content: client.languageManager.get(lang, skipped ? 'SONG_SKIPPED' : 'QUEUE_EMPTY'),
        });
    },
};