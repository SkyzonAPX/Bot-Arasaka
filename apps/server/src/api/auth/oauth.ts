import { z } from 'zod';
import type { DiscordOAuthClient, DiscordUserInfo } from '../types';

const tokenSchema = z.object({ access_token: z.string() });
const userSchema = z.object({
  id: z.string(),
  username: z.string(),
  global_name: z.string().nullish(),
  avatar: z.string().nullish(),
});

export interface DiscordOAuthOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}

/** Client OAuth2 Discord. Scope minimal : `identify` (l'appartenance au serveur est vérifiée via le bot). */
export function createDiscordOAuthClient(options: DiscordOAuthOptions): DiscordOAuthClient {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    authorizeUrl(state) {
      const url = new URL('https://discord.com/oauth2/authorize');
      url.searchParams.set('client_id', options.clientId);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('redirect_uri', options.redirectUri);
      url.searchParams.set('scope', 'identify');
      url.searchParams.set('state', state);
      url.searchParams.set('prompt', 'none');
      return url.toString();
    },
    async exchangeCode(code) {
      const res = await doFetch('https://discord.com/api/v10/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: options.redirectUri,
        }),
      });
      if (!res.ok) throw new Error(`Échange du code OAuth refusé (${res.status})`);
      return { accessToken: tokenSchema.parse(await res.json()).access_token };
    },
    async fetchUser(accessToken): Promise<DiscordUserInfo> {
      const res = await doFetch('https://discord.com/api/v10/users/@me', {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error(`Lecture du profil Discord refusée (${res.status})`);
      const u = userSchema.parse(await res.json());
      return { id: u.id, username: u.username, globalName: u.global_name ?? undefined, avatar: u.avatar ?? undefined };
    },
  };
}
