const { SlashCommandBuilder } = require('discord.js');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('queue')
        .setDescription('Muestra la cola de canciones.').setDescriptionLocalizations({'es-ES':'Muestra la cola de canciones.','es-419':'Muestra la cola de canciones.'}),
    async execute(interaction) {
        const { client } = interaction;
        const { requirePlayer } = require('../utils/interactionHelpers');
        const { createPaginatedQueueResponse } = require('../utils/PlayerActions');

        const player = await requirePlayer(interaction, { requireQueue: true });
        if (!player) return;

        logger.cmd(`/queue by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        const queueResponse = createPaginatedQueueResponse(client, player, 1);
        return interaction.reply(queueResponse);
    },
}; 