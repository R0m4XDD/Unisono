import { usePerformanceStore } from '../store/performanceStore';
import React, { useEffect, useRef, useState } from 'react';
import { playerEngine } from '@renderer/audio/PlayerEngine';
import usePlayerStore from '@renderer/store/playerStore';
import { cn } from '@renderer/lib/utils';

export type VisualizerMode = 'bars' | 'mirror' | 'peaks' | 'wave' | 'pulse' | 'particles' | 'off';

const STORAGE_KEY = 'unisono:visualizer-mode';
const MODE_EVENT = 'unisono:visualizer:mode';
const MODE_ORDER: VisualizerMode[] = [
	'bars',
	'mirror',
	'peaks',
	'wave',
	'pulse',
	'particles',
	'off',
];
const VALID_MODES = new Set<string>(MODE_ORDER);

export const VISUALIZER_LABELS: Record<VisualizerMode, string> = {
	bars: 'Спектр',
	mirror: 'Зеркало',
	peaks: 'Пики',
	wave: 'Волна',
	pulse: 'Импульс',
	particles: 'Искры',
	off: 'Выкл',
};

function readStoredMode(): VisualizerMode {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw && VALID_MODES.has(raw)) return raw as VisualizerMode;
	} catch {
		// ignore storage errors
	}
	return 'bars';
}

export function setVisualizerModeGlobal(mode: VisualizerMode): void {
	try {
		localStorage.setItem(STORAGE_KEY, mode);
	} catch {
		// ignore storage errors
	}
	window.dispatchEvent(new CustomEvent<VisualizerMode>(MODE_EVENT, { detail: mode }));
}

export function cycleVisualizerMode(current: VisualizerMode): VisualizerMode {
	const idx = MODE_ORDER.indexOf(current);
	const next = MODE_ORDER[(idx >= 0 ? idx + 1 : 0) % MODE_ORDER.length];
	setVisualizerModeGlobal(next);
	return next;
}

export function useVisualizerMode(): [VisualizerMode, (mode: VisualizerMode) => void, () => void] {
	const [mode, setMode] = useState<VisualizerMode>(readStoredMode);

	useEffect(() => {
		const onModeChange = (e: Event): void => {
			const next = (e as CustomEvent<VisualizerMode>).detail;
			if (next && VALID_MODES.has(next)) {
				setMode(next);
			}
		};
		window.addEventListener(MODE_EVENT, onModeChange);
		return () => window.removeEventListener(MODE_EVENT, onModeChange);
	}, []);

	return [mode, setVisualizerModeGlobal, () => cycleVisualizerMode(mode)];
}

function parseRgb(raw: string): [number, number, number] | null {
	const nums = raw.match(/\d+/g);
	if (nums && nums.length >= 3) {
		return [Number(nums[0]), Number(nums[1]), Number(nums[2])];
	}
	return null;
}

function readAccentRgb(): [number, number, number] {
	const style = getComputedStyle(document.documentElement);
	const themeRgb = parseRgb(style.getPropertyValue('--accent').trim());
	const dynamicRgb = parseRgb(style.getPropertyValue('--dynamic-accent').trim());

	const isDefaultDynamic =
		dynamicRgb && dynamicRgb[0] === 96 && dynamicRgb[1] === 165 && dynamicRgb[2] === 250;

	const isDull = dynamicRgb ? Math.max(...dynamicRgb) - Math.min(...dynamicRgb) < 35 : true;
	if (dynamicRgb && !isDefaultDynamic && !isDull) return dynamicRgb;
	if (themeRgb) return themeRgb;
	return [236, 72, 153];
}

interface SparkParticle {
	x: number;
	y: number;
	vx: number;
	vy: number;
	size: number;
	alpha: number;
	life: number;
	maxLife: number;
}

interface AudioVisualizerProps {
	variant: 'bar' | 'focus';
	className?: string;
}

