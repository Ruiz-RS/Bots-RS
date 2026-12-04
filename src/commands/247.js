const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('24-7')
        .setDescription('Activa o desactiva el modo radio 24/7 sin interrupciones.')
        .setDescriptionLocalizations({
            'es-ES': 'Activa o desactiva el modo radio 24/7 sin interrupciones.',
            'es-419': 'Activa o desactiva el modo radio 24/7 sin interrupciones.',
        }),
    async execute(interaction) {
        const { client } = interaction;
        const player = await requirePlayer(interaction);
        if (!player) return;

        logger.cmd(`/24-7 by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        const guildId = interaction.guild.id;
        const newState = !client.mode247.get(guildId);
        client.mode247.set(guildId, newState);

        // Al activar modo 24/7, asegurar que el autoplay también esté encendido
        if (newState && !client.autoplayEnabled.get(guildId)) {
            client.autoplayEnabled.set(guildId, true);
            if (player.repeatMode !== 'off') {
                player.setRepeatMode('off');
            }
        }

        setTimeout(() => client.playerController.updatePlayer(guildId).catch(() => {}), 100);

        return interaction.reply({
            content: client.t(newState ? 'MODE_247_ENABLED' : 'MODE_247_DISABLED'),
            ephemeral: true,
        });
    },
};
