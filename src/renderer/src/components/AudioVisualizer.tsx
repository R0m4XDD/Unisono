import React, { useEffect, useRef, useState } from 'react';
import { playerEngine } from '@renderer/audio/PlayerEngine';
import usePlayerStore from '@renderer/store/playerStore';
import { useAudioStudioStore } from '@renderer/store/audioStudioStore';
import { cn } from '@renderer/lib/utils';

export type VisualizerMode = 'bars' | 'wave' | 'off';

const STORAGE_KEY = 'unisono:visualizer-mode';
const MODE_EVENT = 'unisono:visualizer:mode';
const MODE_ORDER: VisualizerMode[] = ['bars', 'wave', 'off'];

export const VISUALIZER_LABELS: Record<VisualizerMode, string> = {
	bars: 'Спектр',
	wave: 'Волна',
	off: 'Выкл',
};

function readStoredMode(): VisualizerMode {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw === 'bars' || raw === 'wave' || raw === 'off') return raw;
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
	const next = MODE_ORDER[(MODE_ORDER.indexOf(current) + 1) % MODE_ORDER.length];
	setVisualizerModeGlobal(next);
	return next;
}

export function useVisualizerMode(): [VisualizerMode, (mode: VisualizerMode) => void, () => void] {
	const [mode, setMode] = useState<VisualizerMode>(readStoredMode);

	useEffect(() => {
		const onModeChange = (e: Event): void => {
			const next = (e as CustomEvent<VisualizerMode>).detail;
			if (next === 'bars' || next === 'wave' || next === 'off') {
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
	const ecoModeActive = useAudioStudioStore(s => s.ecoModeActive);
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const smoothRef = useRef<Float32Array>(new Float32Array(64));
	const tempRef = useRef<Float32Array>(new Float32Array(64));
	const waveEnergyRef = useRef({ bass: 0, mid: 0, treble: 0, phase: 0 });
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
		if (!canvas || mode === 'off' || ecoModeActive) return;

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
		}

		let freqBuf: Uint8Array<ArrayBuffer> | null = null;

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

			// Плавный переход цвета (независимо от FPS)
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
				const attack = 1 - Math.exp(-11 * dt);
				const release = 1 - Math.exp(-4.2 * dt);

				if (hasFreqData && freqBuf) {
					const minBin = 1;
					const maxBin = Math.max(24, Math.floor(freqBuf.length * 0.78));

					for (let i = 0; i < barCount; i++) {
						// Мягкая логарифмическая кривая — баланс между басом и высокими
						const t0 = i / barCount;
						const t1 = (i + 1) / barCount;
						const start = Math.floor(minBin * Math.pow(maxBin / minBin, t0));
						const end = Math.max(start + 1, Math.floor(minBin * Math.pow(maxBin / minBin, t1)));

						let sum = 0;
						for (let j = start; j < end && j < freqBuf.length; j++) {
							sum += freqBuf[j];
						}
						const avg = sum / Math.max(1, end - start) / 255;
						// Небольшой подъём правого края, чтобы высокие частоты не проседали
						const tilt = 0.82 + t0 * 0.48;
						tempRef.current[i] = Math.min(1, Math.pow(avg, 1.05) * tilt);
					}

					// Пространственное сглаживание между соседями (убирает «пилу»)
					for (let i = 0; i < barCount; i++) {
						const left = tempRef.current[Math.max(0, i - 1)];
						const center = tempRef.current[i];
						const right = tempRef.current[Math.min(barCount - 1, i + 1)];
						const target = left * 0.22 + center * 0.56 + right * 0.22;

						const prev = smoothRef.current[i];
						const factor = target > prev ? attack : release;
						const next = prev + (target - prev) * factor;
						smoothRef.current[i] = next;
						if (next > maxEnergy) maxEnergy = next;
					}
				} else {
					for (let i = 0; i < barCount; i++) {
						smoothRef.current[i] *= Math.exp(-5.5 * dt);
						if (smoothRef.current[i] > maxEnergy) maxEnergy = smoothRef.current[i];
					}
				}

				if (maxEnergy > 0.008) {
					const gap = variant === 'focus' ? 5 : 4;
					const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);
					const maxH = height * (variant === 'focus' ? 0.86 : 0.8);
					const alphaTop = variant === 'focus' ? 0.72 : 0.56;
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
				}
			} else {
				// Плавная двухслойная волна, управляемая энергией баса и середины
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

				maxEnergy = Math.max(state.bass, state.mid, state.treble);
				state.phase += dt * (1.8 + state.bass * 3.2);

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

					// Задняя более мягкая волна
					drawRibbon(
						0.82,
						2.6,
						1.4,
						variant === 'focus' ? 0.38 : 0.28,
						variant === 'focus' ? 0.14 : 0.1,
						variant === 'focus' ? 2 : 1.5
					);
					// Передняя основная волна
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
			document.removeEventListener('visibilitychange', onVisibility);
			if (rafId) cancelAnimationFrame(rafId);
			ro.disconnect();
		};
	}, [mode, isPlaying, variant, ecoModeActive]);

	if (mode === 'off' || ecoModeActive) return null;

	return (
		<canvas
			ref={canvasRef}
			aria-hidden="true"
			className={cn('pointer-events-none select-none', className)}
		/>
	);
}