export function AudioVisualizer({
	variant,
	className,
}: AudioVisualizerProps): React.ReactElement | null {
	const [mode] = useVisualizerMode();
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const trackId = usePlayerStore(s => s.currentTrack?.id);
	const maxPerfEffective = usePerformanceStore(s => s.maxPerfEffective);
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const smoothRef = useRef<Float32Array>(new Float32Array(64));
	const tempRef = useRef<Float32Array>(new Float32Array(64));
	const peakRef = useRef<Float32Array>(new Float32Array(64));
	const waveEnergyRef = useRef({ bass: 0, mid: 0, treble: 0, phase: 0 });
	const particlesRef = useRef<SparkParticle[]>([]);
	const colorRef = useRef<[number, number, number]>(readAccentRgb());
	const targetColorRef = useRef<[number, number, number]>(readAccentRgb());

	useEffect(() => {
		const updateColor = (): void => {
			targetColorRef.current = readAccentRgb();
		};
		updateColor();
		const timer = setTimeout(updateColor, 350);
		return () => clearTimeout(timer);
	}, [trackId, mode]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas || mode === 'off' || maxPerfEffective) return;

		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		let rafId = 0;
		let width = 0;
		let height = 0;
		let lastTime = performance.now();

		const resize = (): void => {
			const rect = canvas.getBoundingClientRect();
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			width = rect.width;
			height = rect.height;
			canvas.width = Math.max(1, Math.floor(width * dpr));
			canvas.height = Math.max(1, Math.floor(height * dpr));
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		};

		resize();
		const ro = new ResizeObserver(resize);
		ro.observe(canvas);

		const barCount = variant === 'focus' ? 52 : 40;
		if (smoothRef.current.length < barCount) {
			smoothRef.current = new Float32Array(barCount);
			tempRef.current = new Float32Array(barCount);
			peakRef.current = new Float32Array(barCount);
		}

		let freqBuf: Uint8Array<ArrayBuffer> | null = null;

		const updateSpectrumBars = (hasFreqData: boolean, dt: number): number => {
			let maxE = 0;
			const attack = 1 - Math.exp(-11 * dt);
			const release = 1 - Math.exp(-4.2 * dt);

			if (hasFreqData && freqBuf) {
				const minBin = 1;
				const maxBin = Math.max(24, Math.floor(freqBuf.length * 0.78));

				for (let i = 0; i < barCount; i++) {
					const t0 = i / barCount;
					const t1 = (i + 1) / barCount;
					const start = Math.floor(minBin * Math.pow(maxBin / minBin, t0));
					const end = Math.max(start + 1, Math.floor(minBin * Math.pow(maxBin / minBin, t1)));

					let sum = 0;
					for (let j = start; j < end && j < freqBuf.length; j++) {
						sum += freqBuf[j];
					}
					const avg = sum / Math.max(1, end - start) / 255;
					const tilt = 0.82 + t0 * 0.48;
					tempRef.current[i] = Math.min(1, Math.pow(avg, 1.05) * tilt);
				}

				for (let i = 0; i < barCount; i++) {
					const left = tempRef.current[Math.max(0, i - 1)];
					const center = tempRef.current[i];
					const right = tempRef.current[Math.min(barCount - 1, i + 1)];
					const target = left * 0.22 + center * 0.56 + right * 0.22;

					const prev = smoothRef.current[i];
					const factor = target > prev ? attack : release;
					const next = prev + (target - prev) * factor;
					smoothRef.current[i] = next;
					if (next > peakRef.current[i]) {
						peakRef.current[i] = next;
					} else {
						peakRef.current[i] = Math.max(next, peakRef.current[i] - dt * 0.42);
					}
					if (next > maxE) maxE = next;
					if (peakRef.current[i] > maxE) maxE = peakRef.current[i];
				}
			} else {
				for (let i = 0; i < barCount; i++) {
					smoothRef.current[i] *= Math.exp(-5.5 * dt);
					peakRef.current[i] = Math.max(0, peakRef.current[i] - dt * 0.55);
					if (smoothRef.current[i] > maxE) maxE = smoothRef.current[i];
					if (peakRef.current[i] > maxE) maxE = peakRef.current[i];
				}
			}
			return maxE;
		};

		const updateBandEnergies = (hasFreqData: boolean, dt: number): number => {
			const state = waveEnergyRef.current;
			let targetBass = 0;
			let targetMid = 0;
			let targetTreble = 0;

			if (hasFreqData && freqBuf) {
				const len = freqBuf.length;
				let bSum = 0;
				let mSum = 0;
				let tSum = 0;
				const bEnd = Math.max(2, Math.floor(len * 0.1));
				const mEnd = Math.max(bEnd + 2, Math.floor(len * 0.35));
				const tEnd = Math.max(mEnd + 2, Math.floor(len * 0.7));

				for (let i = 1; i < bEnd; i++) bSum += freqBuf[i];
				for (let i = bEnd; i < mEnd; i++) mSum += freqBuf[i];
				for (let i = mEnd; i < tEnd; i++) tSum += freqBuf[i];

				targetBass = bSum / Math.max(1, bEnd - 1) / 255;
				targetMid = mSum / Math.max(1, mEnd - bEnd) / 255;
				targetTreble = tSum / Math.max(1, tEnd - mEnd) / 255;
			}

			const up = 1 - Math.exp(-8 * dt);
			const down = 1 - Math.exp(-3.2 * dt);
			state.bass += (targetBass - state.bass) * (targetBass > state.bass ? up : down);
			state.mid += (targetMid - state.mid) * (targetMid > state.mid ? up : down);
			state.treble += (targetTreble - state.treble) * (targetTreble > state.treble ? up : down);
			state.phase += dt * (1.8 + state.bass * 3.4);

			return Math.max(state.bass, state.mid, state.treble);
		};

		const draw = (now: number): void => {
			if (document.hidden) {
				rafId = 0;
				return;
			}
			const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
			lastTime = now;

			ctx.clearRect(0, 0, width, height);
			if (width < 4 || height < 4) {
				if (isPlaying) rafId = requestAnimationFrame(draw);
				return;
			}

			const colorLerp = 1 - Math.exp(-4.5 * dt);
			const cur = colorRef.current;
			const tgt = targetColorRef.current;
			cur[0] += (tgt[0] - cur[0]) * colorLerp;
			cur[1] += (tgt[1] - cur[1]) * colorLerp;
			cur[2] += (tgt[2] - cur[2]) * colorLerp;
			const r = Math.round(cur[0]);
			const g = Math.round(cur[1]);
			const b = Math.round(cur[2]);

			const analyser = playerEngine.getAnalyser();
			if (analyser && analyser.smoothingTimeConstant < 0.88) {
				analyser.smoothingTimeConstant = 0.88;
			}

			let hasFreqData = false;
			if (analyser && isPlaying) {
				const bins = analyser.frequencyBinCount;
				if (!freqBuf || freqBuf.length !== bins) {
					freqBuf = new Uint8Array(new ArrayBuffer(bins));
				}
				analyser.getByteFrequencyData(freqBuf);
				hasFreqData = true;
			}

			let maxEnergy = 0;

			if (mode === 'bars') {
				maxEnergy = updateSpectrumBars(hasFreqData, dt);
				if (maxEnergy > 0.008) {
					const gap = variant === 'focus' ? 5 : 4;
					const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);
					const maxH = height * (variant === 'focus' ? 0.86 : 0.8);
					const alphaTop = variant === 'focus' ? 0.74 : 0.56;
					const alphaBottom = variant === 'focus' ? 0.08 : 0.04;

					const grad = ctx.createLinearGradient(0, height - maxH, 0, height);
					grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alphaTop})`);
					grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${alphaBottom})`);
					ctx.fillStyle = grad;

					ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${variant === 'focus' ? 0.55 : 0.45})`;
					ctx.shadowBlur = variant === 'focus' ? 14 : 9;

					for (let i = 0; i < barCount; i++) {
						const val = smoothRef.current[i];
						const h = Math.max(2, val * maxH);
						const x = i * (barW + gap);
						const y = height - h;
						const radius = Math.min(barW / 2, 4);
						ctx.beginPath();
						ctx.roundRect(x, y, barW, h, [radius, radius, 0, 0]);
						ctx.fill();
					}
					ctx.shadowBlur = 0;
				}
			} else if (mode === 'mirror') {
				maxEnergy = updateSpectrumBars(hasFreqData, dt);
				if (maxEnergy > 0.008) {
					const gap = variant === 'focus' ? 5 : 4;
					const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);
					const cy = height * 0.54;
					const maxUp = cy * 0.88;
					const maxDown = (height - cy) * 0.78;

					const upGrad = ctx.createLinearGradient(0, cy - maxUp, 0, cy);
					upGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${variant === 'focus' ? 0.85 : 0.65})`);
					upGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.25)`);

					const downGrad = ctx.createLinearGradient(0, cy, 0, cy + maxDown);
					downGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.34)`);
					downGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.02)`);

					// Тонкая неоновая ось
					ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.22)`;
					ctx.fillRect(0, cy - 0.5, width, 1);

					ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.5)`;
					ctx.shadowBlur = variant === 'focus' ? 12 : 7;

					for (let i = 0; i < barCount; i++) {
						const val = smoothRef.current[i];
						const hUp = Math.max(2, val * maxUp);
						const hDown = Math.max(1.5, val * maxDown * 0.72);
						const x = i * (barW + gap);
						const radius = Math.min(barW / 2, 3);

						ctx.fillStyle = upGrad;
						ctx.beginPath();
						ctx.roundRect(x, cy - hUp, barW, hUp, [radius, radius, 0, 0]);
						ctx.fill();

						ctx.shadowBlur = 0;
						ctx.fillStyle = downGrad;
						ctx.beginPath();
						ctx.roundRect(x, cy + 1, barW, hDown, [0, 0, radius, radius]);
						ctx.fill();
					}
				}
			} else if (mode === 'peaks') {
				maxEnergy = updateSpectrumBars(hasFreqData, dt);
				if (maxEnergy > 0.008) {
					const gap = variant === 'focus' ? 5 : 4;
					const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);
					const maxH = height * (variant === 'focus' ? 0.86 : 0.82);
					const segH = variant === 'focus' ? 5 : 3;
					const segGap = variant === 'focus' ? 3 : 2;
					const stepY = segH + segGap;

					for (let i = 0; i < barCount; i++) {
						const val = smoothRef.current[i];
						const pk = peakRef.current[i];
						const x = i * (barW + gap);
						const activeH = val * maxH;
						const segCount = Math.floor(activeH / stepY);

						ctx.shadowBlur = 0;
						for (let s = 0; s < segCount; s++) {
							const ratio = s / Math.max(1, Math.floor(maxH / stepY));
							const y = height - (s + 1) * stepY;
							const alpha = (variant === 'focus' ? 0.25 : 0.2) + ratio * 0.65;
							ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
							ctx.beginPath();
							ctx.roundRect(x, y, barW, segH, 1.5);
							ctx.fill();
						}

						// Светящаяся падающая верхушка-пик
						if (pk > 0.03) {
							const py = Math.max(2, height - pk * maxH - segH);
							ctx.shadowColor = `rgba(255, 255, 255, 0.7)`;
							ctx.shadowBlur = variant === 'focus' ? 10 : 5;
							ctx.fillStyle = `rgba(255, 255, 255, ${variant === 'focus' ? 0.92 : 0.78})`;
							ctx.beginPath();
							ctx.roundRect(x, py, barW, Math.max(2, segH * 0.75), 1.5);
							ctx.fill();
						}
					}
					ctx.shadowBlur = 0;
				}
			} else if (mode === 'pulse') {
				const state = waveEnergyRef.current;
				maxEnergy = updateBandEnergies(hasFreqData, dt);

				if (maxEnergy > 0.008) {
					// Нижнее мягкое свечение от баса
					const glowRadius = Math.max(width * 0.55, 220);
					const glow = ctx.createRadialGradient(
						width / 2,
						height,
						10,
						width / 2,
						height,
						glowRadius
					);
					const glowAlpha = Math.min(0.45, state.bass * (variant === 'focus' ? 0.45 : 0.32));
					glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${glowAlpha.toFixed(3)})`);
					glow.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
					ctx.fillStyle = glow;
					ctx.fillRect(0, 0, width, height);

					// 3 гармонические энергетические дуги
					const layers = [
						{ amp: 0.95, freq: 1.5, speed: 1.0, alpha: variant === 'focus' ? 0.85 : 0.65, lw: 2.4 },
						{
							amp: 0.72,
							freq: 2.3,
							speed: -0.75,
							alpha: variant === 'focus' ? 0.5 : 0.36,
							lw: 1.8,
						},
						{ amp: 0.48, freq: 3.4, speed: 1.4, alpha: variant === 'focus' ? 0.35 : 0.25, lw: 1.3 },
					];

					for (let l = 0; l < layers.length; l++) {
						const layer = layers[l];
						const steps = 80;
						ctx.beginPath();
						for (let i = 0; i <= steps; i++) {
							const t = i / steps;
							const x = t * width;
							const arch = Math.sin(t * Math.PI);
							const pulse =
								Math.sin(t * Math.PI * layer.freq * 2 + state.phase * layer.speed + l * 1.1) *
								(0.55 * state.mid + 0.45 * state.treble);
							const lift =
								(state.bass * 0.7 + 0.3 * Math.abs(pulse)) *
								height *
								(variant === 'focus' ? 0.78 : 0.72) *
								layer.amp *
								Math.pow(arch, 1.2);
							const y = height - 4 - lift;
							if (i === 0) ctx.moveTo(x, y);
							else ctx.lineTo(x, y);
						}
						ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${layer.alpha})`;
						ctx.lineWidth = layer.lw;
						ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${layer.alpha})`;
						ctx.shadowBlur = variant === 'focus' ? 16 : 9;
						ctx.stroke();
					}
					ctx.shadowBlur = 0;
				}
			} else if (mode === 'particles') {
				const state = waveEnergyRef.current;
				maxEnergy = updateBandEnergies(hasFreqData, dt);
				const list = particlesRef.current;
				const maxParticles = variant === 'focus' ? 75 : 42;

				// Рождаем новые искры пропорционально энергии баса и середины
				if (isPlaying && maxEnergy > 0.04) {
					const spawnCount = Math.min(
						5,
						Math.floor((state.bass * 4.5 + state.mid * 2.5) * (variant === 'focus' ? 1.3 : 0.9))
					);
					for (let s = 0; s < spawnCount && list.length < maxParticles; s++) {
						const speedScale = 0.7 + state.bass * 1.6;
						list.push({
							x: Math.random() * width,
							y: height + 4,
							vx: (Math.random() - 0.5) * 42,
							vy: -(32 + Math.random() * (variant === 'focus' ? 95 : 48)) * speedScale,
							size: (variant === 'focus' ? 2.2 : 1.6) + Math.random() * (2.6 + state.bass * 3),
							alpha: 0.45 + Math.random() * 0.5,
							life: 0,
							maxLife: 1.1 + Math.random() * 1.4,
						});
					}
				}

				// Мягкая подложка свечения снизу
				if (maxEnergy > 0.01) {
					const baseGrad = ctx.createLinearGradient(0, height * 0.4, 0, height);
					baseGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
					baseGrad.addColorStop(
						1,
						`rgba(${r}, ${g}, ${b}, ${Math.min(0.28, state.bass * 0.32).toFixed(3)})`
					);
					ctx.fillStyle = baseGrad;
					ctx.fillRect(0, height * 0.4, width, height * 0.6);
				}

				for (let i = list.length - 1; i >= 0; i--) {
					const p = list[i];
					p.life += dt;
					if (p.life >= p.maxLife || p.y < -12) {
						list.splice(i, 1);
						continue;
					}
					p.x += p.vx * dt + Math.sin(p.life * 4 + i) * 14 * dt;
					p.y += p.vy * dt * (1 + state.bass * 0.6);
					const fade = 1 - p.life / p.maxLife;
					const curAlpha = p.alpha * fade;

					ctx.beginPath();
					ctx.arc(p.x, p.y, p.size * (0.6 + fade * 0.5), 0, Math.PI * 2);
					ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${curAlpha.toFixed(3)})`;
					ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${Math.min(1, curAlpha * 1.2).toFixed(3)})`;
					ctx.shadowBlur = variant === 'focus' ? 14 : 8;
					ctx.fill();
				}
				ctx.shadowBlur = 0;

				if (list.length > 0) maxEnergy = Math.max(maxEnergy, 0.05);
			} else {
				// Плавная двухслойная волна
				const state = waveEnergyRef.current;
				maxEnergy = updateBandEnergies(hasFreqData, dt);

				if (maxEnergy > 0.008) {
					const drawRibbon = (
						ampScale: number,
						freq: number,
						phaseOffset: number,
						lineAlpha: number,
						fillAlpha: number,
						lineWidth: number
					): void => {
						const steps = 72;
						const baseY = variant === 'focus' ? height * 0.58 : height * 0.62;
						const maxAmp = height * (variant === 'focus' ? 0.36 : 0.34) * ampScale;

						ctx.beginPath();
						for (let i = 0; i <= steps; i++) {
							const t = i / steps;
							const x = t * width;
							const env = Math.pow(Math.sin(t * Math.PI), 1.35);
							const primary = Math.sin(t * Math.PI * freq + state.phase + phaseOffset);
							const harmonic = Math.sin(
								t * Math.PI * (freq * 1.75) - state.phase * 0.7 + phaseOffset
							);
							const offset =
								(primary * (0.65 * state.bass + 0.35 * state.mid) +
									harmonic * (0.4 * state.mid + 0.3 * state.treble)) *
								maxAmp *
								env;
							const y = baseY - offset;

							if (i === 0) ctx.moveTo(x, y);
							else ctx.lineTo(x, y);
						}

						ctx.lineWidth = lineWidth;
						ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${lineAlpha})`;
						ctx.shadowColor = `rgba(${r}, ${g}, ${b}, ${lineAlpha * 0.75})`;
						ctx.shadowBlur = variant === 'focus' ? 14 : 8;
						ctx.stroke();

						ctx.lineTo(width, height);
						ctx.lineTo(0, height);
						ctx.closePath();
						const fillGrad = ctx.createLinearGradient(0, baseY - maxAmp, 0, height);
						fillGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${fillAlpha})`);
						fillGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
						ctx.shadowBlur = 0;
						ctx.fillStyle = fillGrad;
						ctx.fill();
					};

					drawRibbon(
						0.82,
						2.6,
						1.4,
						variant === 'focus' ? 0.38 : 0.28,
						variant === 'focus' ? 0.14 : 0.1,
						variant === 'focus' ? 2 : 1.5
					);
					drawRibbon(
						1.0,
						3.4,
						0,
						variant === 'focus' ? 0.82 : 0.62,
						variant === 'focus' ? 0.24 : 0.16,
						variant === 'focus' ? 2.6 : 2
					);
				}
			}

			if (isPlaying || maxEnergy > 0.008) {
				rafId = requestAnimationFrame(draw);
			} else {
				ctx.clearRect(0, 0, width, height);
			}
		};

		const onVisibility = (): void => {
			if (!document.hidden && !rafId && isPlaying) {
				lastTime = performance.now();
				rafId = requestAnimationFrame(draw);
			}
		};
		document.addEventListener('visibilitychange', onVisibility);
		if (!document.hidden) {
			rafId = requestAnimationFrame(draw);
		}

		return () => {
			cancelAnimationFrame(rafId);
			ro.disconnect();
			document.removeEventListener('visibilitychange', onVisibility);
		};
	}, [mode, isPlaying, variant, maxPerfEffective]);

	if (mode === 'off' || maxPerfEffective) return null;

	return (
		<canvas
			ref={canvasRef}
			aria-hidden="true"
			className={cn('pointer-events-none select-none', className)}
		/>
	);
}
