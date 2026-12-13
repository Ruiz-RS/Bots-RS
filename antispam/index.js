const path = require('path');
// Cargar .env de la raíz o local
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '.env') });

const {
  Client,
  GatewayIntentBits,
  Partials,
  PermissionFlagsBits,
  MessageFlags,
} = require('discord.js');
const { getGuildConfig, setGuildConfig, deleteGuildConfig } = require('./config-store');
const commands = require('./commands');

// Servidor y canal asignados específicamente
const DEFAULT_GUILD_ID = '1285925345572421642';
const DEFAULT_CHANNEL_ID = '1531057650505089255';
const INVITE_URL = 'https://discord.gg/UmAKPWkz7v';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.User, Partials.GuildMember],
});

/**
 * Purga todos los mensajes en el canal anti-spam de la última hora
 */
async function purgeRecentMessages(channel) {
  if (!channel || !channel.isTextBased()) return;
  try {
    const oneHourAgo = Date.now() - (60 * 60 * 1000);
    const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    if (!fetched || fetched.size === 0) return;

    const toDelete = fetched.filter(m => m.createdTimestamp >= oneHourAgo && !m.pinned);
    if (toDelete.size > 0) {
      if (toDelete.size === 1) {
        await toDelete.first().delete().catch(() => {});
      } else {
        await channel.bulkDelete(toDelete, true).catch(async () => {
          for (const [, msg] of toDelete) {
            await msg.delete().catch(() => {});
          }
        });
      }
      console.log(`[LIMPIEZA LOCAL] Purgados ${toDelete.size} mensajes de la última hora en #${channel.name}`);
    }
  } catch (err) {
    console.error('[LIMPIEZA LOCAL ERROR]', err.message);
  }
}

/**
 * Escanea TODOS los canales del servidor y elimina cualquier mensaje,
 * archivo, imagen o enlace que el infractor haya enviado en la última hora.
 */
async function purgeUserMessagesAcrossGuild(guild, userId, userTag) {
  const oneHourAgo = Date.now() - (60 * 60 * 1000);
  const me = guild.members.me;

  // Filtrar todos los canales de texto donde el bot tenga permisos de lectura y borrado
  const targetChannels = guild.channels.cache.filter(c => 
    c.isTextBased() &&
    me.permissionsIn(c).has(PermissionFlagsBits.ViewChannel) &&
    me.permissionsIn(c).has(PermissionFlagsBits.ManageMessages) &&
    me.permissionsIn(c).has(PermissionFlagsBits.ReadMessageHistory)
  );

  console.log(`[BARRIDO GLOBAL] Escaneando ${targetChannels.size} canales en busca de mensajes de ${userTag} (${userId})...`);

  let totalDeleted = 0;

  await Promise.allSettled(targetChannels.map(async (channel) => {
    try {
      const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
      if (!fetched || fetched.size === 0) return;

      // Mensajes de ese usuario específico de hace 1 hora en adelante (incluye texto, imágenes, archivos y links)
      const userMsgs = fetched.filter(m => 
        m.author.id === userId && 
        m.createdTimestamp >= oneHourAgo && 
        !m.pinned
      );

      if (userMsgs.size > 0) {
        if (userMsgs.size === 1) {
          await userMsgs.first().delete().catch(() => {});
        } else {
          await channel.bulkDelete(userMsgs, true).catch(async () => {
            for (const [, msg] of userMsgs) {
              await msg.delete().catch(() => {});
            }
          });
        }
        totalDeleted += userMsgs.size;
        console.log(`[BARRIDO GLOBAL] Eliminados ${userMsgs.size} mensaje(s)/archivo(s) de ${userTag} en #${channel.name}`);
      }
    } catch (err) {
      console.warn(`[BARRIDO ERROR #${channel.name}] ${err.message}`);
    }
  }));

  console.log(`[BARRIDO COMPLETADO] Se eliminaron en total ${totalDeleted} mensajes/archivos de ${userTag} en todo el servidor.`);
}

client.once('clientReady', async () => {
  console.log(`[ANTI-SPAM] Conectado como ${client.user.tag} (ID: ${client.user.id})`);

  // Asegurar configuración automática del canal asignado
  const currentCfg = getGuildConfig(DEFAULT_GUILD_ID);
  if (!currentCfg || currentCfg.channelId !== DEFAULT_CHANNEL_ID) {
    setGuildConfig(DEFAULT_GUILD_ID, {
      channelId: DEFAULT_CHANNEL_ID,
      action: 'kick',
      timeoutMinutes: 0,
      autoConfigured: true,
    });
    console.log(`[ANTI-SPAM] Canal asignado: <#${DEFAULT_CHANNEL_ID}>`);
  }

  // Purga inicial de la última hora en el canal protegido
  try {
    const ch = await client.channels.fetch(DEFAULT_CHANNEL_ID).catch(() => null);
    if (ch) {
      await purgeRecentMessages(ch);
    }
  } catch (err) {
    console.error('[ANTI-SPAM INICIO] No se pudo acceder al canal protegido:', err.message);
  }

  // Rutina periódica de purga en el canal anti-spam cada 10 min
  setInterval(async () => {
    try {
      const ch = client.channels.cache.get(DEFAULT_CHANNEL_ID) || await client.channels.fetch(DEFAULT_CHANNEL_ID).catch(() => null);
      if (ch) {
        await purgeRecentMessages(ch);
      }
    } catch {}
  }, 10 * 60 * 1000);

  // Sincronizar comandos slash
  try {
    await client.application.commands.set(commands);
    console.log('[ANTI-SPAM] Comandos slash sincronizados.');
  } catch (err) {
    console.error('[ANTI-SPAM] Error registrando comandos:', err.message);
  }
});

