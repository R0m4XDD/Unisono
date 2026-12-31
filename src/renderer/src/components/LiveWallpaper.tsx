import React, { useEffect, useRef } from 'react';
import usePlayerStore from '../store/playerStore';
import { usePerformanceStore } from '../store/performanceStore';
import {
	useWallpaperStore,
	isPixelWallpaperMode,
	type PixelWallpaperMode,
} from '../store/wallpaperStore';

const PIXEL_W = 240;
const PIXEL_H = 135;

interface Star {
	x: number;
	y: number;
	phase: number;
	speed: number;
}

interface Drop {
	x: number;
	y: number;
	len: number;
	speed: number;
}

interface HoverCar {
	x: number;
	y: number;
	vx: number;
	color: string;
	trail: string;
	w: number;
}

interface Ember {
	x: number;
	y: number;
	vx: number;
	vy: number;
	life: number;
	maxLife: number;
}

interface Petal {
	x: number;
	y: number;
	vx: number;
	vy: number;
	phase: number;
	size: number;
	color: string;
}

interface SpaceComet {
	x: number;
	y: number;
	vx: number;
	vy: number;
	active: boolean;
	cooldown: number;
}

function drawBandedSky(ctx: CanvasRenderingContext2D, bands: string[], height = PIXEL_H): void {
	const bandH = Math.ceil(height / bands.length);
	for (let i = 0; i < bands.length; i++) {
		ctx.fillStyle = bands[i];
		ctx.fillRect(0, i * bandH, PIXEL_W, bandH + 1);
	}
}

function drawPixelCircle(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	r: number,
	color: string
): void {
	ctx.fillStyle = color;
	for (let dy = -r; dy <= r; dy++) {
		const dxMax = Math.floor(Math.sqrt(r * r - dy * dy));
		ctx.fillRect(cx - dxMax, cy + dy, dxMax * 2 + 1, 1);
	}
}

function drawCat(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	tick: number,
	isRain: boolean
): void {
	const blink = tick % 110 > 104;
	const earTwitch = tick % 90 > 84 ? 1 : 0;
	const tailShift = Math.round(Math.sin(tick * 0.09) * 2);

	// Tail
	ctx.fillStyle = '#1b1626';
	ctx.fillRect(cx + 15, cy + 12, 4, 2);
	ctx.fillRect(cx + 18, cy + 10 + Math.min(0, tailShift), 3, 3);
	ctx.fillRect(cx + 20 + tailShift, cy + 7, 2, 4);
	ctx.fillRect(cx + 21 + tailShift, cy + 5, 2, 3);

	// Body
	ctx.fillStyle = '#1b1626';
	ctx.fillRect(cx + 2, cy + 7, 14, 11);
	ctx.fillRect(cx + 1, cy + 10, 16, 8);

	// Warm highlight
	ctx.fillStyle = isRain ? '#332847' : '#3a2d54';
	ctx.fillRect(cx + 3, cy + 8, 5, 2);
	ctx.fillRect(cx + 2, cy + 10, 3, 4);

	// Head
	ctx.fillStyle = '#1b1626';
	ctx.fillRect(cx + 3, cy + 1, 10, 7);
	ctx.fillRect(cx + 2, cy + 2, 12, 5);

	// Ears
	ctx.fillRect(cx + 3, cy - 1 - earTwitch, 3, 2 + earTwitch);
	ctx.fillRect(cx + 10, cy - 1, 3, 2);
	ctx.fillStyle = '#6d4c7d';
	ctx.fillRect(cx + 4, cy, 1, 1);
	ctx.fillRect(cx + 11, cy, 1, 1);

	// Glowing pixel eyes
	if (!blink) {
		ctx.fillStyle = isRain ? '#ffd166' : '#80ed99';
		ctx.fillRect(cx + 5, cy + 4, 2, 1);
		ctx.fillRect(cx + 9, cy + 4, 2, 1);
	}

	// Collar
	ctx.fillStyle = '#e05780';
	ctx.fillRect(cx + 4, cy + 8, 8, 1);
	ctx.fillStyle = '#ffd166';
	ctx.fillRect(cx + 7, cy + 9, 2, 1);
}

function drawPineTree(
	ctx: CanvasRenderingContext2D,
	cx: number,
	baseY: number,
	height: number,
	color: string,
	highlight?: string
): void {
	// Trunk
	ctx.fillStyle = '#0d0c14';
	ctx.fillRect(cx - 1, baseY - 4, 3, 5);
	const tiers = 4;
	const tierH = Math.max(4, Math.floor(height / tiers));
	for (let t = 0; t < tiers; t++) {
		const topY = baseY - height + t * Math.floor(tierH * 0.72);
		const maxW = 3 + t * 3;
		for (let row = 0; row < tierH + 2; row++) {
			const w = Math.max(1, Math.floor(((row + 1) / (tierH + 2)) * maxW));
			ctx.fillStyle = color;
			ctx.fillRect(cx - w, topY + row, w * 2 + 1, 1);
			if (highlight && w >= 2 && row % 2 === 0) {
				ctx.fillStyle = highlight;
				ctx.fillRect(cx - w, topY + row, 1, 1);
			}
		}
	}
}

