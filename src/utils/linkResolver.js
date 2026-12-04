const logger = require('./logger');

/**
 * Resuelve enlaces externos de Apple Music y Spotify para obtener título y artista
 * y convertirlos en búsquedas de audio 100% compatibles.
 */
async function resolveLinkMetadata(url) {
    if (!url || typeof url !== 'string') return null;

    // 1. Apple Music
    if (url.includes('music.apple.com')) {
        try {
            const oembedUrl = `https://music.apple.com/api/oembed?url=${encodeURIComponent(url)}`;
            const res = await fetch(oembedUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
            });
            if (res.ok) {
                const data = await res.json();
                if (data.title) {
                    let clean = data.title.replace(/ on Apple\s*Music/i, '');
                    clean = clean.replace(/ - Song with Lyrics by /i, ' ');
                    clean = clean.replace(/ by /i, ' ');
                    logger.info(`[RESOLVER] Apple Music detectado: "${clean}"`);
                    return {
                        searchQuery: `ytmsearch:${clean.trim()}`,
                        title: data.title,
                        thumbnail: data.thumbnail_url,
                    };
                }
            }
        } catch (e) {
            logger.warn(`[RESOLVER] Error en Apple Music oEmbed: ${e.message}`);
        }
    }

    // 2. Spotify
    if (url.includes('open.spotify.com')) {
        try {
            const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
            const res = await fetch(oembedUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
            });
            if (res.ok) {
                const data = await res.json();
                if (data.title) {
                    logger.info(`[RESOLVER] Spotify detectado: "${data.title}"`);
                    return {
                        searchQuery: `ytmsearch:${data.title.trim()}`,
                        title: data.title,
                        thumbnail: data.thumbnail_url,
                    };
                }
            }
        } catch (e) {
            logger.warn(`[RESOLVER] Error en Spotify oEmbed: ${e.message}`);
        }
    }

    return null;
}

module.exports = { resolveLinkMetadata };