// ---------- Slash Commands ----------
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  if (!interaction.guild) return;

  const member = interaction.member;
  if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({
      content: '❌ Necesitas el permiso "**Gestionar servidor**" para usar este comando.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (interaction.commandName === 'antispam-setup') {
    const channel = interaction.options.getChannel('canal');
    const action = interaction.options.getString('accion');
    const timeoutMinutes = interaction.options.getInteger('timeout_minutos') ?? 60;

    setGuildConfig(interaction.guild.id, {
      channelId: channel.id,
      action,
      timeoutMinutes,
    });

    return interaction.reply({
      content: `✅ Sistema anti-spam activo en ${channel}. No se enviará ningún mensaje en el canal para mantenerlo limpio.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (interaction.commandName === 'antispam-status') {
    const cfg = getGuildConfig(interaction.guild.id) || { channelId: DEFAULT_CHANNEL_ID, action: 'kick' };
    return interaction.reply({
      content:
        `🛡️ **Estado del Sistema Anti-Spam:**\n` +
        `• **Canal protegido:** <#${cfg.channelId}>\n` +
        `• **Acción:** Expulsión automática (Kick) con invitación por DM y barrido de mensajes de la última hora en TODOS los canales.`,
      flags: MessageFlags.Ephemeral,
    });
  }

  if (interaction.commandName === 'antispam-disable') {
    deleteGuildConfig(interaction.guild.id);
    return interaction.reply({
      content: '✅ Sistema anti-spam desactivado.',
      flags: MessageFlags.Ephemeral,
    });
  }
});

// ---------- Detección, Expulsión y Purga Global ----------
client.on('messageCreate', async (message) => {
  if (!message.guild || message.author.bot || message.webhookId) return;

  const cfg = getGuildConfig(message.guild.id) || { channelId: DEFAULT_CHANNEL_ID };
  if (message.channel.id !== cfg.channelId) return;

  // Proteger al dueño del servidor, administradores y al creador
  if (message.guild.ownerId === message.author.id || message.author.id === '376429447974486016') return;

  let member = message.member;
  if (!member) {
    try {
      member = await message.guild.members.fetch(message.author.id);
    } catch {}
  }

  if (
    member?.permissions?.has(PermissionFlagsBits.Administrator) ||
    member?.permissions?.has(PermissionFlagsBits.ManageGuild)
  ) {
    return;
  }

  const userId = message.author.id;
  const userTag = message.author.tag;

  console.log(`[SPAM DETECTADO] Infracción de ${userTag} (${userId}) en #${message.channel.name}`);

  // 1. Enviar mensaje directo con invitación ANTES de expulsar
  const dmMessage = `Te hemos expulsado del servidor por SPAM, aqui tienes la invitacion para que ingreses de nuevo: ${INVITE_URL}`;
  try {
    let targetUser = message.author;
    try {
      targetUser = await client.users.fetch(userId);
    } catch {}
    await targetUser.send(dmMessage);
    console.log(`[ANTI-SPAM DM] Invitación enviada exitosamente a ${userTag}`);
  } catch (err) {
    console.warn(`[ANTI-SPAM DM ERROR] No se pudo enviar DM a ${userTag} (Código: ${err.code}): ${err.message}`);
  }

  // 2. Borrar inmediatamente el mensaje infractor en el canal anti-spam
  try {
    if (message.deletable) {
      await message.delete();
    }
  } catch (err) {
    console.warn(`[BORRADO ERROR] ${err.message}`);
  }

  // 3. Expulsar al usuario del servidor
  try {
    if (member && !member.kickable) {
      console.warn(`[ANTI-SPAM KICK ERROR] No se pudo expulsar a ${userTag}: su rol es igual o superior al bot.`);
    } else if (member) {
      await member.kick('Escribió en el canal Anti Spam protegido');
      console.log(`[ANTI-SPAM KICK ÉXITO] ${userTag} fue expulsado del servidor.`);
    }
  } catch (err) {
    console.error(`[ANTI-SPAM KICK FALLO] ${err.message}`);
  }

  // 4. Barrido global: buscar en TODOS los canales del servidor y borrar cualquier mensaje/archivo/link enviado por esa persona en la última hora
  await purgeUserMessagesAcrossGuild(message.guild, userId, userTag);

  // 5. Purga local del canal anti-spam
  await purgeRecentMessages(message.channel);
});

process.on('unhandledRejection', (reason) => {
  console.error('[ANTI-SPAM UNHANDLED]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[ANTI-SPAM UNCAUGHT]', err);
});

const token = process.env.ANTISPAM_TOKEN || process.env.DISCORD_TOKEN || process.env.TOKEN;
if (!token) {
  console.error('[ANTI-SPAM] No se encontró token en el entorno.');
  process.exit(1);
}

client.login(token);