function PixelSceneCanvas({ mode }: { mode: PixelWallpaperMode }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		ctx.imageSmoothingEnabled = false;

		// Shared procedural seeds
		const stars: Star[] = Array.from({ length: 56 }, (_, i) => ({
			x: (i * 53 + 17) % PIXEL_W,
			y: (i * 29 + 7) % 88,
			phase: i * 0.73,
			speed: 0.03 + (i % 5) * 0.012,
		}));

		const drops: Drop[] = Array.from({ length: 64 }, (_, i) => ({
			x: (i * 37 + 11) % PIXEL_W,
			y: (i * 19) % PIXEL_H,
			len: 4 + (i % 4),
			speed: 1.6 + (i % 4) * 0.55,
		}));

		const catBuildings = [
			{ x: 0, w: 28, h: 48 },
			{ x: 26, w: 22, h: 64 },
			{ x: 46, w: 30, h: 42 },
			{ x: 74, w: 24, h: 72 },
			{ x: 96, w: 34, h: 50 },
			{ x: 128, w: 26, h: 68 },
			{ x: 152, w: 32, h: 44 },
			{ x: 182, w: 26, h: 62 },
			{ x: 206, w: 34, h: 52 },
		];

		// Cyber-city data
		const cyberBackTowers = [
			{ x: 4, w: 26, h: 78 },
			{ x: 34, w: 22, h: 94 },
			{ x: 60, w: 32, h: 72 },
			{ x: 96, w: 28, h: 102 },
			{ x: 128, w: 24, h: 84 },
			{ x: 156, w: 34, h: 96 },
			{ x: 194, w: 24, h: 76 },
			{ x: 218, w: 26, h: 88 },
		];
		const cyberFrontTowers = [
			{ x: 0, w: 30, h: 58, neon: '#00f5d4', signY: 66 },
			{ x: 36, w: 28, h: 68, neon: '#ff2a85', signY: 56 },
			{ x: 72, w: 26, h: 52, neon: '#ffd166', signY: 72 },
			{ x: 106, w: 32, h: 74, neon: '#38bdf8', signY: 52 },
			{ x: 146, w: 28, h: 62, neon: '#f43f5e', signY: 62 },
			{ x: 182, w: 30, h: 70, neon: '#a855f7', signY: 54 },
			{ x: 214, w: 26, h: 54, neon: '#00f5d4', signY: 70 },
		];
		const hoverCars: HoverCar[] = [
			{ x: 20, y: 84, vx: 2.3, color: '#00f5d4', trail: 'rgba(0,245,212,0.45)', w: 7 },
			{ x: 140, y: 92, vx: -1.9, color: '#ff2a85', trail: 'rgba(255,42,133,0.45)', w: 6 },
			{ x: 85, y: 76, vx: 1.4, color: '#ffd166', trail: 'rgba(255,209,102,0.4)', w: 5 },
			{ x: 210, y: 100, vx: -2.6, color: '#38bdf8', trail: 'rgba(56,189,248,0.45)', w: 8 },
		];

		// Campfire embers
		const embers: Ember[] = Array.from({ length: 28 }, (_, i) => ({
			x: 118 + ((i * 7) % 10) - 5,
			y: 104 - (i % 24),
			vx: ((i % 5) - 2) * 0.14,
			vy: -0.45 - (i % 4) * 0.16,
			life: i % 40,
			maxLife: 34 + (i % 26),
		}));

		// Sakura petals
		const petalColors = ['#ffb7d5', '#ff8fab', '#ffe5ec', '#ffc8dd'];
		const petals: Petal[] = Array.from({ length: 34 }, (_, i) => ({
			x: (i * 41 + 19) % PIXEL_W,
			y: (i * 23 + 5) % PIXEL_H,
			vx: -0.55 - (i % 4) * 0.16,
			vy: 0.35 + (i % 3) * 0.15,
			phase: i * 0.65,
			size: i % 5 === 0 ? 2 : 1,
			color: petalColors[i % petalColors.length],
		}));

		// Space comets
		const comets: SpaceComet[] = [
			{ x: 20, y: 16, vx: 3.2, vy: 1.2, active: false, cooldown: 35 },
			{ x: 160, y: 8, vx: -2.8, vy: 1.4, active: false, cooldown: 95 },
		];

		let frame = 0;
		let rafId = 0;
		let lastTick = 0;

		const renderCatScene = (variant: 'rain' | 'roof') => {
			const bands =
				variant === 'rain'
					? ['#0d1021', '#131730', '#1a1d3d', '#24244a', '#2e2954']
					: ['#16091f', '#2b1038', '#4a194d', '#7a2858', '#b84a62'];
			drawBandedSky(ctx, bands);

			// Moon
			const mx = variant === 'rain' ? 48 : 186;
			const my = 22;
			ctx.fillStyle = 'rgba(255, 243, 196, 0.14)';
			ctx.fillRect(mx - 4, my - 4, 20, 20);
			ctx.fillStyle = '#fff3c4';
			ctx.fillRect(mx, my, 12, 12);
			ctx.fillRect(mx + 2, my - 2, 8, 16);
			ctx.fillRect(mx - 2, my + 2, 16, 8);
			ctx.fillStyle = '#e9d8a6';
			ctx.fillRect(mx + 3, my + 3, 2, 2);
			ctx.fillRect(mx + 7, my + 7, 3, 2);

			// Twinkling stars
			for (let i = 0; i < 42; i++) {
				const s = stars[i];
				if (s.y >= 68) continue;
				const alpha = 0.25 + 0.75 * Math.abs(Math.sin(frame * s.speed + s.phase));
				ctx.fillStyle = `rgba(235, 240, 255, ${alpha.toFixed(2)})`;
				ctx.fillRect(s.x, s.y, 1, 1);
			}

			// Shooting star on roof scene
			if (variant === 'roof') {
				const cycle = frame % 160;
				if (cycle < 18) {
					const sx = 30 + cycle * 6;
					const sy = 14 + cycle * 2;
					ctx.fillStyle = '#ffffff';
					ctx.fillRect(sx, sy, 2, 1);
					ctx.fillStyle = 'rgba(255,255,255,0.45)';
					ctx.fillRect(sx - 4, sy - 1, 4, 1);
					ctx.fillStyle = 'rgba(255,255,255,0.2)';
					ctx.fillRect(sx - 8, sy - 2, 4, 1);
				}
			}

			// Distant city skyline
			for (let bi = 0; bi < catBuildings.length; bi++) {
				const b = catBuildings[bi];
				const by = PIXEL_H - b.h - 14;
				ctx.fillStyle = '#121226';
				ctx.fillRect(b.x, by, b.w, b.h + 14);

				for (let wy = by + 5; wy < PIXEL_H - 22; wy += 7) {
					for (let wx = b.x + 4; wx < b.x + b.w - 4; wx += 6) {
						const hash = (wx * 13 + wy * 7 + bi * 31) % 11;
						if (hash < 4) {
							ctx.fillStyle = hash === 0 ? '#ffd166' : hash === 1 ? '#f4a261' : '#8ecae6';
							ctx.fillRect(wx, wy, 2, 3);
						}
					}
				}
			}

			if (variant === 'rain') {
				ctx.fillStyle = 'rgba(173, 216, 255, 0.32)';
				for (const d of drops) {
					d.y += d.speed;
					d.x -= d.speed * 0.35;
					if (d.y > PIXEL_H) {
						d.y = -d.len;
						d.x = (d.x + PIXEL_W + 40) % PIXEL_W;
					}
					if (d.x < 0) d.x += PIXEL_W;
					for (let k = 0; k < d.len; k++) {
						ctx.fillRect(Math.floor(d.x - k * 0.35), Math.floor(d.y + k), 1, 1);
					}
				}

				// Windowsill foreground
				ctx.fillStyle = '#14101d';
				ctx.fillRect(0, PIXEL_H - 20, PIXEL_W, 20);
				ctx.fillStyle = '#261f36';
				ctx.fillRect(0, PIXEL_H - 20, PIXEL_W, 3);

				// Window mullions
				ctx.fillStyle = '#14101d';
				ctx.fillRect(0, 0, 10, PIXEL_H);
				ctx.fillRect(PIXEL_W - 10, 0, 10, PIXEL_H);
				ctx.fillRect(0, 0, PIXEL_W, 8);

				// Steaming mug
				const cupX = 36;
				const cupY = PIXEL_H - 28;
				ctx.fillStyle = '#e76f51';
				ctx.fillRect(cupX, cupY, 8, 8);
				ctx.fillRect(cupX + 8, cupY + 2, 2, 4);
				ctx.fillStyle = '#f4a261';
				ctx.fillRect(cupX + 1, cupY + 1, 2, 6);
				const steamOff = Math.floor(frame / 8) % 3;
				ctx.fillStyle = 'rgba(255,255,255,0.35)';
				ctx.fillRect(cupX + 2 + (steamOff === 1 ? 1 : 0), cupY - 3 - steamOff, 1, 2);
				ctx.fillRect(cupX + 5 - (steamOff === 2 ? 1 : 0), cupY - 5 - ((steamOff + 1) % 3), 1, 2);

				drawCat(ctx, 158, PIXEL_H - 38, frame, true);
			} else {
				ctx.fillStyle = '#120e1c';
				ctx.fillRect(0, PIXEL_H - 22, PIXEL_W, 22);
				ctx.fillStyle = '#251e38';
				ctx.fillRect(0, PIXEL_H - 22, PIXEL_W, 2);

				ctx.fillStyle = '#1d182e';
				ctx.fillRect(18, PIXEL_H - 38, 22, 16);
				ctx.fillStyle = '#ff4d94';
				ctx.fillRect(22, PIXEL_H - 34, 4, 2);
				ctx.fillStyle = frame % 30 < 15 ? '#00f5d4' : '#0b4f4a';
				ctx.fillRect(28, PIXEL_H - 34, 2, 2);

				drawCat(ctx, 112, PIXEL_H - 40, frame, false);
			}
		};

		const renderCyberCity = () => {
			// Neon cyber sky
			drawBandedSky(ctx, ['#070716', '#0e0c26', '#18113a', '#261447', '#351852']);

			// Subtle sweeping sky searchlight
			const beamX = Math.floor(120 + Math.sin(frame * 0.03) * 85);
			ctx.fillStyle = 'rgba(0, 245, 212, 0.06)';
			for (let y = 0; y < 92; y += 2) {
				const spread = Math.floor(4 + (92 - y) * 0.14);
				ctx.fillRect(beamX - Math.floor(spread / 2), y, spread, 2);
			}

			// Distant atmospheric haze glow
			ctx.fillStyle = 'rgba(255, 42, 133, 0.12)';
			ctx.fillRect(0, 82, PIXEL_W, 30);

			// Back megacity layer
			for (let i = 0; i < cyberBackTowers.length; i++) {
				const b = cyberBackTowers[i];
				const by = PIXEL_H - b.h - 14;
				ctx.fillStyle = '#110f29';
				ctx.fillRect(b.x, by, b.w, b.h + 14);
				// Spire antenna with blinking beacon
				ctx.fillStyle = '#241e4a';
				ctx.fillRect(b.x + Math.floor(b.w / 2), by - 9, 1, 9);
				if ((frame + i * 11) % 36 < 18) {
					ctx.fillStyle = i % 2 === 0 ? '#ff2a85' : '#00f5d4';
					ctx.fillRect(b.x + Math.floor(b.w / 2), by - 10, 2, 2);
				}
				// Distant tiny windows
				for (let wy = by + 6; wy < PIXEL_H - 22; wy += 6) {
					for (let wx = b.x + 3; wx < b.x + b.w - 3; wx += 5) {
						const h = (wx * 7 + wy * 13 + i * 17) % 13;
						if (h < 3) {
							ctx.fillStyle = h === 0 ? '#38bdf8' : '#7c3aed';
							ctx.fillRect(wx, wy, 2, 2);
						}
					}
				}
			}

			// Foreground cyberpunk towers + neon signs
			for (let i = 0; i < cyberFrontTowers.length; i++) {
				const b = cyberFrontTowers[i];
				const by = PIXEL_H - b.h - 12;
				ctx.fillStyle = '#090918';
				ctx.fillRect(b.x, by, b.w, b.h + 12);
				// Neon roof trim
				ctx.fillStyle = b.neon;
				ctx.fillRect(b.x, by, b.w, 1);

				// Vertical neon billboard on building edge
				const flicker = (frame + i * 19) % 47 !== 0;
				if (flicker) {
					ctx.fillStyle = b.neon;
					ctx.fillRect(b.x + 2, b.signY, 3, 14);
					ctx.fillStyle = '#ffffff';
					ctx.fillRect(b.x + 3, b.signY + 2, 1, 3);
					ctx.fillRect(b.x + 3, b.signY + 7, 1, 4);
				}

				// Horizontal holographic ad panel on alternating buildings
				if (i % 2 === 1) {
					const adY = by + 8;
					ctx.fillStyle = '#1b1035';
					ctx.fillRect(b.x + 6, adY, b.w - 9, 8);
					ctx.fillStyle = b.neon;
					ctx.fillRect(b.x + 6, adY, b.w - 9, 1);
					ctx.fillRect(b.x + 6, adY + 7, b.w - 9, 1);
					const scrollX = (frame >> 1) % Math.max(4, b.w - 13);
					ctx.fillStyle = '#ffffff';
					ctx.fillRect(b.x + 8 + scrollX, adY + 3, 4, 2);
				}

				// Lit apartment windows
				for (let wy = by + 20; wy < PIXEL_H - 18; wy += 6) {
					for (let wx = b.x + 7; wx < b.x + b.w - 4; wx += 5) {
						const h = (wx * 11 + wy * 5 + i * 29) % 10;
						if (h < 4) {
							ctx.fillStyle = h === 0 ? b.neon : h === 1 ? '#ffd166' : '#64748b';
							ctx.fillRect(wx, wy, 2, 3);
						}
					}
				}
			}

			// Flying hover-cars with light trails
			for (const car of hoverCars) {
				car.x += car.vx;
				if (car.vx > 0 && car.x > PIXEL_W + 24) car.x = -24;
				if (car.vx < 0 && car.x < -24) car.x = PIXEL_W + 24;
				const cx = Math.floor(car.x);
				// Trail
				ctx.fillStyle = car.trail;
				if (car.vx > 0) {
					ctx.fillRect(cx - 14, car.y + 1, 14, 1);
				} else {
					ctx.fillRect(cx + car.w, car.y + 1, 14, 1);
				}
				// Chassis + headlight
				ctx.fillStyle = '#121226';
				ctx.fillRect(cx, car.y, car.w, 3);
				ctx.fillStyle = car.color;
				ctx.fillRect(car.vx > 0 ? cx + car.w - 2 : cx, car.y + 1, 2, 1);
				ctx.fillStyle = '#ffffff';
				ctx.fillRect(car.vx > 0 ? cx + car.w - 1 : cx, car.y + 1, 1, 1);
			}

			// Wet neon road reflection at bottom
			ctx.fillStyle = '#070611';
			ctx.fillRect(0, PIXEL_H - 14, PIXEL_W, 14);
			for (let i = 0; i < cyberFrontTowers.length; i++) {
				const b = cyberFrontTowers[i];
				const shimmer = Math.round(Math.sin(frame * 0.25 + i) * 2);
				ctx.fillStyle = b.neon;
				ctx.globalAlpha = 0.26;
				ctx.fillRect(b.x + 2 + shimmer, PIXEL_H - 12, 8, 2);
				ctx.fillRect(b.x + 1 - shimmer, PIXEL_H - 8, 12, 2);
				ctx.fillRect(b.x + 4 + shimmer, PIXEL_H - 4, 6, 1);
				ctx.globalAlpha = 1;
			}

			// Diagonal cyber rain
			ctx.fillStyle = 'rgba(125, 249, 255, 0.28)';
			for (const d of drops) {
				d.y += d.speed * 1.25;
				d.x -= d.speed * 0.45;
				if (d.y > PIXEL_H) {
					d.y = -d.len;
					d.x = (d.x + PIXEL_W + 30) % PIXEL_W;
				}
				if (d.x < 0) d.x += PIXEL_W;
				for (let k = 0; k < d.len; k++) {
					ctx.fillRect(Math.floor(d.x - k * 0.4), Math.floor(d.y + k), 1, 1);
				}
			}
		};

		const renderSynthwave = () => {
			const horizonY = 82;
			// Outrun sunset gradient sky
			drawBandedSky(
				ctx,
				['#0c0420', '#180736', '#2e0b4f', '#541263', '#8c1d6c', '#c9346c', '#f46a5f'],
				horizonY
			);

			// Upper stars
			for (let i = 0; i < 36; i++) {
				const s = stars[i];
				if (s.y >= 46) continue;
				const alpha = 0.3 + 0.7 * Math.abs(Math.sin(frame * s.speed + s.phase));
				ctx.fillStyle = `rgba(255, 245, 255, ${alpha.toFixed(2)})`;
				ctx.fillRect(s.x, s.y, 1, 1);
			}

			// Striped retro outrun sun
			const sunCx = 120;
			const sunCy = 66;
			const sunR = 26;
			const sunPalette = ['#fff3a8', '#ffd166', '#ff9f43', '#ff5e78', '#e11d74'];
			for (let dy = -sunR; dy <= sunR; dy++) {
				const y = sunCy + dy;
				if (y >= horizonY) continue;
				// Horizontal retro scanline cutouts in lower half of the sun
				if (dy > 2) {
					const stripePeriod = dy > 14 ? 4 : 5;
					const cutThickness = dy > 16 ? 2 : 1;
					if ((dy + Math.floor(frame / 10)) % stripePeriod < cutThickness) continue;
				}
				const dxMax = Math.floor(Math.sqrt(sunR * sunR - dy * dy));
				const ratio = (dy + sunR) / (sunR * 2);
				const colIdx = Math.min(sunPalette.length - 1, Math.floor(ratio * sunPalette.length));
				ctx.fillStyle = sunPalette[colIdx];
				ctx.fillRect(sunCx - dxMax, y, dxMax * 2 + 1, 1);
			}

			// Jagged synthwave mountains with neon ridge highlights
			const peaks = [
				{ x: 0, h: 16 },
				{ x: 24, h: 30 },
				{ x: 46, h: 18 },
				{ x: 70, h: 36 },
				{ x: 96, h: 14 },
				{ x: 120, h: 12 },
				{ x: 146, h: 18 },
				{ x: 172, h: 38 },
				{ x: 198, h: 20 },
				{ x: 222, h: 32 },
				{ x: 240, h: 16 },
			];
			for (let x = 0; x < PIXEL_W; x++) {
				let seg = 0;
				while (seg < peaks.length - 2 && x > peaks[seg + 1].x) seg++;
				const p0 = peaks[seg];
				const p1 = peaks[seg + 1];
				const t = (x - p0.x) / Math.max(1, p1.x - p0.x);
				const mh = Math.floor(p0.h + (p1.h - p0.h) * t);
				const topY = horizonY - mh;
				ctx.fillStyle = '#15082e';
				ctx.fillRect(x, topY, 1, mh);
				ctx.fillStyle = x < 120 ? '#ff4ecd' : '#22d3ee';
				ctx.fillRect(x, topY, 1, 1);
			}

			// Ground plane
			ctx.fillStyle = '#090318';
			ctx.fillRect(0, horizonY, PIXEL_W, PIXEL_H - horizonY);

			// Glowing horizon line
			ctx.fillStyle = '#ff4ecd';
			ctx.fillRect(0, horizonY, PIXEL_W, 1);
			ctx.fillStyle = 'rgba(255, 78, 205, 0.32)';
			ctx.fillRect(0, horizonY - 1, PIXEL_W, 1);
			ctx.fillRect(0, horizonY + 1, PIXEL_W, 2);

			// Perspective 3D scrolling horizontal lines
			const groundH = PIXEL_H - horizonY;
			const zOffset = (frame * 0.055) % 1;
			for (let i = 0; i < 11; i++) {
				const depth = (i + zOffset) / 11;
				const y = horizonY + Math.floor(depth * depth * groundH);
				if (y <= horizonY || y >= PIXEL_H) continue;
				ctx.fillStyle = i > 5 ? '#00f5d4' : '#d946ef';
				ctx.globalAlpha = 0.35 + depth * 0.65;
				ctx.fillRect(0, y, PIXEL_W, 1);
			}
			ctx.globalAlpha = 1;

			// Radiating perspective vertical grid lines
			const vanishX = PIXEL_W / 2;
			for (let lane = -8; lane <= 8; lane++) {
				const bottomX = vanishX + lane * 26;
				const topX = vanishX + lane * 4;
				ctx.fillStyle = Math.abs(lane) <= 2 ? '#ff4ecd' : '#7c3aed';
				for (let y = horizonY + 1; y < PIXEL_H; y++) {
					const frac = (y - horizonY) / groundH;
					const px = Math.floor(topX + (bottomX - topX) * frac);
					if (px >= 0 && px < PIXEL_W) {
						ctx.fillRect(px, y, 1, 1);
					}
				}
			}
		};

		const renderCampfire = () => {
			// Midnight forest sky
			drawBandedSky(ctx, ['#060b18', '#0a1426', '#101f36', '#172b42', '#1d364d'], 96);

			// Stars
			for (let i = 0; i < 48; i++) {
				const s = stars[i];
				if (s.y >= 76) continue;
				const alpha = 0.25 + 0.75 * Math.abs(Math.sin(frame * s.speed + s.phase));
				ctx.fillStyle = `rgba(225, 242, 255, ${alpha.toFixed(2)})`;
				ctx.fillRect(s.x, s.y, 1, 1);
			}

			// Crescent moon
			drawPixelCircle(ctx, 42, 24, 7, '#fef3c7');
			drawPixelCircle(ctx, 45, 22, 6, '#0a1426');

			// Distant pine ridge
			ctx.fillStyle = '#0c1824';
			for (let x = 0; x < PIXEL_W; x++) {
				const hill = Math.floor(14 + Math.sin(x * 0.04) * 6 + Math.cos(x * 0.09) * 3);
				ctx.fillRect(x, 96 - hill, 1, hill + 4);
			}

			// Background pine silhouettes
			const bgTrees = [12, 28, 44, 62, 78, 162, 178, 196, 212, 228];
			for (let i = 0; i < bgTrees.length; i++) {
				drawPineTree(ctx, bgTrees[i], 104, 24 + (i % 3) * 8, '#0b161f');
			}

			// Forest clearing ground
			ctx.fillStyle = '#0d181c';
			ctx.fillRect(0, 96, PIXEL_W, PIXEL_H - 96);
			ctx.fillStyle = '#142326';
			ctx.fillRect(0, 102, PIXEL_W, PIXEL_H - 102);

			// Warm flickering radial firelight on the clearing
			const flicker = Math.sin(frame * 0.35) * 3 + Math.cos(frame * 0.62) * 2;
			const glowR = Math.floor(38 + flicker);
			for (let r = glowR; r > 6; r -= 6) {
				ctx.fillStyle = 'rgba(255, 138, 43, 0.06)';
				ctx.fillRect(120 - r, 108 - Math.floor(r * 0.45), r * 2, Math.floor(r * 0.72));
			}

			// Foreground flanking pine trees with firelight edge highlight
			drawPineTree(ctx, 18, 120, 44, '#081017', '#3d2518');
			drawPineTree(ctx, 46, 114, 34, '#09131b', '#4d2b18');
			drawPineTree(ctx, 194, 114, 36, '#09131b', '#4d2b18');
			drawPineTree(ctx, 222, 122, 46, '#081017', '#3d2518');

			// Sitting log on the left
			ctx.fillStyle = '#2d1c15';
			ctx.fillRect(66, 112, 24, 5);
			ctx.fillStyle = '#472c20';
			ctx.fillRect(66, 112, 24, 1);
			ctx.fillStyle = '#5c3a29';
			ctx.fillRect(88, 113, 2, 3);

			// Stone ring & crossed firewood logs
			const fx = 120;
			const fy = 112;
			ctx.fillStyle = '#3b2419';
			ctx.fillRect(fx - 9, fy, 18, 3);
			ctx.fillRect(fx - 7, fy - 2, 14, 2);
			ctx.fillStyle = '#573624';
			ctx.fillRect(fx - 8, fy, 6, 1);
			// Stones
			ctx.fillStyle = '#4b5563';
			ctx.fillRect(fx - 11, fy + 2, 4, 2);
			ctx.fillRect(fx - 5, fy + 3, 4, 2);
			ctx.fillRect(fx + 1, fy + 3, 4, 2);
			ctx.fillRect(fx + 7, fy + 2, 4, 2);

			// Layered flickering pixel flames
			const sway1 = Math.round(Math.sin(frame * 0.38) * 2);
			const sway2 = Math.round(Math.cos(frame * 0.48) * 1.5);
			const hMod = Math.round(Math.sin(frame * 0.55) * 2);

			// Outer red-orange flame
			ctx.fillStyle = '#ea3b2e';
			ctx.fillRect(fx - 7, fy - 5, 14, 6);
			ctx.fillRect(fx - 5 + sway1, fy - 11 - hMod, 10, 7 + hMod);
			ctx.fillRect(fx - 3 + sway1, fy - 16 - hMod, 6, 6);
			ctx.fillRect(fx - 1 + sway2, fy - 20 - hMod, 2, 5);

			// Mid bright orange flame
			ctx.fillStyle = '#ff8c24';
			ctx.fillRect(fx - 5, fy - 4, 10, 5);
			ctx.fillRect(fx - 4 + sway2, fy - 9 - Math.max(0, hMod), 8, 6);
			ctx.fillRect(fx - 2 + sway1, fy - 14 - Math.max(0, hMod), 4, 5);

			// Inner yellow-white core
			ctx.fillStyle = '#ffd166';
			ctx.fillRect(fx - 3, fy - 3, 6, 4);
			ctx.fillRect(fx - 2 + sway2, fy - 7, 4, 4);
			ctx.fillStyle = '#fffbeb';
			ctx.fillRect(fx - 1, fy - 3, 2, 3);

			// Rising glowing embers
			for (const e of embers) {
				e.life++;
				e.x += e.vx + Math.sin(frame * 0.18 + e.maxLife) * 0.15;
				e.y += e.vy;
				if (e.life >= e.maxLife || e.y < 36) {
					e.x = fx + ((frame * 7 + e.maxLife) % 11) - 5;
					e.y = fy - 8;
					e.life = 0;
				}
				const alpha = Math.max(0.15, 1 - e.life / e.maxLife);
				ctx.fillStyle =
					e.life < 12
						? `rgba(255, 224, 102, ${alpha.toFixed(2)})`
						: `rgba(255, 107, 53, ${alpha.toFixed(2)})`;
				ctx.fillRect(Math.floor(e.x), Math.floor(e.y), 1, 1);
			}

			// Subtle forest fireflies
			for (let i = 0; i < 5; i++) {
				const pulse = Math.sin(frame * 0.08 + i * 2.1);
				if (pulse > 0.25) {
					const gx = (i * 47 + 24 + Math.round(Math.sin(frame * 0.04 + i) * 6)) % PIXEL_W;
					const gy = 86 + (i % 3) * 8;
					ctx.fillStyle = `rgba(190, 242, 100, ${(pulse * 0.85).toFixed(2)})`;
					ctx.fillRect(gx, gy, 1, 1);
				}
			}
		};

		const renderNightTrain = () => {
			const joltY = frame % 34 === 0 || frame % 34 === 3 ? 1 : 0;

			// Starry night sky outside window
			drawBandedSky(ctx, ['#090d1f', '#101836', '#17234a', '#202d5c', '#2b386b'], 92);

			// Moon gliding very slowly
			const moonX = (188 - Math.floor(frame * 0.04) + PIXEL_W) % PIXEL_W;
			drawPixelCircle(ctx, moonX, 26, 7, '#fff3c4');
			ctx.fillStyle = 'rgba(255, 243, 196, 0.14)';
			ctx.fillRect(moonX - 10, 16, 20, 20);

			// Stars
			for (let i = 0; i < 40; i++) {
				const s = stars[i];
				if (s.y >= 64) continue;
				const alpha = 0.25 + 0.75 * Math.abs(Math.sin(frame * s.speed + s.phase));
				ctx.fillStyle = `rgba(235, 244, 255, ${alpha.toFixed(2)})`;
				ctx.fillRect(s.x, s.y, 1, 1);
			}

			// Slow parallax distant mountains
			const mScroll = Math.floor(frame * 0.4) % PIXEL_W;
			ctx.fillStyle = '#121933';
			for (let x = 0; x < PIXEL_W; x++) {
				const sx = x + mScroll;
				const h = Math.floor(14 + Math.sin(sx * 0.03) * 7 + Math.cos(sx * 0.07) * 4);
				ctx.fillRect(x, 86 - h, 1, h + 14);
			}

			// Medium parallax passing city lights & buildings
			const cityScroll = (frame * 2) % 320;
			for (let i = 0; i < 16; i++) {
				const bx = ((((i * 22 - cityScroll) % 320) + 320) % 320) - 30;
				const bh = 16 + ((i * 13) % 24);
				const bw = 14 + (i % 3) * 4;
				const by = 92 - bh;
				ctx.fillStyle = '#0c1022';
				ctx.fillRect(bx, by, bw, bh + 12);
				for (let wy = by + 3; wy < 90; wy += 5) {
					for (let wx = bx + 2; wx < bx + bw - 2; wx += 4) {
						if ((wx + wy + i) % 3 === 0) {
							ctx.fillStyle = (i + wy) % 4 === 0 ? '#ffd166' : '#7dd3fc';
							ctx.fillRect(wx, wy, 2, 2);
						}
					}
				}
			}

			// Fast-passing tracks embankment & glowing streetlights
			ctx.fillStyle = '#080b16';
			ctx.fillRect(0, 92, PIXEL_W, 18);
			const poleScroll = (frame * 7) % 120;
			for (let p = -1; p < 3; p++) {
				const px = p * 120 - poleScroll + 120;
				// Utility pole
				ctx.fillStyle = '#06070f';
				ctx.fillRect(px, 14, 3, 94);
				ctx.fillRect(px - 4, 24, 11, 2);
				// Streetlamp glow passing
				ctx.fillStyle = '#ffd166';
				ctx.fillRect(px - 2, 26, 2, 2);
				ctx.fillStyle = 'rgba(255, 209, 102, 0.2)';
				ctx.fillRect(px - 6, 24, 10, 8);
			}

			// Swaying power lines between poles
			ctx.fillStyle = '#15192e';
			for (let x = 0; x < PIXEL_W; x += 2) {
				const sag = Math.floor(Math.sin((((x + poleScroll) % 120) / 120) * Math.PI) * 5);
				ctx.fillRect(x, 26 + sag, 2, 1);
				ctx.fillRect(x, 32 + sag, 2, 1);
			}

			// Occasional warm light streak across the window glass
			const streakCycle = frame % 95;
			if (streakCycle < 14) {
				const sx = PIXEL_W - streakCycle * 22;
				ctx.fillStyle = 'rgba(255, 224, 130, 0.16)';
				ctx.fillRect(sx, 14, 26, 86);
			}

			// Train cabin interior framing (with subtle rhythmic jolt)
			ctx.fillStyle = '#14121d';
			ctx.fillRect(0, 0, PIXEL_W, 14 + joltY);
			ctx.fillRect(0, 102 + joltY, PIXEL_W, PIXEL_H - 102);
			ctx.fillRect(0, 0, 18, PIXEL_H);
			ctx.fillRect(PIXEL_W - 18, 0, 18, PIXEL_H);

			// Window inner metallic trim
			ctx.fillStyle = '#2d293e';
			ctx.fillRect(17, 13 + joltY, PIXEL_W - 34, 2);
			ctx.fillRect(17, 101 + joltY, PIXEL_W - 34, 2);
			ctx.fillRect(17, 13 + joltY, 2, 90);
			ctx.fillRect(PIXEL_W - 19, 13 + joltY, 2, 90);

			// Cozy table ledge + warm cabin lamp glow + steaming tea cup
			ctx.fillStyle = '#211c2e';
			ctx.fillRect(18, 106 + joltY, PIXEL_W - 36, 4);
			ctx.fillStyle = '#382f4d';
			ctx.fillRect(18, 106 + joltY, PIXEL_W - 36, 1);

			// Warm dim interior ceiling lamp reflection
			ctx.fillStyle = 'rgba(255, 214, 153, 0.18)';
			ctx.fillRect(102, 10 + joltY, 36, 4);
			ctx.fillStyle = '#fde68a';
			ctx.fillRect(110, 11 + joltY, 20, 2);

			// Tiny cup on window table
			const cx = 186;
			const cy = 99 + joltY;
			ctx.fillStyle = '#e07a5f';
			ctx.fillRect(cx, cy, 7, 7);
			ctx.fillRect(cx + 7, cy + 2, 2, 3);
			const st = Math.floor(frame / 9) % 3;
			ctx.fillStyle = 'rgba(255,255,255,0.3)';
			ctx.fillRect(cx + 2, cy - 3 - st, 1, 2);
			ctx.fillRect(cx + 4, cy - 5 - ((st + 1) % 3), 1, 2);
		};

		const renderDeepSpace = () => {
			// Deep cosmos background
			drawBandedSky(ctx, ['#04050d', '#070817', '#0b0c22', '#0e0e28', '#08071a']);

			// Layered pixel nebula wisps (violet, magenta, cyan)
			for (let i = 0; i < 18; i++) {
				const nx = (i * 19 + 10) % PIXEL_W;
				const ny = 22 + Math.floor(Math.sin(i * 0.7 + frame * 0.01) * 18) + (i % 4) * 16;
				const nw = 24 + (i % 3) * 14;
				const nh = 8 + (i % 4) * 4;
				ctx.fillStyle =
					i % 3 === 0
						? 'rgba(139, 92, 246, 0.09)'
						: i % 3 === 1
							? 'rgba(236, 72, 153, 0.07)'
							: 'rgba(34, 211, 238, 0.07)';
				ctx.fillRect(nx - Math.floor(nw / 2), ny, nw, nh);
			}

			// Multi-depth twinkling starfield
			for (let i = 0; i < stars.length; i++) {
				const s = stars[i];
				const sy = (s.y + (i % 3) * 18) % PIXEL_H;
				const alpha = 0.22 + 0.78 * Math.abs(Math.sin(frame * s.speed + s.phase));
				ctx.fillStyle =
					i % 7 === 0
						? `rgba(186, 230, 253, ${alpha.toFixed(2)})`
						: i % 11 === 0
							? `rgba(254, 215, 170, ${alpha.toFixed(2)})`
							: `rgba(248, 250, 252, ${alpha.toFixed(2)})`;
				ctx.fillRect(s.x, sy, 1, 1);
				// Bright cross-shaped stars
				if (i % 13 === 0 && alpha > 0.72) {
					ctx.fillRect(s.x - 1, sy, 3, 1);
					ctx.fillRect(s.x, sy - 1, 1, 3);
				}
			}

			// Ringed gas giant planet (back rings -> planet body -> front rings)
			const px = 152;
			const py = 64;
			const pr = 22;

			// Back ring half (top-left to bottom-right behind planet)
			for (let a = 0; a < 180; a += 3) {
				const rad = (a * Math.PI) / 180;
				const rx = Math.cos(rad) * 44;
				const ry = Math.sin(rad) * 11;
				// Rotate ring -18 deg
				const cosT = 0.95;
				const sinT = -0.31;
				const gx = Math.round(px + rx * cosT - ry * sinT);
				const gy = Math.round(py + rx * sinT + ry * cosT);
				if (Math.sin(rad) >= 0) continue; // only back arc
				ctx.fillStyle = a % 6 === 0 ? '#f5d0fe' : '#a78bfa';
				ctx.fillRect(gx, gy, 2, 1);
			}

			// Planet sphere with atmospheric bands and crescent shadow
			for (let dy = -pr; dy <= pr; dy++) {
				const dxMax = Math.floor(Math.sqrt(pr * pr - dy * dy));
				const band = Math.floor((dy + pr) / 6) % 4;
				const baseCol =
					band === 0 ? '#7c3aed' : band === 1 ? '#a855f7' : band === 2 ? '#6366f1' : '#ec4899';
				for (let dx = -dxMax; dx <= dxMax; dx++) {
					const shade = dx + dy * 0.35;
					if (shade > pr * 0.42) {
						ctx.fillStyle = '#15102b';
					} else if (shade > pr * 0.1) {
						ctx.fillStyle = '#311d5c';
					} else if (shade < -pr * 0.55) {
						ctx.fillStyle = '#e9d5ff';
					} else {
						ctx.fillStyle = baseCol;
					}
					ctx.fillRect(px + dx, py + dy, 1, 1);
				}
			}

			// Front ring half (in front of planet)
			for (let a = 0; a < 360; a += 2) {
				const rad = (a * Math.PI) / 180;
				if (Math.sin(rad) < 0) continue;
				for (const scale of [36, 41, 45]) {
					const rx = Math.cos(rad) * scale;
					const ry = Math.sin(rad) * (scale * 0.25);
					const gx = Math.round(px + rx * 0.95 - ry * -0.31);
					const gy = Math.round(py + rx * -0.31 + ry * 0.95);
					ctx.fillStyle = scale === 41 ? '#fde68a' : scale === 36 ? '#c4b5fd' : '#38bdf8';
					ctx.fillRect(gx, gy, 2, 1);
				}
			}

			// Orbiting small moon
			const moonAngle = frame * 0.028;
			const mx = Math.round(px + Math.cos(moonAngle) * 58);
			const my = Math.round(py + Math.sin(moonAngle) * 20);
			drawPixelCircle(ctx, mx, my, 4, '#cbd5e1');
			ctx.fillStyle = '#64748b';
			ctx.fillRect(mx + 1, my - 1, 2, 3);

			// Periodic comets with glowing pixel tails
			for (const c of comets) {
				if (!c.active) {
					c.cooldown--;
					if (c.cooldown <= 0) {
						c.active = true;
						c.x = c.vx > 0 ? -10 : PIXEL_W + 10;
						c.y = 8 + ((frame * 13) % 52);
					}
				} else {
					c.x += c.vx;
					c.y += c.vy;
					for (let t = 0; t < 10; t++) {
						const tx = Math.floor(c.x - c.vx * t * 0.75);
						const ty = Math.floor(c.y - c.vy * t * 0.75);
						const alpha = (1 - t / 10) * 0.85;
						ctx.fillStyle = t === 0 ? '#ffffff' : `rgba(125, 211, 252, ${alpha.toFixed(2)})`;
						ctx.fillRect(tx, ty, t === 0 ? 2 : 1, t === 0 ? 2 : 1);
					}
					if (c.x < -30 || c.x > PIXEL_W + 30 || c.y > PIXEL_H + 20) {
						c.active = false;
						c.cooldown = 55 + ((frame * 7) % 65);
					}
				}
			}
		};

		const renderSakura = () => {
			// Serene moonlit indigo-plum night sky
			drawBandedSky(ctx, ['#0b0d24', '#141536', '#211c47', '#352559', '#4d3066']);

			// Stars
			for (let i = 0; i < 38; i++) {
				const s = stars[i];
				if (s.y >= 78) continue;
				const alpha = 0.25 + 0.75 * Math.abs(Math.sin(frame * s.speed + s.phase));
				ctx.fillStyle = `rgba(255, 240, 248, ${alpha.toFixed(2)})`;
				ctx.fillRect(s.x, s.y, 1, 1);
			}

			// Large luminous full moon + soft halo
			const mx = 68;
			const my = 42;
			drawPixelCircle(ctx, mx, my, 24, 'rgba(255, 232, 240, 0.08)');
			drawPixelCircle(ctx, mx, my, 18, 'rgba(255, 238, 245, 0.14)');
			drawPixelCircle(ctx, mx, my, 13, '#fff5f7');
			ctx.fillStyle = '#f8e1e7';
			ctx.fillRect(mx - 5, my - 4, 4, 3);
			ctx.fillRect(mx + 3, my + 2, 5, 3);

			// Drifting thin night clouds across moon
			const cloudX = Math.floor((frame * 0.22) % (PIXEL_W + 60)) - 30;
			ctx.fillStyle = 'rgba(219, 198, 235, 0.18)';
			ctx.fillRect(cloudX, 34, 34, 3);
			ctx.fillRect(cloudX + 8, 32, 18, 2);
			ctx.fillRect(((cloudX + 120) % (PIXEL_W + 40)) - 20, 52, 28, 3);

			// Distant misty mountain & tiny Japanese pagoda silhouette
			ctx.fillStyle = '#18142e';
			for (let x = 0; x < PIXEL_W; x++) {
				const h = Math.floor(16 + Math.sin(x * 0.025 + 1.2) * 8);
				ctx.fillRect(x, PIXEL_H - h, 1, h);
			}
			// Pagoda on left hill
			const pgX = 34;
			const pgY = PIXEL_H - 22;
			ctx.fillStyle = '#120e24';
			ctx.fillRect(pgX + 5, pgY - 18, 1, 5); // spire
			ctx.fillRect(pgX + 2, pgY - 13, 7, 2); // roof 3
			ctx.fillRect(pgX + 3, pgY - 11, 5, 3);
			ctx.fillRect(pgX + 1, pgY - 8, 9, 2); // roof 2
			ctx.fillRect(pgX + 2, pgY - 6, 7, 3);
			ctx.fillRect(pgX, pgY - 3, 11, 2); // roof 1
			ctx.fillRect(pgX + 2, pgY - 1, 7, 5);
			ctx.fillStyle = '#ffd166';
			ctx.fillRect(pgX + 5, pgY + 1, 1, 2); // tiny warm lantern window

			// Gnarled sakura tree branch sweeping from upper-right
			const sway = Math.round(Math.sin(frame * 0.055) * 1.2);
			ctx.fillStyle = '#1d1224';
			ctx.fillRect(PIXEL_W - 22, 0, 22, 18);
			ctx.fillRect(PIXEL_W - 44, 12, 28, 8);
			ctx.fillRect(PIXEL_W - 72, 18 + sway, 34, 6);
			ctx.fillRect(PIXEL_W - 104, 24 + sway, 38, 4);
			ctx.fillRect(PIXEL_W - 128, 22 + sway, 28, 3);
			// Sub-branches
			ctx.fillRect(PIXEL_W - 62, 24 + sway, 4, 14);
			ctx.fillRect(PIXEL_W - 86, 28 + sway, 3, 12);
			ctx.fillRect(PIXEL_W - 42, 20, 4, 18);

			// Layered lush sakura blossom clusters
			const clusters = [
				{ x: 222, y: 16, r: 12 },
				{ x: 200, y: 20, r: 11 },
				{ x: 178, y: 24 + sway, r: 10 },
				{ x: 154, y: 28 + sway, r: 9 },
				{ x: 132, y: 25 + sway, r: 8 },
				{ x: 114, y: 24 + sway, r: 7 },
				{ x: 186, y: 38 + sway, r: 8 },
				{ x: 158, y: 40 + sway, r: 7 },
				{ x: 214, y: 36, r: 9 },
			];
			for (const cl of clusters) {
				drawPixelCircle(ctx, cl.x, cl.y, cl.r, '#be4b78');
				drawPixelCircle(ctx, cl.x - 2, cl.y - 2, Math.max(3, cl.r - 2), '#f472b6');
				drawPixelCircle(ctx, cl.x - 3, cl.y - 3, Math.max(2, cl.r - 4), '#fbcfe8');
				ctx.fillStyle = '#fff1f2';
				ctx.fillRect(cl.x - 4, cl.y - 4, 2, 2);
			}

			// Fluttering falling sakura petals
			for (const p of petals) {
				p.x += p.vx + Math.sin(frame * 0.09 + p.phase) * 0.38;
				p.y += p.vy + Math.cos(frame * 0.11 + p.phase) * 0.12;
				if (p.y > PIXEL_H + 4 || p.x < -4) {
					p.x = 90 + ((p.x + PIXEL_W + frame * 7) % (PIXEL_W - 70));
					p.y = -3 - ((frame + Math.floor(p.phase * 10)) % 14);
				}
				ctx.fillStyle = p.color;
				const px = Math.floor(p.x);
				const py = Math.floor(p.y);
				ctx.fillRect(px, py, p.size, 1);
				if (p.size > 1) {
					ctx.fillRect(px + (Math.sin(frame * 0.2 + p.phase) > 0 ? 1 : 0), py + 1, 1, 1);
				}
			}
		};

		const render = (now: number) => {
			if (document.hidden) {
				rafId = 0;
				return;
			}
			rafId = requestAnimationFrame(render);
			if (now - lastTick < 66) return; // ~15 FPS для аутентичного pixel-art и минимальной нагрузки CPU
			lastTick = now;
			frame++;

			switch (mode) {
				case 'pixel-cat-rain':
					renderCatScene('rain');
					break;
				case 'pixel-cat-roof':
					renderCatScene('roof');
					break;
				case 'pixel-cyber-city':
					renderCyberCity();
					break;
				case 'pixel-synthwave':
					renderSynthwave();
					break;
				case 'pixel-campfire':
					renderCampfire();
					break;
				case 'pixel-train':
					renderNightTrain();
					break;
				case 'pixel-space':
					renderDeepSpace();
					break;
				case 'pixel-sakura':
					renderSakura();
					break;
			}
		};

		const onVisibility = () => {
			if (!document.hidden && !rafId) {
				lastTick = 0;
				rafId = requestAnimationFrame(render);
			}
		};
		document.addEventListener('visibilitychange', onVisibility);
		if (!document.hidden) {
			rafId = requestAnimationFrame(render);
		}
		return () => {
			document.removeEventListener('visibilitychange', onVisibility);
			if (rafId) cancelAnimationFrame(rafId);
		};
	}, [mode]);

	return (
		<canvas
			ref={canvasRef}
			width={PIXEL_W}
			height={PIXEL_H}
			className="w-full h-full object-cover"
			style={{ imageRendering: 'pixelated' }}
		/>
	);
}

