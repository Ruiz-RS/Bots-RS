const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const { buildFilterResponse } = require('../interactions/filterNavigation');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('filter')
        .setDescription('Aplica efectos de audio y ecualizador a la música.').setDescriptionLocalizations({'es-ES':'Aplica efectos de audio y ecualizador a la música.','es-419':'Aplica efectos de audio y ecualizador a la música.'}),
    async execute(interaction) {
        const { client } = interaction;

        const player = await requirePlayer(interaction);
        if (!player) return;

        logger.cmd(`/filter by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        const response = buildFilterResponse(client, player, 1);
        return interaction.reply({ ...response, ephemeral: true });
    },
};
