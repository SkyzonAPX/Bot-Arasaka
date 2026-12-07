import type { EmbedDraft } from '@arasaka/shared';

/**
 * Aperçu d'un embed. Tout est rendu comme du texte React (jamais de HTML interprété) ;
 * les images ne sont affichées que pour des URL https.
 */
export function EmbedPreview({ embed, content }: { embed: EmbedDraft; content?: string }) {
  const color = `#${(embed.color ?? 0x2b2d31).toString(16).padStart(6, '0')}`;
  const safeImg = (u?: string) => (u?.startsWith('https://') ? u : undefined);
  const image = safeImg(embed.image?.url);
  const thumb = safeImg(embed.thumbnail?.url);
  return (
    <div aria-label="Aperçu" className="space-y-2 rounded-lg bg-[#1e1f22] p-3 text-sm text-[#dbdee1]">
      {content && <p className="whitespace-pre-wrap break-words" data-testid="preview-content">{content}</p>}
      <div className="max-w-md rounded border-l-4 bg-[#2b2d31] p-3" style={{ borderLeftColor: color }}>
        <div className="flex gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            {embed.author?.name && <p className="text-xs font-semibold" data-testid="preview-author">{embed.author.name}</p>}
            {embed.title && <p className="font-semibold" data-testid="preview-title">{embed.title}</p>}
            {embed.description && <p className="whitespace-pre-wrap break-words" data-testid="preview-description">{embed.description}</p>}
            {embed.fields && embed.fields.length > 0 && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                {embed.fields.map((f, i) => (
                  <div key={i} className={f.inline ? 'col-span-1' : 'col-span-3'}>
                    <p className="text-xs font-semibold">{f.name}</p>
                    <p className="whitespace-pre-wrap break-words text-xs">{f.value}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
          {thumb && <img src={thumb} alt="" className="h-16 w-16 rounded object-cover" referrerPolicy="no-referrer" />}
        </div>
        {image && <img src={image} alt="" className="mt-2 max-h-48 rounded" referrerPolicy="no-referrer" />}
        {embed.footer?.text && <p className="mt-2 text-xs text-[#949ba4]" data-testid="preview-footer">{embed.footer.text}</p>}
      </div>
    </div>
  );
}
