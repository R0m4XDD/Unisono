import { useEffect } from 'react';
import { usePetStore, PetSpecies } from '../store/petStore';

const STYLE_ID = 'unisono-pet-cursor-style';

function toCursorUrl(svg: string, hotX: number, hotY: number, fallback: string): string {
	const encoded = encodeURIComponent(svg.replace(/\s+/g, ' ').trim());
	return `url("data:image/svg+xml,${encoded}") ${hotX} ${hotY}, ${fallback}`;
}

function getSignatureUnisonoCursors(): { normal: string; pointer: string } {
	// Фирменный минималистичный кристалл-указатель Unisono
	const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<defs>
<linearGradient id="uStroke" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="#C4B5FD"/>
<stop offset="55%" stop-color="#8B5CF6"/>
<stop offset="100%" stop-color="#F472B6"/>
</linearGradient>
</defs>
<path d="M4 3 L21.5 13.2 L13.8 15.2 L10.2 22.8 Z" fill="#131026" stroke="url(#uStroke)" stroke-width="1.8" stroke-linejoin="round"/>
<circle cx="11.2" cy="12.2" r="1.5" fill="#EDE9FE"/>
</svg>`;
	// При наведении — светящаяся неоновая нота с искрой
	const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M10 20 V7 L22 4.5 V17" fill="none" stroke="#C4B5FD" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M10 10.5 L22 8" fill="none" stroke="#8B5CF6" stroke-width="2.2" stroke-linecap="round"/>
<ellipse cx="7.5" cy="20.5" rx="3.7" ry="2.7" fill="#8B5CF6" stroke="#FFFFFF" stroke-width="1.4"/>
<ellipse cx="19.5" cy="17.5" rx="3.7" ry="2.7" fill="#A78BFA" stroke="#FFFFFF" stroke-width="1.4"/>
<path d="M23 2 L24 4.5 L26.5 5.5 L24 6.5 L23 9 L22 6.5 L19.5 5.5 L22 4.5 Z" fill="#F472B6"/>
</svg>`;
	return {
		normal: toCursorUrl(normal, 4, 3, 'auto'),
		pointer: toCursorUrl(pointer, 10, 7, 'pointer'),
	};
}

