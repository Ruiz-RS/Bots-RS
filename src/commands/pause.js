const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('pause')
        .setDescription('Pausa o reanuda la reproducción.').setDescriptionLocalizations({'es-ES':'Pausa o reanuda la reproducción.','es-419':'Pausa o reanuda la reproducción.'}),
    async execute(interaction) {
        const { client } = interaction;

        const player = await requirePlayer(interaction);
        if (!player) return;

        logger.cmd(`/pause by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        if (player.paused) {
            await player.resume();
            return interaction.reply({ 
                content: client.languageManager.get(client.defaultLanguage, 'RESUMED'), 
                ephemeral: true 
            });
        } else {
            await player.pause();
            return interaction.reply({ 
                content: client.languageManager.get(client.defaultLanguage, 'PAUSED'), 
                ephemeral: true 
            });
        }
    },
}; 