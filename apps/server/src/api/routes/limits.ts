/**
 * Limites de débit plus strictes que la limite globale (300 requêtes par minute) pour les routes coûteuses ou sensibles :
 * exports de données, restauration de configuration, actions groupées, effacement RGPD.
 */
const perMinute = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

export const EXPORT_LIMIT = perMinute(10);
export const BULK_LIMIT = perMinute(20);
export const ERASE_LIMIT = perMinute(5);