function getCursorsForSpecies(species: Exclude<PetSpecies, 'custom'>): {
	normal: string;
	pointer: string;
} {
	switch (species) {
		case 'uni':
			return getSignatureUnisonoCursors();
		case 'cat': {
			const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M4 3 L4 20 L9.5 15.5 L13 23 L15.8 21.6 L12.2 14.5 L18.5 14.5 Z" fill="#F5EEFF" stroke="#7E22CE" stroke-width="1.7" stroke-linejoin="round"/>
<circle cx="21" cy="20" r="3" fill="#F9A8D4" stroke="#7E22CE" stroke-width="1.2"/>
<circle cx="18.2" cy="16.5" r="1.3" fill="#F9A8D4"/>
<circle cx="21" cy="15.4" r="1.3" fill="#F9A8D4"/>
<circle cx="23.8" cy="16.5" r="1.3" fill="#F9A8D4"/>
</svg>`;
			const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<ellipse cx="13" cy="17" rx="5.5" ry="4.5" fill="#F5EEFF" stroke="#9333EA" stroke-width="1.6"/>
<ellipse cx="13" cy="17.5" rx="3" ry="2.2" fill="#F472B6"/>
<circle cx="7.5" cy="11" r="2.2" fill="#F5EEFF" stroke="#9333EA" stroke-width="1.4"/>
<circle cx="11.5" cy="8.5" r="2.2" fill="#F5EEFF" stroke="#9333EA" stroke-width="1.4"/>
<circle cx="15.8" cy="8.8" r="2.2" fill="#F5EEFF" stroke="#9333EA" stroke-width="1.4"/>
<circle cx="19" cy="12" r="2.1" fill="#F5EEFF" stroke="#9333EA" stroke-width="1.4"/>
</svg>`;
			return {
				normal: toCursorUrl(normal, 4, 3, 'auto'),
				pointer: toCursorUrl(pointer, 11, 8, 'pointer'),
			};
		}
		case 'amur': {
			const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M4 3 L4 20 L9.5 15.5 L13 23 L15.8 21.6 L12.2 14.5 L18.5 14.5 Z" fill="#FFFFFF" stroke="#334155" stroke-width="1.7" stroke-linejoin="round"/>
<circle cx="19.5" cy="19.5" r="2.2" fill="#38BDF8" stroke="#0C4A6E" stroke-width="1"/>
<circle cx="24" cy="19.5" r="2.2" fill="#4ADE80" stroke="#14532D" stroke-width="1"/>
</svg>`;
			const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<ellipse cx="13" cy="17" rx="5.5" ry="4.5" fill="#FFFFFF" stroke="#334155" stroke-width="1.6"/>
<ellipse cx="13" cy="17.5" rx="3" ry="2.2" fill="#F9A8D4"/>
<circle cx="7.5" cy="11" r="2.2" fill="#FFFFFF" stroke="#38BDF8" stroke-width="1.4"/>
<circle cx="11.5" cy="8.5" r="2.2" fill="#FFFFFF" stroke="#38BDF8" stroke-width="1.4"/>
<circle cx="15.8" cy="8.8" r="2.2" fill="#FFFFFF" stroke="#4ADE80" stroke-width="1.4"/>
<circle cx="19" cy="12" r="2.1" fill="#FFFFFF" stroke="#4ADE80" stroke-width="1.4"/>
</svg>`;
			return {
				normal: toCursorUrl(normal, 4, 3, 'auto'),
				pointer: toCursorUrl(pointer, 11, 8, 'pointer'),
			};
		}
		case 'knopa': {
			const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M4 3 L4 20 L9.5 15.5 L13 23 L15.8 21.6 L12.2 14.5 L18.5 14.5 Z" fill="#18181B" stroke="#BEF264" stroke-width="1.7" stroke-linejoin="round"/>
<circle cx="21" cy="20" r="2.8" fill="#18181B" stroke="#BEF264" stroke-width="1.2"/>
<circle cx="21" cy="20" r="1.1" fill="#BEF264"/>
</svg>`;
			const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<ellipse cx="13" cy="17" rx="5.5" ry="4.5" fill="#18181B" stroke="#BEF264" stroke-width="1.6"/>
<ellipse cx="13" cy="17.5" rx="3" ry="2.2" fill="#EC4899"/>
<circle cx="7.5" cy="11" r="2.2" fill="#18181B" stroke="#BEF264" stroke-width="1.4"/>
<circle cx="11.5" cy="8.5" r="2.2" fill="#18181B" stroke="#BEF264" stroke-width="1.4"/>
<circle cx="15.8" cy="8.8" r="2.2" fill="#18181B" stroke="#BEF264" stroke-width="1.4"/>
<circle cx="19" cy="12" r="2.1" fill="#18181B" stroke="#BEF264" stroke-width="1.4"/>
</svg>`;
			return {
				normal: toCursorUrl(normal, 4, 3, 'auto'),
				pointer: toCursorUrl(pointer, 11, 8, 'pointer'),
			};
		}
		case 'bunny': {
			const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M4 3 L4 20 L9.5 15.5 L13 23 L15.8 21.6 L12.2 14.5 L18.5 14.5 Z" fill="#FFFFFF" stroke="#EC4899" stroke-width="1.6" stroke-linejoin="round"/>
<ellipse cx="20" cy="16" rx="1.7" ry="4.5" fill="#FFFFFF" stroke="#EC4899" stroke-width="1.1"/>
<ellipse cx="23.5" cy="16" rx="1.7" ry="4.5" fill="#FFFFFF" stroke="#EC4899" stroke-width="1.1"/>
<ellipse cx="20" cy="16.5" rx="0.7" ry="2.5" fill="#F9A8D4"/>
<ellipse cx="23.5" cy="16.5" rx="0.7" ry="2.5" fill="#F9A8D4"/>
</svg>`;
			const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M5 5 L15 21 L21 15 Z" fill="#FB923C" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/>
<path d="M16 14 L18.5 16.5 M12.5 12 L15 14.5" stroke="#EA580C" stroke-width="1.5" stroke-linecap="round"/>
<path d="M18 18 L24 17 M18 18 L23 23 M18 18 L17 24" stroke="#4ADE80" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;
			return {
				normal: toCursorUrl(normal, 4, 3, 'auto'),
				pointer: toCursorUrl(pointer, 5, 5, 'pointer'),
			};
		}
		case 'dog': {
			const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M4 3 L4 20 L9.5 15.5 L13 23 L15.8 21.6 L12.2 14.5 L18.5 14.5 Z" fill="#FEF3C7" stroke="#D97706" stroke-width="1.7" stroke-linejoin="round"/>
<rect x="18" y="18" width="7" height="3" rx="1.5" fill="#FDE68A" stroke="#B45309" stroke-width="1.1"/>
<circle cx="18" cy="18.2" r="1.4" fill="#FDE68A" stroke="#B45309" stroke-width="1"/>
<circle cx="18" cy="20.8" r="1.4" fill="#FDE68A" stroke="#B45309" stroke-width="1"/>
<circle cx="25" cy="18.2" r="1.4" fill="#FDE68A" stroke="#B45309" stroke-width="1"/>
<circle cx="25" cy="20.8" r="1.4" fill="#FDE68A" stroke="#B45309" stroke-width="1"/>
</svg>`;
			const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<g transform="rotate(42 14 14)">
<rect x="7" y="11" width="14" height="6" rx="2.5" fill="#FEF3C7" stroke="#D97706" stroke-width="1.6"/>
<circle cx="7" cy="10.5" r="3" fill="#FEF3C7" stroke="#D97706" stroke-width="1.5"/>
<circle cx="7" cy="17.5" r="3" fill="#FEF3C7" stroke="#D97706" stroke-width="1.5"/>
<circle cx="21" cy="10.5" r="3" fill="#FEF3C7" stroke="#D97706" stroke-width="1.5"/>
<circle cx="21" cy="17.5" r="3" fill="#FEF3C7" stroke="#D97706" stroke-width="1.5"/>
<rect x="7.5" y="12" width="13" height="4" fill="#FDE68A"/>
</g>
</svg>`;
			return {
				normal: toCursorUrl(normal, 4, 3, 'auto'),
				pointer: toCursorUrl(pointer, 8, 8, 'pointer'),
			};
		}
		case 'spider': {
			const normal = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M4 3 L4 21 L9.5 16.2 L13.5 24 L16.2 22.6 L12.2 14.8 L19 14.8 Z" fill="#18122B" stroke="#C084FC" stroke-width="1.7" stroke-linejoin="round"/>
<circle cx="21.5" cy="20.5" r="2.6" fill="#2E1065" stroke="#C084FC" stroke-width="1.2"/>
<path d="M18 18 L25 23 M25 18 L18 23 M21.5 17 V24" stroke="#A855F7" stroke-width="1.1"/>
</svg>`;
			const pointer = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
<path d="M14 2 V8 M7 11 L3 7 M7 15 L2 15 M7 19 L3 23 M21 11 L25 7 M21 15 L26 15 M21 19 L25 23" stroke="#C084FC" stroke-width="1.8" stroke-linecap="round"/>
<circle cx="14" cy="15" r="6" fill="#1E1B4B" stroke="#C084FC" stroke-width="1.7"/>
<circle cx="11.8" cy="14" r="1.5" fill="#F43F5E"/>
<circle cx="16.2" cy="14" r="1.5" fill="#F43F5E"/>
<circle cx="11.4" cy="13.5" r="0.5" fill="#FFFFFF"/>
<circle cx="15.8" cy="13.5" r="0.5" fill="#FFFFFF"/>
</svg>`;
			return {
				normal: toCursorUrl(normal, 4, 3, 'auto'),
				pointer: toCursorUrl(pointer, 14, 10, 'pointer'),
			};
		}
	}
}

export function PetCursorBridge(): null {
	const enabled = usePetStore(s => s.enabled);
	const cursorEnabled = usePetStore(s => s.cursorEnabled);
	const resolvedSpecies = usePetStore(s => s.resolvedSpecies);
	const selectedSpecies = usePetStore(s => s.selectedSpecies);

	useEffect(() => {
		const existing = document.getElementById(STYLE_ID);
		if (!cursorEnabled) {
			existing?.remove();
			return;
		}

		const { normal, pointer } = !enabled
			? getSignatureUnisonoCursors()
			: getCursorsForSpecies(
					resolvedSpecies === 'custom'
						? selectedSpecies === 'custom'
							? 'uni'
							: selectedSpecies
						: resolvedSpecies
				);

		let styleEl = existing as HTMLStyleElement | null;
		if (!styleEl) {
			styleEl = document.createElement('style');
			styleEl.id = STYLE_ID;
			document.head.appendChild(styleEl);
		}

		styleEl.textContent = `
html, body, .unisono-shell {
cursor: ${normal};
}
a, button, [role="button"], [role="link"], select, summary,
input[type="checkbox"], input[type="radio"], input[type="range"],
.cursor-pointer {
cursor: ${pointer} !important;
}
input[type="text"], input[type="search"], input[type="email"],
input[type="password"], input[type="url"], textarea, [contenteditable="true"] {
cursor: text !important;
}
`;

		return () => {
			document.getElementById(STYLE_ID)?.remove();
		};
	}, [enabled, cursorEnabled, resolvedSpecies, selectedSpecies]);

	return null;
}
