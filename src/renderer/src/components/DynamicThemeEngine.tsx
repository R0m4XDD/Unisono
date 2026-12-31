import { useEffect, useRef, useState } from 'react';
import usePlayerStore from '../store/playerStore';

interface DominantColor {
	r: number;
	g: number;
	b: number;
}

const DEFAULT_COLOR: DominantColor = { r: 96, g: 165, b: 250 };

function rgbToHsl({ r, g, b }: DominantColor): { h: number; s: number; l: number } {
	r /= 255;
	g /= 255;
	b /= 255;

	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;

	let h = 0;
	let s = 0;

	if (max !== min) {
		const d = max - min;
		s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

		switch (max) {
			case r:
				h = (g - b) / d + (g < b ? 6 : 0);
				break;
			case g:
				h = (b - r) / d + 2;
				break;
			case b:
				h = (r - g) / d + 4;
				break;
		}
		h /= 6;
	}

	return { h, s, l };
}

function extractDominantColor(imageData: ImageData): DominantColor {
	const { width, height, data } = imageData;
	const sampleSize = 16;
	const step = Math.max(1, Math.floor(width / sampleSize));

	const colorMap = new Map<string, number>();
	const colors: DominantColor[] = [];

	for (let y = 0; y < height; y += step) {
		for (let x = 0; x < width; x += step) {
			const idx = (y * width + x) * 4;
			const r = data[idx];
			const g = data[idx + 1];
			const b = data[idx + 2];

			const key = `${r},${g},${b}`;
			const count = colorMap.get(key) || 0;
			colorMap.set(key, count + 1);

			colors.push({ r, g, b });
		}
	}

	const sortedColors = colors
		.map(color => ({
			...color,
			...rgbToHsl(color),
			count: colorMap.get(`${color.r},${color.g},${color.b}`) || 0,
		}))
		.sort((a, b) => b.count - a.count)
		.slice(0, 10);

	const darkColors = sortedColors.filter(c => c.l > 0.25 && c.l < 0.75 && c.s > 0.2);

	if (darkColors.length > 0) {
		return darkColors.reduce((best, current) => (current.l > best.l ? current : best));
	}

	if (sortedColors.length > 0) {
		return sortedColors[0];
	}

	return DEFAULT_COLOR;
}

let sharedOffscreenCanvas: OffscreenCanvas | null = null;
let sharedOffscreenCtx: OffscreenCanvasRenderingContext2D | null = null;

function getSharedCanvasContext(): OffscreenCanvasRenderingContext2D | null {
	if (sharedOffscreenCtx) return sharedOffscreenCtx;
	if (typeof OffscreenCanvas === 'undefined') return null;
	sharedOffscreenCanvas = new OffscreenCanvas(64, 64);
	sharedOffscreenCtx = sharedOffscreenCanvas.getContext('2d', { willReadFrequently: true });
	return sharedOffscreenCtx;
}

async function getDominantColorFromImage(url: string): Promise<DominantColor> {
	const img = new Image();
	img.crossOrigin = 'Anonymous';
	try {
		const ctx = getSharedCanvasContext();
		if (!ctx) {
			return DEFAULT_COLOR;
		}

		const loadPromise = new Promise<string>((resolve, reject) => {
			img.onload = () => resolve(url);
			img.onerror = () => reject(new Error('Image load failed'));
		});

		img.src = url;
		await loadPromise;

		ctx.clearRect(0, 0, 64, 64);
		ctx.drawImage(img, 0, 0, 64, 64);

		const imageData = ctx.getImageData(0, 0, 64, 64);
		return extractDominantColor(imageData);
	} catch (e) {
		console.warn('Failed to extract dominant color:', e);
		return DEFAULT_COLOR;
	} finally {
		img.onload = null;
		img.onerror = null;
		img.src = '';
	}
}

function setDynamicAccent(r: number, g: number, b: number) {
	const colorStr = `rgb(${r} ${g} ${b})`;
	document.documentElement.style.setProperty('--dynamic-accent', colorStr);

	const gradient = `
		linear-gradient(
			180deg,
			rgba(${r}, ${g}, ${b}, 0.15) 0%,
			rgba(${r}, ${g}, ${b}, 0.05) 40%,
			transparent 100%
		)
	`;
	document.documentElement.style.setProperty('--dynamic-accent-gradient', gradient);
}

export function DynamicThemeEngine() {
	const artworkUrl = usePlayerStore(s => s.currentTrack?.artwork);
	const [currentColor, setColor] = useState<DominantColor>(DEFAULT_COLOR);

	const prevColorRef = useRef<DominantColor>(DEFAULT_COLOR);

	useEffect(() => {
		if (!artworkUrl) {
			return;
		}

		let cancelled = false;
		const extractAndSetColor = async () => {
			try {
				const newColor = await getDominantColorFromImage(artworkUrl);
				if (!cancelled) {
					setColor(newColor);
				}
			} catch (e) {
				console.warn('Color extraction failed:', e);
			}
		};

		void extractAndSetColor();
		return () => {
			cancelled = true;
		};
	}, [artworkUrl]);

	useEffect(() => {
		setDynamicAccent(currentColor.r, currentColor.g, currentColor.b);
		prevColorRef.current = currentColor;
	}, [currentColor]);

	return null;
}
