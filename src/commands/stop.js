const { SlashCommandBuilder } = require('discord.js');
const { requirePlayer } = require('../utils/interactionHelpers');
const logger = require('../utils/logger');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('stop')
        .setDescription('Detiene la musica y vacia la cola.')
        .setDescriptionLocalizations({
            'es-ES': 'Detiene la música y vacía la cola.',
            'es-419': 'Detiene la música y vacía la cola.'
        }),
    async execute(interaction) {
        const { client } = interaction;

        const player = await requirePlayer(interaction);
        if (!player) return;

        logger.cmd(`/stop by ${interaction.user.tag} in #${interaction.channel.name} (Guild: ${interaction.guild.name})`);

        if (client.updateVoiceChannelStatus && player.voiceChannelId) {
            await client.updateVoiceChannelStatus(player.voiceChannelId, '');
        }

        client.autoplayEnabled.delete(interaction.guild.id);
        client.mode247.delete(interaction.guild.id);
        client.lastMusicTrack.delete(interaction.guild.id);
        await player.destroy();
        await client.purgeBotMessages(interaction.guild.id, interaction.channelId);
        return interaction.reply({ 
            content: client.languageManager.get(client.defaultLanguage, 'STOPPED_PLAYBACK'), 
            ephemeral: true 
        });
    },
};