export function LiveWallpaper() {
	const currentTrack = usePlayerStore(state => state.currentTrack);
	const maxPerfEffective = usePerformanceStore(state => state.maxPerfEffective);
	const {
		mode,
		customUrl,
		customFileUrl,
		customMediaType,
		blur,
		brightness,
		opacity,
		pixelated,
		hydrateCustomFile,
	} = useWallpaperStore();

	useEffect(() => {
		const showWallpaper = mode !== 'off' && !maxPerfEffective;
		document.documentElement.setAttribute('data-wallpaper', showWallpaper ? 'on' : 'off');
		document.documentElement.setAttribute(
			'data-wallpaper-pixel',
			showWallpaper && pixelated && blur === 0 ? 'on' : 'off'
		);
		return () => document.documentElement.setAttribute('data-wallpaper', 'off');
	}, [mode, pixelated, blur, maxPerfEffective]);

	useEffect(() => {
		if (mode === 'custom-file' && !maxPerfEffective) {
			void hydrateCustomFile();
		}
	}, [mode, maxPerfEffective, hydrateCustomFile]);

	const videoRef = useRef<HTMLVideoElement | null>(null);
	const mediaSrc = mode === 'custom-file' ? customFileUrl : customUrl;

	useEffect(() => {
		const video = videoRef.current;
		return () => {
			if (!video) return;
			try {
				video.pause();
				video.removeAttribute('src');
				video.load();
			} catch {
				// Ignore teardown errors
			}
		};
	}, [mode, mediaSrc, customMediaType, maxPerfEffective]);

	if (mode === 'off' || maxPerfEffective) return null;

	const filterStr = `${blur > 0 ? `blur(${blur}px) ` : ''}brightness(${brightness})`;
	const scaleStyle = blur > 0 ? 'scale(1.06)' : 'scale(1)';

	const commonStyle: React.CSSProperties = {
		position: 'fixed',
		inset: 0,
		zIndex: 0,
		pointerEvents: 'none',
		opacity,
		filter: filterStr,
		transform: scaleStyle,
		transition: 'opacity 0.35s ease, filter 0.35s ease',
	};

	if (mode === 'album') {
		if (!currentTrack?.artwork) return null;
		return (
			<div
				className="unisono-ambient-bg unisono-live-wallpaper"
				style={{
					...commonStyle,
					backgroundImage: `url("${currentTrack.artwork}")`,
					backgroundSize: 'cover',
					backgroundPosition: 'center',
				}}
			/>
		);
	}

	if (isPixelWallpaperMode(mode)) {
		return (
			<div
				className="unisono-ambient-bg unisono-live-wallpaper overflow-hidden"
				style={commonStyle}
			>
				<PixelSceneCanvas mode={mode} />
			</div>
		);
	}

	if (!mediaSrc) return null;

	return (
		<div className="unisono-ambient-bg unisono-live-wallpaper overflow-hidden" style={commonStyle}>
			{customMediaType === 'video' ? (
				<video
					ref={videoRef}
					key={mediaSrc}
					src={mediaSrc}
					autoPlay
					loop
					muted
					playsInline
					className="w-full h-full object-cover"
					style={{ imageRendering: pixelated ? 'pixelated' : 'auto' }}
				/>
			) : (
				<img
					src={mediaSrc}
					alt=""
					className="w-full h-full object-cover"
					style={{ imageRendering: pixelated ? 'pixelated' : 'auto' }}
				/>
			)}
		</div>
	);
}
