const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('volume')
        .setDescription('Ajusta el volumen de reproducción.')
        .setDescriptionLocalizations({
            'es-ES': 'Ajusta el volumen de reproducción.',
            'es-419': 'Ajusta el volumen de reproducción.',
        })
        .addIntegerOption(option =>
            option.setName('level')
                .setDescription('Nivel de volumen (1-100)')
                .setDescriptionLocalizations({
                    'es-ES': 'Nivel de volumen (1-100)',
                    'es-419': 'Nivel de volumen (1-100)',
                })
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(100)),
    async execute(interaction) {
        const { client, options } = interaction;

        const player = await requirePlayer(interaction);
        if (!player) return;

        const volume = options.getInteger('level');

        logger.cmd(`/volume ${volume} by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        // Set the volume
        await player.setVolume(volume);

        const lang = client.defaultLanguage;
        await interaction.reply({
            content: client.languageManager.get(lang, 'VOLUME_SET', volume),
            ephemeral: true,
        });

        // Update player controller to reflect volume change
        await client.playerController.updatePlayer(interaction.guild.id);
    },
};
