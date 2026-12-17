import React from 'react';
import { useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';

export function buildArtistUrl(
	name: string,
	hint?: {
		trackTitle?: string;
		source?: string;
		sourceTrackId?: string;
		providerArtistId?: string;
	}
): string {
	const params = new URLSearchParams();
	if (hint?.trackTitle) params.set('track', hint.trackTitle);
	if (hint?.source && hint.source !== 'local') params.set('source', hint.source);
	if (hint?.sourceTrackId) params.set('trackId', hint.sourceTrackId);
	if (hint?.providerArtistId) params.set('artistId', hint.providerArtistId);
	const qs = params.toString();
	return `/artist/${encodeURIComponent(name)}${qs ? `?${qs}` : ''}`;
}

interface ArtistLinksProps {
	artists: string | string[];
	className?: string;
	linkClassName?: string;
	trackTitle?: string;
	source?: string;
	sourceTrackId?: string;
}

export function splitArtists(artists: string | string[]): string[] {
	const rawList = Array.isArray(artists) ? artists : [artists];
	const out: string[] = [];
	const seen = new Set<string>();

	for (const entry of rawList) {
		if (!entry) continue;
		const parts = entry.split(/\s*(?:,|&|×|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i);
		for (const p of parts) {
			const clean = p.trim();
			if (!clean) continue;
			const key = clean.toLowerCase();
			if (!seen.has(key)) {
				seen.add(key);
				out.push(clean);
			}
		}
	}
	return out;
}

export function ArtistLinks({
	artists,
	className,
	linkClassName,
	trackTitle,
	source,
	sourceTrackId,
}: ArtistLinksProps): React.ReactElement {
	const navigate = useNavigate();
	const list = splitArtists(artists);

	if (list.length === 0) {
		return <span className={className}>Неизвестный артист</span>;
	}

	return (
		<span className={cn('inline-flex items-center flex-wrap gap-x-1 min-w-0', className)}>
			{list.map((name, idx) => (
				<React.Fragment key={`${name}-${idx}`}>
					<button
						type="button"
						onClick={e => {
							e.stopPropagation();
							e.preventDefault();
							navigate(buildArtistUrl(name, { trackTitle, source, sourceTrackId }));
						}}
						onMouseDown={e => e.stopPropagation()}
						className={cn(
							'hover:underline hover:text-foreground transition-colors truncate max-w-full text-left cursor-pointer',
							linkClassName
						)}
						title={`Открыть артиста: ${name}`}
					>
						{name}
					</button>
					{idx < list.length - 1 && <span className="opacity-70">,</span>}
				</React.Fragment>
			))}
		</span>
	);
}
