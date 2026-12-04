const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const commands = [
  new SlashCommandBuilder()
    .setName('antispam-setup')
    .setDescription('Activa el sistema anti-spam en un canal y publica el aviso.')
    .addChannelOption(opt =>
      opt.setName('canal')
        .setDescription('Canal que quedará protegido (solo bot puede escribir)')
        .setRequired(true))
    .addStringOption(opt =>
      opt.setName('accion')
        .setDescription('Qué hacer con quien escriba manualmente')
        .setRequired(true)
        .addChoices(
          { name: 'Banear', value: 'ban' },
          { name: 'Expulsar (kick)', value: 'kick' },
          { name: 'Timeout / silenciar', value: 'timeout' },
          { name: 'Solo borrar el mensaje', value: 'delete' },
        ))
    .addAttachmentOption(opt =>
      opt.setName('imagen')
        .setDescription('Imagen/banner para el aviso (opcional)')
        .setRequired(false))
    .addIntegerOption(opt =>
      opt.setName('timeout_minutos')
        .setDescription('Duración del timeout en minutos (solo si accion=timeout, default 60)')
        .setRequired(false))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName('antispam-status')
    .setDescription('Muestra la configuración actual del sistema anti-spam.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  new SlashCommandBuilder()
    .setName('antispam-disable')
    .setDescription('Desactiva el sistema anti-spam en este servidor.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
];

module.exports = commands;
