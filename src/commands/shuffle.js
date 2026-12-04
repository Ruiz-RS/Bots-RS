const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const { shuffleQueue } = require('../utils/PlayerActions');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shuffle')
        .setDescription('Mezcla aleatoriamente la cola de canciones.').setDescriptionLocalizations({'es-ES':'Mezcla aleatoriamente la cola de canciones.','es-419':'Mezcla aleatoriamente la cola de canciones.'}),
    async execute(interaction) {
        const { client } = interaction;

        const player = await requirePlayer(interaction, { requireQueue: true });
        if (!player) return;

        logger.cmd(`/shuffle by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        if (client.autoplayEnabled.get(interaction.guild.id)) {
            return interaction.reply({
                content: client.languageManager.get(client.defaultLanguage, 'AUTOPLAY_BLOCKS_ACTION'),
                ephemeral: true,
            });
        }

        shuffleQueue(player);

        // Update the player display
        setTimeout(() => {
            client.playerController.updatePlayer(interaction.guild.id);
        }, 100);

        return interaction.reply({ 
            content: client.languageManager.get(client.defaultLanguage, 'QUEUE_SHUFFLED'), 
            ephemeral: true 
        });
    },
}; 