import React, { useEffect, useState, useCallback, useRef } from 'react';
import amurMeow1 from '../assets/sounds/amur-meow-1.mp3';
import amurMeow2 from '../assets/sounds/amur-meow-2.mp3';
import amurMeow3 from '../assets/sounds/amur-meow-3.mp3';
import knopaPurr1 from '../assets/sounds/knopa-purr-1.mp3';
import knopaPurr2 from '../assets/sounds/knopa-purr-2.mp3';

let activePetSample: HTMLAudioElement | null = null;
function playPetSample(urls: string[], volume: number, rateMin = 0.96, rateMax = 1.04): void {
	if (activePetSample) {
		try {
			activePetSample.pause();
			activePetSample.currentTime = 0;
		} catch {
			// ignore
		}
		activePetSample = null;
	}
	const pick = urls[Math.floor(Math.random() * urls.length)];
	const audio = new Audio(pick);
	audio.volume = volume;
	audio.playbackRate = rateMin + Math.random() * (rateMax - rateMin);
	activePetSample = audio;
	audio.onended = () => {
		if (activePetSample === audio) activePetSample = null;
	};
	void audio.play().catch(err => {
		console.warn('[CompanionPet] Audio play failed:', err);
	});
}
import { Heart, SkipForward, FileText, Gamepad2, Eye } from 'lucide-react';
import usePlayerStore from '../store/playerStore';
import { playerEngine } from '../audio/PlayerEngine';
import { usePetStore, isSputnikTrack } from '../store/petStore';
import { unisono } from '../unisono';
import type { UnifiedTrack } from '@shared/types';
import { cn } from '../lib/utils';

const IDLE_HIDE_AFTER_MS = 90000;

function toProviderId(id?: string): UnifiedTrack['providerId'] {
	if (id === 'ytmusic' || id === 'deezer' || id === 'soundcloud' || id === 'local') {
		return id;
	}
	return 'ytmusic';
}

// __UNISONO_PET_AUDIO_START__
let sharedPetAudioCtx: AudioContext | null = null;

function getPetAudioCtx(): AudioContext | null {
	try {
		const AudioCtor =
			window.AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!AudioCtor) return null;
		if (!sharedPetAudioCtx) sharedPetAudioCtx = new AudioCtor();
		if (sharedPetAudioCtx.state === 'suspended') {
			void sharedPetAudioCtx.resume();
		}
		return sharedPetAudioCtx;
	} catch {
		return null;
	}
}

function playPetSound(species: string) {
	const ctx = getPetAudioCtx();
	if (!ctx) return;
	const now = ctx.currentTime;

	if (species === 'uni') {
		[523.25, 659.25, 783.99].forEach((freq, idx) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			const start = now + idx * 0.055;
			osc.frequency.setValueAtTime(freq, start);
			osc.frequency.exponentialRampToValueAtTime(freq * 1.04, start + 0.14);
			gain.gain.setValueAtTime(0.001, start);
			gain.gain.exponentialRampToValueAtTime(0.04, start + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
			osc.connect(gain);
			gain.connect(ctx.destination);
			osc.start(start);
			osc.stop(start + 0.19);
		});
		return;
	}

	if (species === 'amur') {
		playPetSample([amurMeow1, amurMeow2, amurMeow3], 0.34, 0.96, 1.05);
		return;
	}

	if (species === 'knopa') {
		playPetSample([knopaPurr1, knopaPurr2], 0.35, 0.97, 1.03);
		return;
	}

	if (species === 'cat') {
		// ?????? ?????? ?????????? (26 ?? + 52 ?? ????? lowpass + ?????? ?????)
		const osc1 = ctx.createOscillator();
		const osc2 = ctx.createOscillator();
		const lfo = ctx.createOscillator();
		const lfoGain = ctx.createGain();
		const filter = ctx.createBiquadFilter();
		const master = ctx.createGain();

		osc1.type = 'sawtooth';
		osc1.frequency.setValueAtTime(26, now);
		osc2.type = 'triangle';
		osc2.frequency.setValueAtTime(52, now);

		lfo.type = 'sine';
		lfo.frequency.setValueAtTime(22, now);
		lfoGain.gain.setValueAtTime(0.025, now);

		filter.type = 'lowpass';
		filter.frequency.setValueAtTime(155, now);

		master.gain.setValueAtTime(0.001, now);
		master.gain.exponentialRampToValueAtTime(0.085, now + 0.12);
		master.gain.setValueAtTime(0.075, now + 0.48);
		master.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

		lfo.connect(lfoGain);
		lfoGain.connect(master.gain);
		osc1.connect(filter);
		osc2.connect(filter);
		filter.connect(master);
		master.connect(ctx.destination);

		osc1.start(now);
		osc2.start(now);
		lfo.start(now);
		osc1.stop(now + 0.75);
		osc2.stop(now + 0.75);
		lfo.stop(now + 0.75);
		return;
	}

	if (species === 'dog') {
		const triggerBark = (offset: number, baseFreq: number) => {
			const t0 = now + offset;
			const osc = ctx.createOscillator();
			const filter = ctx.createBiquadFilter();
			const gain = ctx.createGain();

			osc.type = 'sawtooth';
			osc.frequency.setValueAtTime(baseFreq * 1.45, t0);
			osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, t0 + 0.11);

			filter.type = 'bandpass';
			filter.Q.setValueAtTime(2.6, t0);
			filter.frequency.setValueAtTime(920, t0);
			filter.frequency.exponentialRampToValueAtTime(340, t0 + 0.12);

			gain.gain.setValueAtTime(0.001, t0);
			gain.gain.linearRampToValueAtTime(0.095, t0 + 0.015);
			gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.13);

			osc.connect(filter);
			filter.connect(gain);
			gain.connect(ctx.destination);
			osc.start(t0);
			osc.stop(t0 + 0.14);

			const len = Math.floor(ctx.sampleRate * 0.09);
			const buf = ctx.createBuffer(1, len, ctx.sampleRate);
			const ch = buf.getChannelData(0);
			for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
			const noise = ctx.createBufferSource();
			noise.buffer = buf;
			const nf = ctx.createBiquadFilter();
			nf.type = 'bandpass';
			nf.frequency.setValueAtTime(680, t0);
			const ng = ctx.createGain();
			ng.gain.setValueAtTime(0.05, t0);
			ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
			noise.connect(nf);
			nf.connect(ng);
			ng.connect(ctx.destination);
			noise.start(t0);
			noise.stop(t0 + 0.095);
		};

		triggerBark(0, 290);
		triggerBark(0.16, 325);
		return;
	}

	if (species === 'bunny') {
		// ?????? ?????? ????
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = 'sine';
		osc.frequency.setValueAtTime(760, now);
		osc.frequency.exponentialRampToValueAtTime(1080, now + 0.06);
		osc.frequency.exponentialRampToValueAtTime(840, now + 0.13);
		gain.gain.setValueAtTime(0.001, now);
		gain.gain.exponentialRampToValueAtTime(0.035, now + 0.03);
		gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
		osc.connect(gain);
		gain.connect(ctx.destination);
		osc.start(now);
		osc.stop(now + 0.15);
		return;
	}

	// Паучок — «вжик» паутинки + 3 тихих хитиновых щелчка
	const zip = ctx.createOscillator();
	const zipGain = ctx.createGain();
	zip.type = 'triangle';
	zip.frequency.setValueAtTime(1400, now);
	zip.frequency.exponentialRampToValueAtTime(420, now + 0.07);
	zipGain.gain.setValueAtTime(0.001, now);
	zipGain.gain.linearRampToValueAtTime(0.035, now + 0.01);
	zipGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
	zip.connect(zipGain);
	zipGain.connect(ctx.destination);
	zip.start(now);
	zip.stop(now + 0.08);

	[0.08, 0.13, 0.18].forEach((off, i) => {
		const c = ctx.createOscillator();
		const cg = ctx.createGain();
		c.type = 'square';
		c.frequency.setValueAtTime(920 + i * 190, now + off);
		c.frequency.exponentialRampToValueAtTime(300, now + off + 0.025);
		cg.gain.setValueAtTime(0.024, now + off);
		cg.gain.exponentialRampToValueAtTime(0.001, now + off + 0.028);
		c.connect(cg);
		cg.connect(ctx.destination);
		c.start(now + off);
		c.stop(now + off + 0.03);
	});
}
// __UNISONO_PET_AUDIO_END__

type PetAnimState = 'idle' | 'walk' | 'sleep' | 'petted' | 'drag';
type PetMood = 'calm' | 'wink' | 'sing' | 'hype' | 'surprised' | 'happy';

function PixelSprite({
	species,
	customPngUrl,
	isSleeping,
	frameTick,
	animState = 'idle',
	animStep = 0,
	showSilk = false,
	mood = 'calm',
	bassLevel = 0,
	midLevel = 0,
}: {
	species: string;
	customPngUrl: string | null;
	isSleeping: boolean;
	frameTick: number;
	animState?: PetAnimState;
	animStep?: number;
	showSilk?: boolean;
	mood?: PetMood;
	bassLevel?: number;
	midLevel?: number;
}) {
	if (species === 'custom' && customPngUrl) {
		return (
			<img
				src={customPngUrl}
				alt="Companion"
				referrerPolicy="no-referrer"
				className="w-[76px] h-[76px] object-contain pointer-events-none"
				style={{ imageRendering: 'pixelated' }}
			/>
		);
	}

	const state: PetAnimState = animState === 'idle' && isSleeping ? 'sleep' : animState;
	const step = (animStep + frameTick) % 2;
	const blink = state === 'idle' && frameTick % 9 === 0;
	const SIZE = 76;

	// === 1. УНИ (Фирменный звуковой дух Unisono — 32x32) ===
	if (species === 'uni') {
		const accent = 'rgb(var(--accent, 139 92 246))';
		if (state === 'sleep') {
			return (
				<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
					{/* Тень */}
					<rect x="6" y="27" width="20" height="2" fill="#000000" opacity="0.28" />
					{/* Дуга наушников */}
					<rect x="8" y="12" width="16" height="2" fill="#1E1B4B" />
					<rect x="9" y="13" width="14" height="2" fill="#4338CA" />
					<rect x="6" y="14" width="3" height="10" fill="#1E1B4B" />
					<rect x="23" y="14" width="3" height="10" fill="#1E1B4B" />
					{/* Амбушюры */}
					<rect x="3" y="16" width="4" height="9" fill="#1E1B4B" />
					<rect x="4" y="17" width="3" height="7" fill={accent} />
					<rect x="5" y="18" width="1" height="5" fill="#FFFFFF" opacity="0.5" />
					<rect x="25" y="16" width="4" height="9" fill="#1E1B4B" />
					<rect x="25" y="17" width="3" height="7" fill={accent} />
					<rect x="26" y="18" width="1" height="5" fill="#FFFFFF" opacity="0.5" />
					{/* Спящее тело Уни */}
					<rect x="8" y="15" width="16" height="12" fill="#1E1B4B" />
					<rect x="9" y="16" width="14" height="10" fill="#F5F3FF" />
					<rect x="9" y="23" width="14" height="3" fill="#DDD6FE" />
					{/* Закрытые глазки + румянец */}
					<rect x="11" y="20" width="3" height="1" fill="#1E1B4B" />
					<rect x="18" y="20" width="3" height="1" fill="#1E1B4B" />
					<rect x="10" y="21" width="2" height="1" fill="#F472B6" />
					<rect x="20" y="21" width="2" height="1" fill="#F472B6" />
					<rect x="15" y={step === 0 ? 22 : 21} width="2" height="1" fill={accent} />
					{/* Zzz */}
					<rect x="24" y={step === 0 ? 9 : 8} width="3" height="1" fill="#C4B5FD" />
					<rect x="25" y={step === 0 ? 10 : 9} width="1" height="1" fill="#C4B5FD" />
					<rect x="24" y={step === 0 ? 11 : 10} width="3" height="1" fill="#C4B5FD" />
				</svg>
			);
		}

		const eq1 =
			state === 'petted'
				? 3
				: bassLevel > 0.05
					? Math.max(1, Math.min(6, Math.round(1 + bassLevel * 5.2)))
					: step === 0
						? 4
						: 2;
		const eq2 =
			state === 'petted'
				? 5
				: midLevel > 0.05 || bassLevel > 0.05
					? Math.max(1, Math.min(6, Math.round(1 + (bassLevel * 0.55 + midLevel * 0.6) * 5.5)))
					: step === 0
						? 2
						: 5;
		const eq3 =
			state === 'petted'
				? 3
				: midLevel > 0.05
					? Math.max(1, Math.min(6, Math.round(1 + midLevel * 5.2)))
					: step === 0
						? 3
						: 1;
		const footL = state === 'walk' ? (step === 0 ? 26 : 25) : state === 'drag' ? 27 : 26;
		const footR = state === 'walk' ? (step === 0 ? 25 : 26) : state === 'drag' ? 26 : 26;

		return (
			<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
				<rect x="7" y="29" width="18" height="2" fill="#000000" opacity="0.25" />
				{/* Верхний эквалайзер или сердечко */}
				{state === 'petted' ? (
					<>
						<rect x="12" y="2" width="3" height="1" fill="#F472B6" />
						<rect x="17" y="2" width="3" height="1" fill="#F472B6" />
						<rect x="11" y="3" width="10" height="2" fill="#F472B6" />
						<rect x="12" y="3" width="2" height="1" fill="#FBCFE8" />
						<rect x="12" y="5" width="8" height="1" fill="#EC4899" />
						<rect x="14" y="6" width="4" height="1" fill="#EC4899" />
						<rect x="15" y="7" width="2" height="1" fill="#EC4899" />
					</>
				) : (
					<>
						<rect x="11" y={8 - eq1} width="2" height={eq1} fill="#38BDF8" />
						<rect x="15" y={8 - eq2} width="2" height={eq2} fill={accent} />
						<rect x="19" y={8 - eq3} width="2" height={eq3} fill="#F472B6" />
					</>
				)}
				{/* Ободок студийных наушников */}
				<rect x="8" y="8" width="16" height="2" fill="#1E1B4B" />
				<rect x="9" y="9" width="14" height="2" fill="#4338CA" />
				<rect x="11" y="9" width="10" height="1" fill="#818CF8" />
				<rect x="6" y="10" width="3" height="10" fill="#1E1B4B" />
				<rect x="23" y="10" width="3" height="10" fill="#1E1B4B" />
				{/* Неоновые чаши наушников */}
				<rect x="3" y="13" width="4" height="9" fill="#1E1B4B" />
				<rect x="4" y="14" width="3" height="7" fill={accent} />
				<rect x="5" y="15" width="1" height="5" fill="#FFFFFF" opacity="0.6" />
				<rect x="25" y="13" width="4" height="9" fill="#1E1B4B" />
				<rect x="25" y="14" width="3" height="7" fill={accent} />
				<rect x="26" y="15" width="1" height="5" fill="#FFFFFF" opacity="0.6" />
				{/* Контур и тело Уни */}
				<rect x="8" y="11" width="16" height="15" fill="#1E1B4B" />
				<rect x="9" y="12" width="14" height="13" fill="#F5F3FF" />
				<rect x="10" y="11" width="12" height="1" fill="#EDE9FE" />
				<rect x="9" y="22" width="14" height="3" fill="#DDD6FE" />
				{/* Глаза и живая мимика Уни */}
				{state === 'petted' || mood === 'happy' ? (
					<>
						<rect x="11" y="16" width="3" height="1" fill="#1E1B4B" />
						<rect x="10" y="17" width="1" height="1" fill="#1E1B4B" />
						<rect x="14" y="17" width="1" height="1" fill="#1E1B4B" />
						<rect x="18" y="16" width="3" height="1" fill="#1E1B4B" />
						<rect x="17" y="17" width="1" height="1" fill="#1E1B4B" />
						<rect x="21" y="17" width="1" height="1" fill="#1E1B4B" />
					</>
				) : mood === 'surprised' ? (
					<>
						<rect x="10" y="15" width="4" height="4" fill="#FFFFFF" />
						<rect x="11" y="16" width="2" height="2" fill="#1E1B4B" />
						<rect x="18" y="15" width="4" height="4" fill="#FFFFFF" />
						<rect x="19" y="16" width="2" height="2" fill="#1E1B4B" />
					</>
				) : mood === 'hype' ? (
					<>
						{/* Сияющие глаза-звёздочки на дропе */}
						<rect x="12" y="15" width="1" height="4" fill={accent} />
						<rect x="11" y="16" width="3" height="2" fill={accent} />
						<rect x="12" y="16" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="15" width="1" height="4" fill="#F472B6" />
						<rect x="18" y="16" width="3" height="2" fill="#F472B6" />
						<rect x="19" y="16" width="1" height="1" fill="#FFFFFF" />
					</>
				) : mood === 'wink' ? (
					<>
						<rect x="11" y="15" width="3" height="4" fill="#1E1B4B" />
						<rect x="11" y="15" width="1" height="2" fill="#FFFFFF" />
						<rect x="18" y="16" width="3" height="1" fill="#1E1B4B" />
						<rect x="20" y="17" width="1" height="1" fill="#1E1B4B" />
					</>
				) : blink ? (
					<>
						<rect x="11" y="17" width="3" height="1" fill="#1E1B4B" />
						<rect x="18" y="17" width="3" height="1" fill="#1E1B4B" />
					</>
				) : (
					<>
						<rect x="11" y="15" width="3" height="4" fill="#1E1B4B" />
						<rect x="18" y="15" width="3" height="4" fill="#1E1B4B" />
						<rect x="11" y="15" width="1" height="2" fill="#FFFFFF" />
						<rect x="18" y="15" width="1" height="2" fill="#FFFFFF" />
						<rect x="13" y="18" width="1" height="1" fill="#A78BFA" />
						<rect x="20" y="18" width="1" height="1" fill="#A78BFA" />
					</>
				)}
				{/* Щёчки и ротик (подпевает / радуется / удивляется) */}
				<rect
					x="9"
					y="19"
					width="2"
					height="1"
					fill={state === 'petted' || mood === 'hype' ? '#EC4899' : '#F9A8D4'}
				/>
				<rect
					x="21"
					y="19"
					width="2"
					height="1"
					fill={state === 'petted' || mood === 'hype' ? '#EC4899' : '#F9A8D4'}
				/>
				{mood === 'hype' ? (
					<>
						<rect x="14" y="19" width="4" height="3" fill="#312E81" />
						<rect x="15" y="20" width="2" height="1" fill="#FB7185" />
					</>
				) : mood === 'sing' || mood === 'surprised' ? (
					<>
						<rect x="15" y="19" width="2" height="2" fill="#312E81" />
						<rect x="15" y="20" width="2" height="1" fill="#F472B6" />
					</>
				) : (
					<>
						<rect x="15" y="19" width="2" height="1" fill={accent} />
						<rect x="14" y="20" width="4" height="1" fill="#312E81" />
					</>
				)}
				{/* Маленький кулон-волна на груди */}
				<rect x="15" y="23" width="2" height="1" fill={accent} />
				{/* Лапки */}
				<rect x="10" y={footL} width="4" height="3" fill="#1E1B4B" />
				<rect x="11" y={footL} width="2" height="2" fill="#C4B5FD" />
				<rect x="18" y={footR} width="4" height="3" fill="#1E1B4B" />
				<rect x="19" y={footR} width="2" height="2" fill="#C4B5FD" />
			</svg>
		);
	}

	// === 2. КОТИК (Детализированный 32x32) ===
	if (species === 'cat') {
		if (state === 'sleep') {
			return (
				<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
					<rect x="5" y="27" width="22" height="2" fill="#000000" opacity="0.25" />
					<rect x="5" y="16" width="20" height="11" fill="#2E1065" />
					<rect x="6" y="17" width="18" height="9" fill="#F5EEFF" />
					<rect x="6" y="23" width="18" height="3" fill="#E9D5FF" />
					{/* Ушки */}
					<rect x="7" y="12" width="4" height="4" fill="#2E1065" />
					<rect x="8" y="13" width="2" height="3" fill="#E9D5FF" />
					<rect x="9" y="14" width="1" height="2" fill="#F472B6" />
					<rect x="15" y="12" width="4" height="4" fill="#2E1065" />
					<rect x="16" y="13" width="2" height="3" fill="#E9D5FF" />
					<rect x="16" y="14" width="1" height="2" fill="#F472B6" />
					{/* Мордочка */}
					<rect x="9" y="20" width="3" height="1" fill="#2E1065" />
					<rect x="15" y="20" width="3" height="1" fill="#2E1065" />
					<rect x="12" y="21" width="3" height="1" fill="#F472B6" />
					{/* Хвост */}
					<rect x="24" y={step === 0 ? 19 : 18} width="4" height="5" fill="#2E1065" />
					<rect x="25" y={step === 0 ? 20 : 19} width="2" height="3" fill="#C084FC" />
				</svg>
			);
		}

		const tailY = state === 'petted' ? 12 : step === 0 ? 15 : 16;
		const pawL = state === 'walk' ? (step === 0 ? 26 : 25) : state === 'drag' ? 27 : 26;
		const pawR = state === 'walk' ? (step === 0 ? 25 : 26) : state === 'drag' ? 26 : 26;

		return (
			<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
				<rect x="7" y="29" width="18" height="2" fill="#000000" opacity="0.25" />
				{/* Хвост */}
				<rect x="3" y={tailY} width="4" height="8" fill="#2E1065" />
				<rect x="4" y={tailY + 1} width="2" height="6" fill="#C084FC" />
				<rect x="4" y={tailY + 2} width="2" height="1" fill="#E9D5FF" />
				<rect x="5" y={tailY + 6} width="4" height="3" fill="#2E1065" />
				<rect x="6" y={tailY + 7} width="3" height="2" fill="#D8B4FE" />
				{/* Ушки */}
				<rect x="8" y="4" width="5" height="5" fill="#2E1065" />
				<rect x="9" y="5" width="3" height="4" fill="#E9D5FF" />
				<rect x="10" y="6" width="2" height="3" fill="#F9A8D4" />
				<rect x="19" y="4" width="5" height="5" fill="#2E1065" />
				<rect x="20" y="5" width="3" height="4" fill="#E9D5FF" />
				<rect x="20" y="6" width="2" height="3" fill="#F9A8D4" />
				{/* Голова */}
				<rect x="7" y="9" width="18" height="11" fill="#2E1065" />
				<rect x="8" y="10" width="16" height="9" fill="#FAF5FF" />
				<rect x="14" y="10" width="4" height="2" fill="#E9D5FF" />
				{/* Усики */}
				<rect x="5" y="15" width="2" height="1" fill="#9333EA" />
				<rect x="5" y="17" width="2" height="1" fill="#9333EA" />
				<rect x="25" y="15" width="2" height="1" fill="#9333EA" />
				<rect x="25" y="17" width="2" height="1" fill="#9333EA" />
				{/* Глазки и мимика Котика */}
				{state === 'petted' || mood === 'happy' || mood === 'hype' ? (
					<>
						<rect x="10" y="13" width="3" height="1" fill="#2E1065" />
						<rect x="9" y="14" width="1" height="1" fill="#2E1065" />
						<rect x="13" y="14" width="1" height="1" fill="#2E1065" />
						<rect x="19" y="13" width="3" height="1" fill="#2E1065" />
						<rect x="18" y="14" width="1" height="1" fill="#2E1065" />
						<rect x="22" y="14" width="1" height="1" fill="#2E1065" />
					</>
				) : mood === 'surprised' ? (
					<>
						<rect x="10" y="12" width="3" height="4" fill="#FFFFFF" />
						<rect x="11" y="13" width="2" height="2" fill="#2E1065" />
						<rect x="19" y="12" width="3" height="4" fill="#FFFFFF" />
						<rect x="19" y="13" width="2" height="2" fill="#2E1065" />
					</>
				) : mood === 'wink' ? (
					<>
						<rect x="10" y="13" width="3" height="3" fill="#2E1065" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="14" width="3" height="1" fill="#2E1065" />
					</>
				) : blink ? (
					<>
						<rect x="10" y="14" width="3" height="1" fill="#2E1065" />
						<rect x="19" y="14" width="3" height="1" fill="#2E1065" />
					</>
				) : (
					<>
						<rect x="10" y="13" width="3" height="3" fill="#2E1065" />
						<rect x="19" y="13" width="3" height="3" fill="#2E1065" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="13" width="1" height="1" fill="#FFFFFF" />
					</>
				)}
				{/* Носик, ротик и щёчки */}
				<rect x="15" y="16" width="2" height="1" fill="#F472B6" />
				{(mood === 'sing' || mood === 'hype' || mood === 'surprised') && (
					<rect x="14" y="17" width="4" height={mood === 'hype' ? 2 : 1} fill="#FB7185" />
				)}
				<rect
					x="8"
					y="16"
					width="2"
					height="1"
					fill={state === 'petted' || mood === 'hype' ? '#F472B6' : '#FBCFE8'}
				/>
				<rect
					x="22"
					y="16"
					width="2"
					height="1"
					fill={state === 'petted' || mood === 'hype' ? '#F472B6' : '#FBCFE8'}
				/>
				{/* Ошейник с бубенчиком */}
				<rect x="9" y="19" width="14" height="2" fill="#EC4899" />
				<rect x="15" y="20" width="2" height="2" fill="#FACC15" />
				{/* Тело и лапки */}
				<rect x="9" y="21" width="14" height="6" fill="#2E1065" />
				<rect x="10" y="21" width="12" height="5" fill="#F3E8FF" />
				<rect x="13" y="22" width="6" height="4" fill="#FFFFFF" />
				<rect x="10" y={pawL} width="4" height="3" fill="#2E1065" />
				<rect x="11" y={pawL} width="2" height="2" fill="#FFFFFF" />
				<rect x="18" y={pawR} width="4" height="3" fill="#2E1065" />
				<rect x="19" y={pawR} width="2" height="2" fill="#FFFFFF" />
			</svg>
		);
	}

	// === 2B. АМУРЧЕК (Пушистый белый кот, 1 глаз голубой, 1 зелёный — 32x32) ===
	if (species === 'amur') {
		if (state === 'sleep') {
			return (
				<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
					<rect x="4" y="27" width="24" height="2" fill="#000000" opacity="0.25" />
					{/* Пушистый белый клубок */}
					<rect x="4" y="15" width="22" height="12" fill="#334155" />
					<rect x="5" y="16" width="20" height="10" fill="#FFFFFF" />
					<rect x="5" y="23" width="20" height="3" fill="#E2E8F0" />
					<rect x="3" y="18" width="2" height="6" fill="#F1F5F9" />
					{/* Ушки */}
					<rect x="6" y="11" width="5" height="4" fill="#334155" />
					<rect x="7" y="12" width="3" height="3" fill="#FFFFFF" />
					<rect x="8" y="13" width="2" height="2" fill="#F9A8D4" />
					<rect x="15" y="11" width="5" height="4" fill="#334155" />
					<rect x="16" y="12" width="3" height="3" fill="#FFFFFF" />
					<rect x="16" y="13" width="2" height="2" fill="#F9A8D4" />
					{/* Спящая мордочка */}
					<rect x="9" y="19" width="3" height="1" fill="#334155" />
					<rect x="15" y="19" width="3" height="1" fill="#334155" />
					<rect x="12" y="20" width="3" height="1" fill="#F9A8D4" />
					{/* Пушистый хвост */}
					<rect x="25" y={step === 0 ? 18 : 17} width="4" height="7" fill="#334155" />
					<rect x="26" y={step === 0 ? 19 : 18} width="2" height="5" fill="#F8FAFC" />
				</svg>
			);
		}

		const tailY = state === 'petted' ? 11 : step === 0 ? 14 : 15;
		const pawL = state === 'walk' ? (step === 0 ? 26 : 25) : state === 'drag' ? 27 : 26;
		const pawR = state === 'walk' ? (step === 0 ? 25 : 26) : state === 'drag' ? 26 : 26;

		return (
			<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
				<rect x="6" y="29" width="20" height="2" fill="#000000" opacity="0.25" />
				{/* Очень пушистый белый хвост */}
				<rect x="2" y={tailY} width="5" height="9" fill="#334155" />
				<rect x="3" y={tailY + 1} width="3" height="7" fill="#FFFFFF" />
				<rect x="3" y={tailY + 5} width="3" height="3" fill="#E2E8F0" />
				<rect x="5" y={tailY + 7} width="4" height="3" fill="#334155" />
				<rect x="6" y={tailY + 8} width="3" height="2" fill="#F8FAFC" />
				{/* Ушки с розовым внутри */}
				<rect x="7" y="4" width="5" height="5" fill="#334155" />
				<rect x="8" y="5" width="3" height="4" fill="#FFFFFF" />
				<rect x="9" y="6" width="2" height="3" fill="#F9A8D4" />
				<rect x="20" y="4" width="5" height="5" fill="#334155" />
				<rect x="21" y="5" width="3" height="4" fill="#FFFFFF" />
				<rect x="21" y="6" width="2" height="3" fill="#F9A8D4" />
				{/* Пушистая голова и щёчки */}
				<rect x="6" y="9" width="20" height="11" fill="#334155" />
				<rect x="7" y="10" width="18" height="9" fill="#FFFFFF" />
				<rect x="5" y="13" width="2" height="5" fill="#334155" />
				<rect x="6" y="14" width="2" height="3" fill="#F8FAFC" />
				<rect x="25" y="13" width="2" height="5" fill="#334155" />
				<rect x="24" y="14" width="2" height="3" fill="#F8FAFC" />
				{/* Лёгкий пушок на макушке */}
				<rect x="14" y="8" width="4" height="2" fill="#FFFFFF" />
				<rect x="13" y="10" width="6" height="1" fill="#F1F5F9" />
				{/* Глаза Амурчека: ЛЕВЫЙ ГОЛУБОЙ, ПРАВЫЙ ЗЕЛЁНЫЙ + живая мимика */}
				{mood === 'happy' ? (
					<>
						<rect x="10" y="13" width="3" height="1" fill="#38BDF8" />
						<rect x="19" y="13" width="3" height="1" fill="#4ADE80" />
					</>
				) : mood === 'wink' ? (
					<>
						<rect x="9" y="13" width="4" height="3" fill="#38BDF8" />
						<rect x="11" y="13" width="2" height="3" fill="#0C4A6E" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="14" width="3" height="1" fill="#334155" />
					</>
				) : mood === 'surprised' ? (
					<>
						<rect x="9" y="12" width="4" height="4" fill="#38BDF8" />
						<rect x="10" y="13" width="2" height="2" fill="#0C4A6E" />
						<rect x="19" y="12" width="4" height="4" fill="#4ADE80" />
						<rect x="20" y="13" width="2" height="2" fill="#14532D" />
					</>
				) : blink ? (
					<>
						<rect x="10" y="14" width="3" height="1" fill="#334155" />
						<rect x="19" y="14" width="3" height="1" fill="#334155" />
					</>
				) : (
					<>
						<rect x="9" y="13" width="4" height="3" fill="#38BDF8" />
						<rect x="11" y="13" width="2" height="3" fill="#0C4A6E" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="13" width="4" height="3" fill="#4ADE80" />
						<rect x="19" y="13" width="2" height="3" fill="#14532D" />
						<rect x="20" y="13" width="1" height="1" fill="#FFFFFF" />
					</>
				)}
				{/* Розовый носик и шкодный «кусь» при поглаживании или мощном дропе */}
				<rect x="15" y="16" width="2" height="1" fill="#F472B6" />
				{state === 'petted' || mood === 'hype' ? (
					<>
						<rect x="13" y="17" width="6" height="2" fill="#FB7185" />
						<rect x="14" y="17" width="1" height="1" fill="#FFFFFF" />
						<rect x="17" y="17" width="1" height="1" fill="#FFFFFF" />
					</>
				) : mood === 'sing' || mood === 'surprised' ? (
					<rect x="15" y="17" width="2" height="2" fill="#FB7185" />
				) : (
					<>
						<rect x="14" y="17" width="1" height="1" fill="#CBD5E1" />
						<rect x="17" y="17" width="1" height="1" fill="#CBD5E1" />
					</>
				)}
				{/* Пушистая грудка и тело */}
				<rect x="8" y="20" width="16" height="7" fill="#334155" />
				<rect x="9" y="20" width="14" height="6" fill="#FFFFFF" />
				<rect x="9" y="24" width="14" height="2" fill="#E2E8F0" />
				<rect x="12" y="20" width="8" height="3" fill="#F8FAFC" />
				{/* Лапки */}
				<rect x="9" y={pawL} width="4" height="3" fill="#334155" />
				<rect x="10" y={pawL} width="2" height="2" fill="#FFFFFF" />
				<rect x="19" y={pawR} width="4" height="3" fill="#334155" />
				<rect x="20" y={pawR} width="2" height="2" fill="#FFFFFF" />
			</svg>
		);
	}

	// === 2C. КНОПКА (Пушистая чёрная кошечка, жёлто-зелёные глазки, растягивается в рулетик — 32x32) ===
	if (species === 'knopa') {
		if (state === 'petted') {
			return (
				<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
					<rect x="1" y="27" width="30" height="2" fill="#000000" opacity="0.28" />
					{/* Сердечко мурчания сверху */}
					<rect x="13" y="8" width="2" height="1" fill="#BEF264" />
					<rect x="17" y="8" width="2" height="1" fill="#BEF264" />
					<rect x="12" y="9" width="8" height="2" fill="#A3E635" />
					<rect x="14" y="11" width="4" height="1" fill="#84CC16" />
					<rect x="15" y="12" width="2" height="1" fill="#84CC16" />
					{/* Вытянутые передние лапки */}
					<rect x="1" y="22" width="5" height="4" fill="#09090B" />
					<rect x="2" y="23" width="4" height="2" fill="#27272A" />
					{/* Длинное пушистое тело-рулетик */}
					<rect x="5" y="17" width="22" height="10" fill="#09090B" />
					<rect x="6" y="18" width="20" height="8" fill="#18181B" />
					<rect x="7" y="19" width="18" height="2" fill="#27272A" />
					{/* Ушки */}
					<rect x="6" y="13" width="4" height="4" fill="#09090B" />
					<rect x="7" y="14" width="2" height="3" fill="#27272A" />
					<rect x="12" y="13" width="4" height="4" fill="#09090B" />
					<rect x="13" y="14" width="2" height="3" fill="#27272A" />
					{/* Счастливые прищуренные глазки ^_^ */}
					<rect x="7" y="20" width="3" height="1" fill="#D9F99D" />
					<rect x="12" y="20" width="3" height="1" fill="#D9F99D" />
					<rect x="10" y="22" width="2" height="1" fill="#F472B6" />
					{/* Вытянутые задние лапки и хвост */}
					<rect x="26" y="22" width="5" height="4" fill="#09090B" />
					<rect x="26" y="23" width="4" height="2" fill="#27272A" />
					<rect x="27" y={step === 0 ? 16 : 17} width="3" height="6" fill="#18181B" />
				</svg>
			);
		}

		if (state === 'sleep') {
			return (
				<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
					<rect x="5" y="27" width="22" height="2" fill="#000000" opacity="0.28" />
					<rect x="5" y="16" width="20" height="11" fill="#09090B" />
					<rect x="6" y="17" width="18" height="9" fill="#18181B" />
					<rect x="7" y="18" width="15" height="2" fill="#27272A" />
					<rect x="7" y="12" width="4" height="4" fill="#09090B" />
					<rect x="8" y="13" width="2" height="3" fill="#27272A" />
					<rect x="15" y="12" width="4" height="4" fill="#09090B" />
					<rect x="16" y="13" width="2" height="3" fill="#27272A" />
					<rect x="9" y="20" width="3" height="1" fill="#A3E635" opacity="0.7" />
					<rect x="15" y="20" width="3" height="1" fill="#A3E635" opacity="0.7" />
					<rect x="12" y="21" width="3" height="1" fill="#52525B" />
					<rect x="24" y={step === 0 ? 19 : 18} width="4" height="6" fill="#09090B" />
					<rect x="25" y={step === 0 ? 20 : 19} width="2" height="4" fill="#27272A" />
				</svg>
			);
		}

		const tailY = step === 0 ? 14 : 15;
		const pawL = state === 'walk' ? (step === 0 ? 26 : 25) : state === 'drag' ? 27 : 26;
		const pawR = state === 'walk' ? (step === 0 ? 25 : 26) : state === 'drag' ? 26 : 26;

		return (
			<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
				<rect x="6" y="29" width="20" height="2" fill="#000000" opacity="0.28" />
				<rect x="2" y={tailY} width="5" height="9" fill="#09090B" />
				<rect x="3" y={tailY + 1} width="3" height="7" fill="#18181B" />
				<rect x="4" y={tailY + 2} width="1" height="4" fill="#3F3F46" />
				<rect x="5" y={tailY + 7} width="4" height="3" fill="#09090B" />
				<rect x="7" y="4" width="5" height="5" fill="#09090B" />
				<rect x="8" y="5" width="3" height="4" fill="#18181B" />
				<rect x="9" y="6" width="2" height="3" fill="#3F3F46" />
				<rect x="20" y="4" width="5" height="5" fill="#09090B" />
				<rect x="21" y="5" width="3" height="4" fill="#18181B" />
				<rect x="21" y="6" width="2" height="3" fill="#3F3F46" />
				<rect x="6" y="9" width="20" height="11" fill="#09090B" />
				<rect x="7" y="10" width="18" height="9" fill="#18181B" />
				<rect x="8" y="10" width="16" height="2" fill="#27272A" />
				<rect x="5" y="13" width="2" height="5" fill="#09090B" />
				<rect x="25" y="13" width="2" height="5" fill="#09090B" />
				{mood === 'happy' || mood === 'hype' ? (
					<>
						<rect x="10" y="13" width="3" height="1" fill="#BEF264" />
						<rect x="9" y="14" width="1" height="1" fill="#BEF264" />
						<rect x="13" y="14" width="1" height="1" fill="#BEF264" />
						<rect x="19" y="13" width="3" height="1" fill="#BEF264" />
						<rect x="18" y="14" width="1" height="1" fill="#BEF264" />
						<rect x="22" y="14" width="1" height="1" fill="#BEF264" />
					</>
				) : mood === 'wink' ? (
					<>
						<rect x="9" y="13" width="4" height="3" fill="#BEF264" />
						<rect x="11" y="13" width="1" height="3" fill="#18181B" />
						<rect x="19" y="14" width="3" height="1" fill="#BEF264" />
					</>
				) : mood === 'surprised' ? (
					<>
						<rect x="9" y="12" width="4" height="4" fill="#D9F99D" />
						<rect x="10" y="13" width="2" height="2" fill="#18181B" />
						<rect x="19" y="12" width="4" height="4" fill="#D9F99D" />
						<rect x="20" y="13" width="2" height="2" fill="#18181B" />
					</>
				) : blink ? (
					<>
						<rect x="10" y="14" width="3" height="1" fill="#BEF264" />
						<rect x="19" y="14" width="3" height="1" fill="#BEF264" />
					</>
				) : (
					<>
						<rect x="9" y="13" width="4" height="3" fill="#BEF264" />
						<rect x="11" y="13" width="1" height="3" fill="#18181B" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="13" width="4" height="3" fill="#BEF264" />
						<rect x="20" y="13" width="1" height="3" fill="#18181B" />
						<rect x="21" y="13" width="1" height="1" fill="#FFFFFF" />
					</>
				)}
				<rect x="15" y="16" width="2" height="1" fill="#71717A" />
				{(mood === 'sing' || mood === 'hype' || mood === 'surprised') && (
					<rect x="14" y="17" width="4" height="1" fill="#F472B6" />
				)}
				<rect x="9" y="19" width="14" height="2" fill="#EC4899" />
				<rect x="15" y="20" width="2" height="1" fill="#BEF264" />
				<rect x="8" y="21" width="16" height="6" fill="#09090B" />
				<rect x="9" y="21" width="14" height="5" fill="#18181B" />
				<rect x="12" y="22" width="8" height="3" fill="#27272A" />
				<rect x="9" y={pawL} width="4" height="3" fill="#09090B" />
				<rect x="10" y={pawL} width="2" height="2" fill="#27272A" />
				<rect x="19" y={pawR} width="4" height="3" fill="#09090B" />
				<rect x="20" y={pawR} width="2" height="2" fill="#27272A" />
			</svg>
		);
	}

	// === 3. ЗАЙЧИК (Детализированный 32x32) ===
	if (species === 'bunny') {
		const earShift = step === 0 ? 0 : 1;
		const pawL = state === 'walk' ? (step === 0 ? 26 : 25) : 26;
		const pawR = state === 'walk' ? (step === 0 ? 25 : 26) : 26;

		return (
			<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
				<rect x="7" y="29" width="18" height="2" fill="#000000" opacity="0.25" />
				{/* Длинные ушки */}
				<rect x="10" y={2 + earShift} width="4" height="9" fill="#4A1D3D" />
				<rect x="11" y={3 + earShift} width="2" height="8" fill="#FFFFFF" />
				<rect x="11" y={4 + earShift} width="1" height="6" fill="#F9A8D4" />
				<rect x="18" y={2 + (1 - earShift)} width="4" height="9" fill="#4A1D3D" />
				<rect x="19" y={3 + (1 - earShift)} width="2" height="8" fill="#FFFFFF" />
				<rect x="20" y={4 + (1 - earShift)} width="1" height="6" fill="#F9A8D4" />
				{/* Пушистый хвостик */}
				<rect x="23" y="21" width="4" height="4" fill="#4A1D3D" />
				<rect x="24" y="22" width="2" height="2" fill="#FFFFFF" />
				{/* Голова */}
				<rect x="8" y="10" width="16" height="10" fill="#4A1D3D" />
				<rect x="9" y="11" width="14" height="8" fill="#FFFFFF" />
				<rect x="9" y="17" width="14" height="2" fill="#FCE7F3" />
				{/* Глаза и мимика Зайчика */}
				{state === 'sleep' || blink ? (
					<>
						<rect x="11" y="15" width="3" height="1" fill="#4A1D3D" />
						<rect x="18" y="15" width="3" height="1" fill="#4A1D3D" />
					</>
				) : state === 'petted' || mood === 'happy' || mood === 'hype' ? (
					<>
						<rect x="11" y="14" width="3" height="1" fill="#4A1D3D" />
						<rect x="18" y="14" width="3" height="1" fill="#4A1D3D" />
						<rect x="10" y="15" width="1" height="1" fill="#4A1D3D" />
						<rect x="21" y="15" width="1" height="1" fill="#4A1D3D" />
					</>
				) : mood === 'surprised' ? (
					<>
						<rect x="11" y="13" width="3" height="4" fill="#FDE68A" />
						<rect x="12" y="14" width="2" height="2" fill="#4A1D3D" />
						<rect x="18" y="13" width="3" height="4" fill="#FDE68A" />
						<rect x="18" y="14" width="2" height="2" fill="#4A1D3D" />
					</>
				) : mood === 'wink' ? (
					<>
						<rect x="11" y="14" width="3" height="3" fill="#4A1D3D" />
						<rect x="11" y="14" width="1" height="1" fill="#FFFFFF" />
						<rect x="18" y="15" width="3" height="1" fill="#4A1D3D" />
					</>
				) : (
					<>
						<rect x="11" y="14" width="3" height="3" fill="#4A1D3D" />
						<rect x="18" y="14" width="3" height="3" fill="#4A1D3D" />
						<rect x="11" y="14" width="1" height="1" fill="#FFFFFF" />
						<rect x="18" y="14" width="1" height="1" fill="#FFFFFF" />
					</>
				)}
				{/* Носик, ротик и щёчки */}
				<rect x="15" y="16" width="2" height="1" fill="#EC4899" />
				{(mood === 'sing' || mood === 'hype' || mood === 'surprised') && (
					<rect x="15" y="17" width="2" height="2" fill="#FB7185" />
				)}
				<rect x="9" y="16" width="2" height="1" fill="#F9A8D4" />
				<rect x="21" y="16" width="2" height="1" fill="#F9A8D4" />
				{/* Шарфик */}
				<rect x="10" y="19" width="12" height="2" fill="#F472B6" />
				<rect x="18" y="21" width="2" height="3" fill="#EC4899" />
				{/* Тело и лапки */}
				<rect x="9" y="21" width="14" height="6" fill="#4A1D3D" />
				<rect x="10" y="21" width="12" height="5" fill="#FFFFFF" />
				<rect x="10" y={pawL} width="4" height="3" fill="#4A1D3D" />
				<rect x="11" y={pawL} width="2" height="2" fill="#FCE7F3" />
				<rect x="18" y={pawR} width="4" height="3" fill="#4A1D3D" />
				<rect x="19" y={pawR} width="2" height="2" fill="#FCE7F3" />
			</svg>
		);
	}

	// === 4. СОБАЧКА (Детализированная Сиба/Корги 32x32) ===
	if (species === 'dog') {
		const tailWag = step === 0 ? 17 : 15;
		const pawL = state === 'walk' ? (step === 0 ? 26 : 25) : 26;
		const pawR = state === 'walk' ? (step === 0 ? 25 : 26) : 26;

		return (
			<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
				<rect x="7" y="29" width="18" height="2" fill="#000000" opacity="0.25" />
				{/* Виляющий хвостик */}
				<rect x="4" y={tailWag} width="4" height="5" fill="#451A03" />
				<rect x="5" y={tailWag + 1} width="2" height="3" fill="#F59E0B" />
				{/* Ушки */}
				<rect x="7" y="6" width="5" height="5" fill="#451A03" />
				<rect x="8" y="7" width="3" height="4" fill="#D97706" />
				<rect x="9" y="8" width="2" height="2" fill="#FEF3C7" />
				<rect x="20" y="6" width="5" height="5" fill="#451A03" />
				<rect x="21" y="7" width="3" height="4" fill="#D97706" />
				<rect x="21" y="8" width="2" height="2" fill="#FEF3C7" />
				{/* Голова */}
				<rect x="7" y="10" width="18" height="10" fill="#451A03" />
				<rect x="8" y="11" width="16" height="8" fill="#F59E0B" />
				<rect x="10" y="15" width="12" height="4" fill="#FEF3C7" />
				{/* Бровки */}
				<rect x="11" y="12" width="2" height="1" fill="#FEF3C7" />
				<rect x="19" y="12" width="2" height="1" fill="#FEF3C7" />
				{/* Глаза и мимика Собачки */}
				{state === 'sleep' || blink ? (
					<>
						<rect x="10" y="14" width="3" height="1" fill="#451A03" />
						<rect x="19" y="14" width="3" height="1" fill="#451A03" />
					</>
				) : mood === 'happy' || mood === 'hype' ? (
					<>
						<rect x="10" y="13" width="3" height="1" fill="#451A03" />
						<rect x="9" y="14" width="1" height="1" fill="#451A03" />
						<rect x="13" y="14" width="1" height="1" fill="#451A03" />
						<rect x="19" y="13" width="3" height="1" fill="#451A03" />
						<rect x="18" y="14" width="1" height="1" fill="#451A03" />
						<rect x="22" y="14" width="1" height="1" fill="#451A03" />
					</>
				) : mood === 'surprised' ? (
					<>
						<rect x="10" y="12" width="3" height="4" fill="#FFFFFF" />
						<rect x="11" y="13" width="2" height="2" fill="#451A03" />
						<rect x="19" y="12" width="3" height="4" fill="#FFFFFF" />
						<rect x="19" y="13" width="2" height="2" fill="#451A03" />
					</>
				) : mood === 'wink' ? (
					<>
						<rect x="10" y="13" width="3" height="3" fill="#451A03" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="14" width="3" height="1" fill="#451A03" />
					</>
				) : (
					<>
						<rect x="10" y="13" width="3" height="3" fill="#451A03" />
						<rect x="19" y="13" width="3" height="3" fill="#451A03" />
						<rect x="10" y="13" width="1" height="1" fill="#FFFFFF" />
						<rect x="19" y="13" width="1" height="1" fill="#FFFFFF" />
					</>
				)}
				{/* Нос и весёлый язычок на дропе / вокале / поглаживании */}
				<rect x="15" y="16" width="2" height="2" fill="#451A03" />
				{(state === 'petted' || mood === 'hype' || mood === 'sing') && (
					<rect x="15" y="18" width="2" height={mood === 'hype' ? 2 : 1} fill="#FB7185" />
				)}
				{/* Красная бандана */}
				<rect x="9" y="19" width="14" height="2" fill="#EF4444" />
				<rect x="14" y="21" width="4" height="2" fill="#DC2626" />
				{/* Тело и лапки */}
				<rect x="8" y="21" width="16" height="6" fill="#451A03" />
				<rect x="9" y="21" width="14" height="5" fill="#F59E0B" />
				<rect x="12" y="22" width="8" height="4" fill="#FEF3C7" />
				<rect x="9" y={pawL} width="4" height="3" fill="#451A03" />
				<rect x="10" y={pawL} width="2" height="2" fill="#FEF3C7" />
				<rect x="19" y={pawR} width="4" height="3" fill="#451A03" />
				<rect x="20" y={pawR} width="2" height="2" fill="#FEF3C7" />
			</svg>
		);
	}

	// === 5. ПАУЧОК (Детализированный готический паучок 32x32) ===
	const legA = step === 0 ? 0 : 1;
	const legB = step === 0 ? 1 : 0;

	return (
		<svg width={SIZE} height={SIZE} viewBox="0 0 32 32" shapeRendering="crispEdges">
			{showSilk && <rect x="15" y="0" width="2" height="11" fill="#E9D5FF" opacity="0.65" />}
			<rect x="8" y="28" width="16" height="2" fill="#000000" opacity="0.28" />
			{/* 8 лапок с анимацией шага */}
			<rect x="3" y={13 + legA} width="6" height="2" fill="#1E1B4B" />
			<rect x="2" y={15 + legA} width="2" height="4" fill="#7E22CE" />
			<rect x="4" y={18 + legB} width="5" height="2" fill="#1E1B4B" />
			<rect x="3" y={20 + legB} width="2" height="4" fill="#9333EA" />
			<rect x="6" y={22 + legA} width="4" height="2" fill="#1E1B4B" />
			<rect x="5" y={24 + legA} width="2" height="3" fill="#A855F7" />

			<rect x="23" y={13 + legB} width="6" height="2" fill="#1E1B4B" />
			<rect x="28" y={15 + legB} width="2" height="4" fill="#7E22CE" />
			<rect x="23" y={18 + legA} width="5" height="2" fill="#1E1B4B" />
			<rect x="27" y={20 + legA} width="2" height="4" fill="#9333EA" />
			<rect x="22" y={22 + legB} width="4" height="2" fill="#1E1B4B" />
			<rect x="25" y={24 + legB} width="2" height="3" fill="#A855F7" />

			{/* Брюшко и голова */}
			<rect x="9" y="10" width="14" height="14" fill="#0F0A1E" />
			<rect x="10" y="11" width="12" height="12" fill="#2E1065" />
			<rect x="11" y="11" width="10" height="3" fill="#4C1D95" />
			{/* Фиолетовая руна на лбу */}
			<rect x="15" y="12" width="2" height="2" fill="#C084FC" />
			{/* 4 рубиновых глазка и мимика Паучка */}
			{state === 'sleep' || blink ? (
				<>
					<rect x="11" y="17" width="3" height="1" fill="#F43F5E" />
					<rect x="18" y="17" width="3" height="1" fill="#F43F5E" />
				</>
			) : mood === 'happy' ? (
				<>
					<rect x="11" y="16" width="3" height="1" fill="#FB7185" />
					<rect x="10" y="17" width="1" height="1" fill="#FB7185" />
					<rect x="18" y="16" width="3" height="1" fill="#FB7185" />
					<rect x="21" y="17" width="1" height="1" fill="#FB7185" />
				</>
			) : mood === 'hype' ? (
				<>
					<rect x="11" y="16" width="3" height="3" fill="#FF2E63" />
					<rect x="18" y="16" width="3" height="3" fill="#FF2E63" />
					<rect x="12" y="17" width="1" height="1" fill="#FEF08A" />
					<rect x="19" y="17" width="1" height="1" fill="#FEF08A" />
					<rect x="14" y="15" width="1" height="1" fill="#FDE047" />
					<rect x="17" y="15" width="1" height="1" fill="#FDE047" />
				</>
			) : mood === 'surprised' ? (
				<>
					<rect x="10" y="15" width="4" height="4" fill="#FFFFFF" />
					<rect x="11" y="16" width="2" height="2" fill="#F43F5E" />
					<rect x="18" y="15" width="4" height="4" fill="#FFFFFF" />
					<rect x="19" y="16" width="2" height="2" fill="#F43F5E" />
				</>
			) : mood === 'wink' ? (
				<>
					<rect x="11" y="16" width="3" height="3" fill="#F43F5E" />
					<rect x="11" y="16" width="1" height="1" fill="#FFFFFF" />
					<rect x="18" y="17" width="3" height="1" fill="#F43F5E" />
				</>
			) : (
				<>
					<rect x="11" y="16" width="3" height="3" fill="#F43F5E" />
					<rect x="18" y="16" width="3" height="3" fill="#F43F5E" />
					<rect x="11" y="16" width="1" height="1" fill="#FFFFFF" />
					<rect x="18" y="16" width="1" height="1" fill="#FFFFFF" />
					<rect x="14" y="15" width="1" height="1" fill="#FB7185" />
					<rect x="17" y="15" width="1" height="1" fill="#FB7185" />
				</>
			)}
			{/* Крошечные клычки + подпевающий ротик */}
			<rect x="14" y="21" width="1" height="2" fill="#F3E8FF" />
			<rect x="17" y="21" width="1" height="2" fill="#F3E8FF" />
			{(mood === 'sing' || mood === 'hype') && (
				<rect x="15" y="21" width="2" height="1" fill="#FB7185" />
			)}
		</svg>
	);
}

function SmokePuff({ burstKey }: { burstKey: number }) {
	const [visible, setVisible] = useState(false);

	useEffect(() => {
		if (burstKey === 0) return;
		setVisible(true);
		const timer = setTimeout(() => setVisible(false), 650);
		return () => clearTimeout(timer);
	}, [burstKey]);

	if (!visible) return null;

	return (
		<div
			key={burstKey}
			className="pet-smoke-burst pointer-events-none absolute -top-2 -left-2 w-20 h-20 flex items-center justify-center z-30"
			aria-hidden="true"
		>
			<span className="w-3 h-3 rounded-sm bg-foreground/60 animate-ping" />
			<span className="w-2 h-2 rounded-sm bg-accent/80 -ml-2 mt-2 animate-bounce" />
			<span className="w-2.5 h-2.5 rounded-sm bg-muted-foreground/70 ml-1 -mt-2 animate-pulse" />
		</div>
	);
}

export function CompanionPet() {
	const {
		enabled,
		resolvedSpecies,
		customPngUrl,
		hideAndSeekEnabled,
		autoHideOnIdle,
		isHiding,
		hideSpot,
		lastReply,
		syncWithMusic,
		hydrateCustomPng,
		triggerHideAndSeek,
		revealFromHiding,
		setReply,
	} = usePetStore();

	const currentTrack = usePlayerStore(s => s.currentTrack);
	const isPlaying = usePlayerStore(s => s.isPlaying);
	const nextTrack = usePlayerStore(s => s.nextTrack);
	const isSputnikClown = isSputnikTrack(currentTrack);
	const prevSputnikRef = useRef(false);
	const [frameTick, setFrameTick] = useState(0);
	const [bounceActive, setBounceActive] = useState(false);
	const [hovered, setHovered] = useState(false);
	const [likedNow, setLikedNow] = useState(false);
	const lastClickRef = useRef<number>(0);

	useEffect(() => {
		if (isSputnikClown && !prevSputnikRef.current && enabled && !isHiding) {
			const lines = [
				'Хонк-хонк 🤡 Врубил sputn1k — надеваю грим шута!',
				'Режим шута активирован 🤡 Качаем под sputn1k!',
				'They are laughing at me... но грим сидит идеально 🤡',
			];
			setReply(lines[Math.floor(Math.random() * lines.length)]);
		}
		prevSputnikRef.current = isSputnikClown;
	}, [isSputnikClown, enabled, isHiding, setReply]);

	useEffect(() => {
		if (!localStorage.getItem('__unisono_pet_pos_v2')) {
			localStorage.setItem('__unisono_pet_pos_v2', '1');
			usePetStore.getState().revealFromHiding();
		}
		void hydrateCustomPng();
	}, [hydrateCustomPng]);

	useEffect(() => {
		syncWithMusic({
			title: currentTrack?.title,
			artist: currentTrack?.artist,
			album: currentTrack?.album,
			isPlaying,
		});
	}, [
		currentTrack?.id,
		currentTrack?.title,
		currentTrack?.artist,
		currentTrack?.album,
		isPlaying,
		syncWithMusic,
	]);

	useEffect(() => {
		if (!enabled) return;
		const interval = setInterval(
			() => {
				if (document.hidden) return;
				setFrameTick(t => (t + 1) % 100000);
			},
			isPlaying ? 380 : 850
		);
		return () => clearInterval(interval);
	}, [enabled, isPlaying]);

	// Auto "Hide & Seek" after long active window session
	useEffect(() => {
		if (!enabled || !hideAndSeekEnabled || !autoHideOnIdle || isHiding) return;
		const timer = setTimeout(() => {
			triggerHideAndSeek();
		}, IDLE_HIDE_AFTER_MS);
		return () => clearTimeout(timer);
	}, [enabled, hideAndSeekEnabled, autoHideOnIdle, isHiding, triggerHideAndSeek]);

	useEffect(() => {
		if (!lastReply) return;
		const t = setTimeout(() => setReply(null), 3800);
		return () => clearTimeout(t);
	}, [lastReply, setReply]);

	const handleLikeTrack = useCallback(async () => {
		if (!currentTrack) return;
		try {
			const unified: UnifiedTrack = {
				id: currentTrack.id,
				providerId: toProviderId(currentTrack.sources?.[0]?.providerId),
				title: currentTrack.title,
				artists: [currentTrack.artist],
				album: currentTrack.album,
				duration: currentTrack.duration,
				cover: currentTrack.artwork,
				sources: currentTrack.sources || [],
			};
			const added = await unisono.favorites.toggle(currentTrack.id, unified);
			setLikedNow(added);
			setReply(added ? `Лайк на «${currentTrack.title}»!` : 'Убрал из избранного');
		} catch {
			// Ignore error
		}
	}, [currentTrack, setReply]);

	useEffect(() => {
		if (!currentTrack) {
			setLikedNow(false);
			return;
		}
		let mounted = true;
		const syncFav = () => {
			unisono.favorites
				.isFavorite(currentTrack.id)
				.then(res => {
					if (mounted) setLikedNow(res);
				})
				.catch(() => {
					if (mounted) setLikedNow(false);
				});
		};
		syncFav();

		let cheerTimer: number | null = null;
		const onFavChanged = (e: Event) => {
			const detail = (e as CustomEvent<{ trackId?: string; isFavorite?: boolean }>).detail;
			if (detail?.trackId === currentTrack.id && typeof detail.isFavorite === 'boolean') {
				setLikedNow(detail.isFavorite);
				if (detail.isFavorite) {
					setLikeCheer(true);
					if (cheerTimer) window.clearTimeout(cheerTimer);
					cheerTimer = window.setTimeout(() => setLikeCheer(false), 1800);
				}
			}
		};
		window.addEventListener('unisono:favorites:changed', onFavChanged);
		window.addEventListener('unisono:library:synced', syncFav);
		return () => {
			mounted = false;
			if (cheerTimer) window.clearTimeout(cheerTimer);
			window.removeEventListener('unisono:favorites:changed', onFavChanged);
			window.removeEventListener('unisono:library:synced', syncFav);
		};
	}, [currentTrack]);

	const handleOpenLyrics = useCallback(() => {
		window.dispatchEvent(new CustomEvent('unisono:openLyrics'));
		setReply('Открываю текст трека~');
	}, [setReply]);

	const handlePetClick = useCallback(() => {
		const now = Date.now();
		const isDouble = now - lastClickRef.current < 320;
		lastClickRef.current = now;

		if (isHiding) {
			revealFromHiding('Поймал! Я прямо здесь~');
			setBounceActive(true);
			setTimeout(() => setBounceActive(false), 450);
			return;
		}

		if (isDouble) {
			void handleLikeTrack();
			setBounceActive(true);
			setTimeout(() => setBounceActive(false), 450);
			return;
		}

		setBounceActive(true);
		setTimeout(() => setBounceActive(false), 450);
		if (isSputnikClown) {
			const clownLines = [
				`Хонк-хонк 🤡 Под «${currentTrack?.title ?? 'sputn1k'}» все мы немного шуты!`,
				'Бубенчики звенят в такт басу sputn1k 🤡',
				'Не смейся над моим носом — я в образе!',
				'Цирк уехал, а лучший питомец в гриме остался 🤡',
			];
			setReply(clownLines[Math.floor(Math.random() * clownLines.length)]);
			return;
		}
		const lines = isPlaying
			? [
					`Вайб от «${currentTrack?.title ?? 'трека'}» — топ!`,
					'2 клика по мне — быстрый лайк треку!',
					'Хочешь сыграть в прятки? Жми иконку геймпада!',
				]
			: [
					'Zzz... на паузе я дремлю, включи музыку~',
					'Жми на геймпад — спрячусь и проверю внимательность!',
				];
		if (resolvedSpecies === 'amur') {
			const amurLines = isPlaying
				? [
						`Тык? Получай кусь под «${currentTrack?.title || 'этот трек'}»!`,
						'Охочусь на твой курсор, берегись!',
						'Хе-хе, подурачимся под бит? Кусь~',
						'Глаза разные, а вайб один — мощный!',
					]
				: [
						'Скучно... включай трек, а то укушу за кнопку Play!',
						'Мяу-кусь! Давай подурачимся под музыку~',
						'Сижу в засаде, жду басы!',
					];
			setReply(amurLines[Math.floor(Math.random() * amurLines.length)]);
			return;
		}
		if (resolvedSpecies === 'knopa') {
			const knopaLines = isPlaying
				? [
						`Мррр~ свернулась клубочком под «${currentTrack?.title || 'этот трек'}» ♪`,
						'Муркочу в такт музыке... погладишь — стану рулетиком~',
						'Мягкий чёрный вайб и тёплое мур-мур ♪',
						'*прищурила жёлто-зелёные глазки и кайфует*',
					]
				: [
						'Мрр~ включи что-нибудь уютное, я пока полежу клубочком...',
						'Тихо-тихо, муркочу в ожидании трека ♪',
						'Погладь меня — я растянусь в рулетик~',
					];
			setReply(knopaLines[Math.floor(Math.random() * knopaLines.length)]);
			return;
		}
		if (resolvedSpecies === 'uni') {
			const uniLines = isPlaying
				? [
						`Качаю под «${currentTrack?.title || 'этот трек'}» ♪`,
						'Эквалайзер на максимуме, отличный выбор!',
						'Тсс, ловлю басы в стерео~',
						'На одной волне с тобой ♪',
					]
				: [
						'Включай музыку, наушники стынут ♪',
						'Жду сигнал на входе... бип-буп~',
						'Нажми Play — раскачаем этот экран!',
					];
			setReply(uniLines[Math.floor(Math.random() * uniLines.length)]);
			return;
		}
		setReply(lines[Math.floor(Math.random() * lines.length)]);
	}, [
		isHiding,
		revealFromHiding,
		handleLikeTrack,
		isSputnikClown,
		isPlaying,
		currentTrack?.title,
		resolvedSpecies,
		setReply,
	]);

	// __UNISONO_WANDER_DRAG_START__
	const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
		x: typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 110) : 900,
		y: typeof window !== 'undefined' ? Math.max(80, window.innerHeight - 155) : 520,
	}));
	const [facing, setFacing] = useState<'left' | 'right'>('left');
	const [isWalking, setIsWalking] = useState(false);
	const [isDragging, setIsDragging] = useState(false);
	const [justDropped, setJustDropped] = useState(false);
	const petMusicPlaying = usePlayerStore(state => state.isPlaying);
	const petVolume = usePlayerStore(state => state.volume);
	const petMuted = usePlayerStore(state => state.isMuted);
	const petAccessory = usePetStore(state => state.accessory);
	const [bassLevel, setBassLevel] = useState(0);
	const [midLevel, setMidLevel] = useState(0);
	const [groovePhase, setGroovePhase] = useState(0);
	const [likeCheer, setLikeCheer] = useState(false);
	const [isScratching, setIsScratching] = useState(false);
	const scratchTimerRef = useRef<number | null>(null);
	const [isPetted, setIsPetted] = useState(false);
	const [catNapping, setCatNapping] = useState(false);
	const [hopOffset, setHopOffset] = useState(0);
	const [animStep, setAnimStep] = useState(0);
	const [petHearts, setPetHearts] = useState<Array<{ id: number; dx: number }>>([]);

	const posRef = useRef(pos);
	posRef.current = pos;
	const cursorRef = useRef<{ x: number; y: number; active: boolean }>({
		x: 0,
		y: 0,
		active: false,
	});
	const dragRef = useRef({
		active: false,
		moved: false,
		startX: 0,
		startY: 0,
		origX: 0,
		origY: 0,
	});
	const suppressClickRef = useRef(false);
	const strokeRef = useRef({ lastX: 0, lastY: 0, dist: 0, lastSoundAt: 0 });
	const petTimeoutRef = useRef<number | null>(null);

	// Реакция питомца на перемотку ползунка (DJ-скретч пластинки)
	useEffect(() => {
		if (!enabled) return;
		const onSeek = () => {
			setIsScratching(true);
			if (scratchTimerRef.current) window.clearTimeout(scratchTimerRef.current);
			scratchTimerRef.current = window.setTimeout(() => {
				setIsScratching(false);
			}, 950);
		};
		window.addEventListener('unisono:player:seek', onSeek);
		return () => {
			window.removeEventListener('unisono:player:seek', onSeek);
			if (scratchTimerRef.current) window.clearTimeout(scratchTimerRef.current);
		};
	}, [enabled]);

	// Живая реакция питомца на бас и вокал трека через AnalyserNode (~14 FPS, пауза при скрытом окне)
	useEffect(() => {
		if (!enabled || !petMusicPlaying || isHiding) {
			setBassLevel(0);
			setMidLevel(0);
			return;
		}
		let rafId = 0;
		let lastSample = 0;
		let freqBuf: Uint8Array<ArrayBuffer> | null = null;
		let smoothBass = 0;
		let smoothMid = 0;
		let phase = 0;

		const tick = (now: number) => {
			if (document.hidden) {
				rafId = 0;
				return;
			}
			if (now - lastSample >= 72) {
				lastSample = now;
				const analyser = playerEngine.getAnalyser();
				if (analyser) {
					if (!freqBuf || freqBuf.length !== analyser.frequencyBinCount) {
						freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
					}
					analyser.getByteFrequencyData(freqBuf);
					let bassSum = 0;
					const bassBins = Math.min(10, freqBuf.length);
					for (let i = 1; i < bassBins; i++) bassSum += freqBuf[i];
					const rawBass = bassSum / Math.max(1, bassBins - 1) / 255;

					let midSum = 0;
					const midStart = Math.min(11, freqBuf.length);
					const midEnd = Math.min(34, freqBuf.length);
					for (let i = midStart; i < midEnd; i++) midSum += freqBuf[i];
					const rawMid = midSum / Math.max(1, midEnd - midStart) / 255;

					smoothBass = smoothBass * 0.7 + rawBass * 0.3;
					smoothMid = smoothMid * 0.72 + rawMid * 0.28;
					phase = (phase + 0.36 + smoothBass * 0.32) % (Math.PI * 200);
					setBassLevel(smoothBass);
					setMidLevel(smoothMid);
					setGroovePhase(phase);
				}
			}
			rafId = window.requestAnimationFrame(tick);
		};
		const onVis = () => {
			if (!document.hidden && !rafId) {
				lastSample = 0;
				rafId = window.requestAnimationFrame(tick);
			}
		};
		document.addEventListener('visibilitychange', onVis);
		if (!document.hidden) {
			rafId = window.requestAnimationFrame(tick);
		}
		return () => {
			document.removeEventListener('visibilitychange', onVis);
			if (rafId) window.cancelAnimationFrame(rafId);
		};
	}, [enabled, petMusicPlaying, isHiding]);

	// Шаги для анимации лапок
	useEffect(() => {
		if (!enabled) return;
		const ms = isWalking || isDragging || isPetted ? 190 : 520;
		const id = window.setInterval(() => {
			if (document.hidden) return;
			setAnimStep(s => (s + 1) % 4);
		}, ms);
		return () => window.clearInterval(id);
	}, [enabled, isWalking, isDragging, isPetted]);

	// ??????????? ?????? (????? ??? ????????? ???????)
	useEffect(() => {
		const onGlobalMove = (e: MouseEvent) => {
			cursorRef.current = { x: e.clientX, y: e.clientY, active: true };
		};
		window.addEventListener('mousemove', onGlobalMove, { passive: true });
		return () => window.removeEventListener('mousemove', onGlobalMove);
	}, []);

	// ?????? ?? ???????? ????
	useEffect(() => {
		const onResize = () => {
			setPos(prev => ({
				x: Math.min(Math.max(16, prev.x), Math.max(16, window.innerWidth - 76)),
				y: Math.min(Math.max(52, prev.y), Math.max(52, window.innerHeight - 135)),
			}));
		};
		window.addEventListener('resize', onResize);
		return () => window.removeEventListener('resize', onResize);
	}, []);

	// ?????????????? ??????
	useEffect(() => {
		const onMove = (e: PointerEvent) => {
			if (!dragRef.current.active) return;
			const dx = e.clientX - dragRef.current.startX;
			const dy = e.clientY - dragRef.current.startY;
			if (!dragRef.current.moved && Math.hypot(dx, dy) > 4) {
				dragRef.current.moved = true;
				setIsDragging(true);
				setIsWalking(false);
				setCatNapping(false);
				setHopOffset(0);
			}
			if (dragRef.current.moved) {
				if (Math.abs(dx) > 2) setFacing(dx < 0 ? 'left' : 'right');
				const maxX = Math.max(16, window.innerWidth - 72);
				const maxY = Math.max(52, window.innerHeight - 130);
				setPos({
					x: Math.min(Math.max(16, dragRef.current.origX + dx), maxX),
					y: Math.min(Math.max(52, dragRef.current.origY + dy), maxY),
				});
			}
		};

		const onUp = () => {
			if (!dragRef.current.active) return;
			const wasMoved = dragRef.current.moved;
			dragRef.current.active = false;
			dragRef.current.moved = false;
			setIsDragging(false);
			if (wasMoved) {
				setJustDropped(true);
				window.setTimeout(() => setJustDropped(false), 430);
				suppressClickRef.current = true;
				window.setTimeout(() => {
					suppressClickRef.current = false;
				}, 180);
			}
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp);
		return () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
		};
	}, []);

	// ???????????? (?????? ???????? ?? ???????)
	const handlePetStroke = useCallback(
		(e: React.PointerEvent) => {
			if (isDragging || isHiding) return;
			const st = strokeRef.current;
			if (st.lastX === 0 && st.lastY === 0) {
				st.lastX = e.clientX;
				st.lastY = e.clientY;
				return;
			}
			const d = Math.hypot(e.clientX - st.lastX, e.clientY - st.lastY);
			st.lastX = e.clientX;
			st.lastY = e.clientY;
			if (d > 60) return;
			st.dist += d;

			if (st.dist >= 68) {
				st.dist = 0;
				setCatNapping(false);
				setIsPetted(true);

				const now = Date.now();
				if (now - st.lastSoundAt > 950) {
					st.lastSoundAt = now;
					playPetSound(resolvedSpecies);

					const heartId = now + Math.random();
					const dx = Math.round((Math.random() - 0.5) * 28);
					setPetHearts(prev => [...prev.slice(-4), { id: heartId, dx }]);
					window.setTimeout(() => {
						setPetHearts(prev => prev.filter(h => h.id !== heartId));
					}, 950);

					const linesBySpecies: Record<string, string[]> = {
						amur: [
							'Кусь! Не трогай пушистый бочок!',
							'Ам! Поймал твой курсор зубами~',
							'Хе-хе, подурачимся? Кусь за палец!',
							'Мяу-кусь! Я не подушка, я грозный белый хищник!',
							'Щас укушу... ладно, чуть-чуть можно погладить~',
						],
						knopa: [
							'Мрррр~ *растягивается из клубочка в длинный пушистый рулетик*',
							'Мур-мур-мур... так тепло, гладь ещё ♪',
							'*довольно вытянулась рулетиком и муркотит под басы*',
							'Мррр~ чёрный пушистый рулетик заряжен на 100%!',
							'*муркотит как маленький моторчик и тянет лапки*',
						],
						uni: [
							'Бип-буп~ мурчу на 432 Гц ♪',
							'Чистое стерео, продолжай~',
							'Наушники аж засветились от радости!',
							'Резонирую на одной волне с тобой ♪',
						],
						cat: ['Мрррр~ ♥', 'Мур-мур, ещё за ушком~', 'Так уютно... мрр~'],
						dog: ['Гав! ♥', 'Я хороший пёсик!', 'Виляю хвостиком~ ♥'],
						bunny: ['Прыг-скок! ♥', 'Щекотно за ушками!', 'Пи-пи! ♥'],
						spider: ['Щёлк-щёлк~ ♥', 'Плету биты для тебя~', 'Все 8 лапок довольны!'],
					};
					const pool = linesBySpecies[resolvedSpecies] || linesBySpecies.cat;
					setReply(pool[Math.floor(Math.random() * pool.length)]);
				}

				if (petTimeoutRef.current) window.clearTimeout(petTimeoutRef.current);
				petTimeoutRef.current = window.setTimeout(() => {
					setIsPetted(false);
				}, 1800);
			}
		},
		[isDragging, isHiding, resolvedSpecies, setReply]
	);

	// ?????????? ????????? ?? ????????? ???????
	useEffect(() => {
		if (!enabled || isHiding || isDragging || hovered || isPetted) {
			setIsWalking(false);
			setHopOffset(0);
			return;
		}

		let rafId = 0;
		let pauseTimer = 0;
		let target: { x: number; y: number } | null = null;
		let hopStart: { x: number; y: number } | null = null;
		let hopProgress = 0;
		let lastTime = performance.now();

		const clampPos = (x: number, y: number) => ({
			x: Math.min(Math.max(24, x), Math.max(24, window.innerWidth - 88)),
			y: Math.min(Math.max(58, y), Math.max(58, window.innerHeight - 145)),
		});

		const pickNextAction = () => {
			const cur = posRef.current;

			// ????? ? ???????: ????? ?????? ????????????? ?????????
			if (resolvedSpecies === 'cat' && Math.random() < 0.45) {
				setCatNapping(true);
				setIsWalking(false);
				target = null;
				pauseTimer = window.setTimeout(pickNextAction, 5500 + Math.random() * 4500);
				return;
			}
			setCatNapping(false);

			// ??????? ? ?????????: ???? ?????? ????? (< 340px), ???????? ????????? ? ???????
			if (resolvedSpecies === 'dog' && cursorRef.current.active) {
				const dxC = cursorRef.current.x - cur.x;
				const dyC = cursorRef.current.y - cur.y;
				const distC = Math.hypot(dxC, dyC);
				if (distC > 95 && distC < 340) {
					const angle = Math.atan2(dyC, dxC);
					const next = clampPos(
						cursorRef.current.x - Math.cos(angle) * 72,
						cursorRef.current.y - Math.sin(angle) * 72
					);
					target = next;
					setFacing(next.x < cur.x ? 'left' : 'right');
					setIsWalking(true);
					return;
				}
			}

			// ?????? ? ??????? ????????? ????????? ??????
			if (resolvedSpecies === 'bunny') {
				const dir = Math.random() < 0.5 ? -1 : 1;
				const jumpDist = 55 + Math.random() * 65;
				let tx = cur.x + dir * jumpDist;
				const maxX = Math.max(24, window.innerWidth - 88);
				if (tx < 24 || tx > maxX) tx = cur.x - dir * jumpDist;
				const ty = cur.y + (Math.random() - 0.5) * 40;
				const next = clampPos(tx, ty);
				hopStart = { ...cur };
				hopProgress = 0;
				target = next;
				setFacing(next.x < cur.x ? 'left' : 'right');
				setIsWalking(true);
				return;
			}

			// ?????? ? ??????? ?? ????? ???? (??????? ?????????!)
			if (resolvedSpecies === 'spider') {
				const next = clampPos(
					cur.x + (Math.random() - 0.5) * 320,
					cur.y + (Math.random() - 0.5) * 260
				);
				target = next;
				setFacing(next.x < cur.x ? 'left' : 'right');
				setIsWalking(true);
				return;
			}

			// ??????? ???????? ??? ?????? (?????? ? ?????????) ? ??????? (??????)
			const spanX =
				resolvedSpecies === 'cat' ? 80 + Math.random() * 140 : 140 + Math.random() * 240;
			const dir = Math.random() < 0.5 ? -1 : 1;
			const maxX = Math.max(24, window.innerWidth - 88);
			let tx = cur.x + dir * spanX;
			if (tx < 24 || tx > maxX) tx = cur.x - dir * spanX;
			const ty = Math.random() < 0.3 ? cur.y + (Math.random() - 0.5) * 110 : cur.y;
			const next = clampPos(tx, ty);
			target = next;
			setFacing(next.x < cur.x ? 'left' : 'right');
			setIsWalking(true);
		};

		let lastRenderTime = 0;

		const startWalkLoop = () => {
			if (rafId || document.hidden) return;
			lastTime = performance.now();
			lastRenderTime = 0;
			rafId = window.requestAnimationFrame(step);
		};

		const schedulePause = () => {
			setIsWalking(false);
			setHopOffset(0);
			target = null;
			hopStart = null;
			if (rafId) {
				window.cancelAnimationFrame(rafId);
				rafId = 0;
			}
			const waitMs =
				resolvedSpecies === 'bunny'
					? 900 + Math.random() * 1100
					: resolvedSpecies === 'dog'
						? 1800 + Math.random() * 2200
						: resolvedSpecies === 'spider'
							? 2200 + Math.random() * 2800
							: 4600 + Math.random() * 5200;
			pauseTimer = window.setTimeout(() => {
				if (document.hidden) {
					schedulePause();
					return;
				}
				pickNextAction();
				if (target) startWalkLoop();
			}, waitMs);
		};

		const step = (now: number) => {
			if (!target || document.hidden) {
				rafId = 0;
				return;
			}
			rafId = window.requestAnimationFrame(step);
			if (now - lastRenderTime < 30) return; // ~33 FPS плавное движение без лишнего CPU
			lastRenderTime = now;

			const dt = Math.min(0.06, Math.max(0.008, (now - lastTime) / 1000));
			lastTime = now;

			if (resolvedSpecies === 'bunny' && hopStart) {
				hopProgress += dt / 0.46;
				if (hopProgress >= 1) {
					setPos(target);
					setHopOffset(0);
					schedulePause();
				} else {
					const eased =
						hopProgress < 0.5
							? 2 * hopProgress * hopProgress
							: 1 - Math.pow(-2 * hopProgress + 2, 2) / 2;
					const nx = hopStart.x + (target.x - hopStart.x) * eased;
					const ny = hopStart.y + (target.y - hopStart.y) * eased;
					setPos({ x: nx, y: ny });
					setHopOffset(-Math.sin(hopProgress * Math.PI) * 20);
				}
			} else {
				const cur = posRef.current;
				const dx = target.x - cur.x;
				const dy = target.y - cur.y;
				const dist = Math.hypot(dx, dy);
				const baseSpeed = resolvedSpecies === 'dog' ? 58 : resolvedSpecies === 'spider' ? 46 : 28;
				const speed = isPlaying ? baseSpeed * 1.08 : baseSpeed;

				if (dist < 4) {
					setPos(target);
					schedulePause();
				} else {
					// Плавное замедление при приближении к цели (никаких резких остановок)
					const easeFactor = dist < 36 ? Math.max(0.35, dist / 36) : 1;
					const move = Math.min(dist, speed * easeFactor * dt);
					setPos({
						x: cur.x + (dx / dist) * move,
						y: cur.y + (dy / dist) * move,
					});
				}
			}
		};

		const onVis = () => {
			if (!document.hidden && target && !rafId) {
				startWalkLoop();
			}
		};
		document.addEventListener('visibilitychange', onVis);

		pauseTimer = window.setTimeout(
			() => {
				if (!document.hidden) {
					pickNextAction();
					if (target) startWalkLoop();
				} else {
					schedulePause();
				}
			},
			resolvedSpecies === 'bunny' ? 800 : 1600
		);

		return () => {
			document.removeEventListener('visibilitychange', onVis);
			if (rafId) window.cancelAnimationFrame(rafId);
			window.clearTimeout(pauseTimer);
		};
	}, [enabled, isHiding, isDragging, hovered, isPetted, isPlaying, resolvedSpecies]);

	const handlePointerDown = (e: React.PointerEvent) => {
		if (e.button !== 0 || isHiding) return;
		e.preventDefault();
		dragRef.current = {
			active: true,
			moved: false,
			startX: e.clientX,
			startY: e.clientY,
			origX: posRef.current.x,
			origY: posRef.current.y,
		};
	};

	const petAnimState: PetAnimState = isDragging
		? 'drag'
		: isPetted
			? 'petted'
			: isWalking
				? 'walk'
				: (!isPlaying && !isHiding) || (resolvedSpecies === 'cat' && catNapping)
					? 'sleep'
					: 'idle';

	const showZzz = petAnimState === 'sleep' && !isHiding;
	const isBassBlown =
		petMusicPlaying && !petMuted && petVolume >= 0.9 && !showZzz && !isHiding && !isDragging;
	const showHeadphonesOverlay =
		petMusicPlaying &&
		!showZzz &&
		!isHiding &&
		resolvedSpecies !== 'uni' &&
		resolvedSpecies !== 'custom';
	const isDancing = petMusicPlaying && !showZzz && !isHiding && !isDragging;

	// Уникальная физика подпрыгиваний и танца для каждого вида питомца
	const danceTransform = (() => {
		if (!isDancing) {
			return { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1 };
		}
		const wave = Math.sin(groovePhase);
		const beatSign = frameTick % 2 === 0 ? 1 : -1;

		// Во время ходьбы мягко приглушаем танцевальные прыжки, чтобы движение было плавным
		if (isWalking) {
			return {
				dx: 0,
				dy: -Math.round(bassLevel * 2),
				rot: Math.round(wave * 1.5),
				sx: 1,
				sy: 1,
			};
		}

		switch (resolvedSpecies) {
			case 'uni':
				// Плавная левитация на звуковой волне
				return {
					dx: 0,
					dy: Math.round(wave * 4.5 - bassLevel * 6),
					rot: Math.round(wave * 3.5),
					sx: 1,
					sy: 1,
				};
			case 'cat':
				// Ритмичный head-bob + мягкий squash-and-stretch на басу
				return {
					dx: 0,
					dy: -Math.round(bassLevel * 5.5),
					rot: bassLevel > 0.28 ? beatSign * Math.round(bassLevel * 4.5) : 0,
					sx: Number((1 + bassLevel * 0.08).toFixed(3)),
					sy: Number((1 - bassLevel * 0.07).toFixed(3)),
				};
			case 'amur':
				// Игривые пружинистые перескоки с боку на бок
				return {
					dx: Math.round(wave * (2.5 + bassLevel * 5)),
					dy: -Math.round(Math.abs(wave) * 4 + bassLevel * 7),
					rot: Math.round(wave * (3 + bassLevel * 5)),
					sx: 1,
					sy: 1,
				};
			case 'knopa':
				// Плавный гипнотичный «грув» + резкий подскок на мощном дропе
				return {
					dx: Math.round(wave * 4.5),
					dy: bassLevel > 0.52 ? -Math.round((bassLevel - 0.35) * 15) : -Math.round(bassLevel * 2),
					rot: Math.round(wave * 5.5),
					sx: 1,
					sy: 1,
				};
			case 'bunny':
				// Самые высокие пружинистые прыжки (bunny-hop с вытягиванием)
				return {
					dx: 0,
					dy: -Math.round(Math.abs(wave) * 4 + bassLevel * 12),
					rot: beatSign * Math.round(bassLevel * 4),
					sx: Number((1 - bassLevel * 0.07).toFixed(3)),
					sy: Number((1 + bassLevel * 0.11).toFixed(3)),
				};
			case 'dog':
				// Весёлый перетоп на месте + игривый наклон головы набок
				return {
					dx: Math.round(beatSign * bassLevel * 3),
					dy: -Math.round(bassLevel * 6.5),
					rot: Math.round(beatSign * (3 + bassLevel * 8)),
					sx: 1,
					sy: 1,
				};
			case 'spider':
				// Йо-йо отскок вверх-вниз на паутинке
				return {
					dx: 0,
					dy: Math.round(Math.sin(groovePhase * 1.6) * 6 - bassLevel * 5),
					rot: Math.round(wave * 4),
					sx: 1,
					sy: 1,
				};
			default:
				return {
					dx: 0,
					dy: -Math.round(bassLevel * 7),
					rot: bassLevel > 0.25 ? beatSign * Math.round(bassLevel * 5) : 0,
					sx: 1,
					sy: 1,
				};
		}
	})();

	const petMood: PetMood = isDragging
		? 'surprised'
		: isPetted || likeCheer
			? 'happy'
			: isDancing && bassLevel > 0.5
				? 'hype'
				: isDancing && midLevel > 0.32
					? 'sing'
					: !showZzz && frameTick % 13 === 0
						? 'wink'
						: 'calm';
	// __UNISONO_WANDER_DRAG_END__

	if (!enabled) return null;

	const coordStyle: React.CSSProperties = isHiding
		? hideSpot === 'cover-left'
			? { bottom: 96, right: 340 }
			: hideSpot === 'dock-edge'
				? { bottom: 96, left: 260 }
				: hideSpot === 'focus-peek'
					? { bottom: 112, right: 64 }
					: { bottom: 96, right: 176 }
		: { left: Math.round(pos.x), top: Math.round(pos.y + hopOffset) };

	return (
		<div
			style={{ position: 'fixed', zIndex: 45, ...coordStyle }}
			className={cn(
				'unisono-pet select-none',
				isHiding && 'transition-all duration-300 opacity-95'
			)}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
		>
			<div className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 flex flex-col items-center">
				{/* Speech bubble */}
				{lastReply && (
					<div className="pointer-events-none mb-1.5 w-max max-w-[220px] text-center rounded-2xl bg-card/95 border border-accent/40 px-3 py-1.5 text-xs text-foreground shadow-lg backdrop-blur-md">
						{lastReply}
					</div>
				)}

				{/* Quick action bar on hover */}
				{hovered && !isHiding && !isDragging && (
					<div className="pointer-events-auto pb-2">
						<div className="w-max flex items-center justify-center gap-1 rounded-full bg-card/95 border border-border/60 px-2 py-1 shadow-lg backdrop-blur-md">
							<button
								type="button"
								onClick={() => void handleLikeTrack()}
								className={cn(
									'p-1 rounded-full hover:bg-muted/60 transition-colors',
									likedNow ? 'text-accent' : 'text-muted-foreground hover:text-foreground'
								)}
								title="Лайк треку"
							>
								<Heart size={13} fill={likedNow ? 'currentColor' : 'none'} />
							</button>
							<button
								type="button"
								onClick={() => {
									void nextTrack('manual');
									setReply('Следующий трек~');
								}}
								className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
								title="Следующий трек"
							>
								<SkipForward size={13} />
							</button>
							<button
								type="button"
								onClick={handleOpenLyrics}
								className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
								title="Текст песни"
							>
								<FileText size={13} />
							</button>
							{hideAndSeekEnabled && (
								<button
									type="button"
									onClick={() => triggerHideAndSeek()}
									className="p-1 rounded-full text-accent hover:bg-accent/15 transition-colors"
									title="Режим «Найди меня» (телепорт)"
								>
									<Gamepad2 size={13} />
								</button>
							)}
						</div>
					</div>
				)}
			</div>

			<div className="relative flex items-center justify-center">
				<SmokePuff burstKey={usePetStore.getState().smokeBurstTick} />
				{petHearts.map(h => (
					<span
						key={h.id}
						style={{ transform: `translate(${h.dx}px, -28px)` }}
						className="pointer-events-none absolute -top-2 text-xs text-pink-400 font-bold animate-bounce drop-shadow"
					>
						♥
					</span>
				))}

				<button
					type="button"
					onPointerDown={handlePointerDown}
					onPointerMove={handlePetStroke}
					onPointerLeave={() => {
						strokeRef.current.lastX = 0;
						strokeRef.current.lastY = 0;
					}}
					onClick={() => {
						if (suppressClickRef.current) {
							suppressClickRef.current = false;
							return;
						}
						handlePetClick();
					}}
					className={cn(
						'relative flex items-center justify-center bg-transparent border-0 p-0 transition-transform drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]',
						!isHiding && (isDragging ? 'cursor-grabbing scale-110 rotate-6' : 'cursor-grab'),
						isHiding && 'cursor-pointer scale-95 hover:scale-105',
						bounceActive && '-translate-y-2 scale-110',
						(isWalking || (isPlaying && !isHiding && !isDragging)) &&
							(frameTick % 2 === 0 ? '-translate-y-1' : 'translate-y-0')
					)}
					title={
						isHiding
							? 'Нашёл! Кликни, чтобы вытащить питомца'
							: 'Клик — реплика, 2 клика — лайк треку'
					}
				>
					<div
						className={cn(
							'relative transition-transform duration-150',
							facing === 'left' ? '-scale-x-100' : 'scale-x-100',
							justDropped && 'unisono-pet-drop'
						)}
						style={
							danceTransform.dx !== 0 ||
							danceTransform.dy !== 0 ||
							danceTransform.rot !== 0 ||
							danceTransform.sx !== 1 ||
							danceTransform.sy !== 1
								? {
										transform: `translate3d(${danceTransform.dx}px, ${danceTransform.dy}px, 0) scale(${facing === 'left' ? -danceTransform.sx : danceTransform.sx}, ${danceTransform.sy}) rotate(${danceTransform.rot}deg)`,
									}
								: undefined
						}
					>
						<div
							className={cn(
								'relative',
								isBassBlown && 'unisono-pet-wind',
								isScratching && 'unisono-pet-scratch'
							)}
						>
							{petMusicPlaying && !showZzz && !isHiding && !isDragging && (
								<>
									<span className="unisono-pet-note -top-3 left-1" style={{ animationDelay: '0s' }}>
										{'\u266a'}
									</span>
									<span
										className="unisono-pet-note -top-4 right-1"
										style={{ animationDelay: '0.95s' }}
									>
										{'\u266b'}
									</span>
								</>
							)}

							{/* Пиксельные наушники поверх головы питомца во время воспроизведения */}
							{showHeadphonesOverlay && (
								<svg
									width={76}
									height={76}
									viewBox="0 0 32 32"
									shapeRendering="crispEdges"
									className="pointer-events-none absolute inset-0 z-10"
									aria-hidden="true"
								>
									<rect x="9" y="5" width="14" height="2" fill="#1E1B4B" />
									<rect x="10" y="6" width="12" height="1" fill="rgb(var(--accent, 139 92 246))" />
									<rect x="7" y="7" width="2" height="6" fill="#1E1B4B" />
									<rect x="23" y="7" width="2" height="6" fill="#1E1B4B" />
									<rect x="5" y="10" width="3" height="6" fill="#1E1B4B" />
									<rect x="6" y="11" width="2" height="4" fill="rgb(var(--accent, 139 92 246))" />
									<rect x="24" y="10" width="3" height="6" fill="#1E1B4B" />
									<rect x="24" y="11" width="2" height="4" fill="rgb(var(--accent, 139 92 246))" />
								</svg>
							)}

							{/* Специальный клоунский грим и шутовской колпак на треках sputn1k / Спутник */}
							{isSputnikClown &&
								!isHiding &&
								(() => {
									const effectiveState: PetAnimState =
										petAnimState === 'idle' && showZzz ? 'sleep' : petAnimState;
									const bellShift = frameTick % 2 === 0 ? 0 : 1;

									// Точные координаты лица/головы/шеи для каждого вида питомца (32x32 сетка)
									type ClownAnchor = {
										hatY: number;
										eyeY: number;
										leftEyeX: number;
										rightEyeX: number;
										noseX: number;
										noseY: number;
										collarY: number;
										collarX: number;
										collarW: number;
									};
									const getClownAnchor = (): ClownAnchor => {
										if (resolvedSpecies === 'uni') {
											if (effectiveState === 'sleep') {
												return {
													hatY: 7,
													eyeY: 20,
													leftEyeX: 12,
													rightEyeX: 19,
													noseX: 15,
													noseY: 21,
													collarY: 25,
													collarX: 10,
													collarW: 12,
												};
											}
											return {
												hatY: 3,
												eyeY: 16,
												leftEyeX: 12,
												rightEyeX: 19,
												noseX: 15,
												noseY: 18,
												collarY: 23,
												collarX: 10,
												collarW: 12,
											};
										}
										if (resolvedSpecies === 'knopa' && effectiveState === 'petted') {
											return {
												hatY: 8,
												eyeY: 20,
												leftEyeX: 8,
												rightEyeX: 13,
												noseX: 10,
												noseY: 21,
												collarY: 24,
												collarX: 7,
												collarW: 8,
											};
										}
										if (
											(resolvedSpecies === 'cat' ||
												resolvedSpecies === 'amur' ||
												resolvedSpecies === 'knopa') &&
											effectiveState === 'sleep'
										) {
											return {
												hatY: 7,
												eyeY: 19,
												leftEyeX: 10,
												rightEyeX: 16,
												noseX: 12,
												noseY: 20,
												collarY: 24,
												collarX: 8,
												collarW: 11,
											};
										}
										if (resolvedSpecies === 'bunny') {
											return {
												hatY: 2,
												eyeY: 15,
												leftEyeX: 12,
												rightEyeX: 19,
												noseX: 15,
												noseY: 16,
												collarY: 19,
												collarX: 10,
												collarW: 12,
											};
										}
										if (resolvedSpecies === 'dog') {
											return {
												hatY: 2,
												eyeY: 14,
												leftEyeX: 11,
												rightEyeX: 20,
												noseX: 15,
												noseY: 16,
												collarY: 20,
												collarX: 10,
												collarW: 12,
											};
										}
										if (resolvedSpecies === 'spider') {
											return {
												hatY: 5,
												eyeY: 16,
												leftEyeX: 12,
												rightEyeX: 19,
												noseX: 15,
												noseY: 18,
												collarY: 21,
												collarX: 11,
												collarW: 10,
											};
										}
										// cat, amur, knopa, custom (стандартная стойка)
										return {
											hatY: 1,
											eyeY: 14,
											leftEyeX: 11,
											rightEyeX: 20,
											noseX: 15,
											noseY: 15,
											collarY: 19,
											collarX: 9,
											collarW: 14,
										};
									};

									const ca = getClownAnchor();
									return (
										<svg
											width={76}
											height={76}
											viewBox="0 0 32 32"
											shapeRendering="crispEdges"
											className="pointer-events-none absolute inset-0 z-20"
											aria-hidden="true"
										>
											{/* Двухцветный шутовской колпак с бубенчиками */}
											<g transform={`translate(0, ${ca.hatY})`}>
												{/* Ободок колпака */}
												<rect x="10" y="5" width="12" height="2" fill="#18181b" />
												<rect x="11" y="5" width="5" height="1" fill="#ef4444" />
												<rect x="16" y="5" width="5" height="1" fill="#7c3aed" />
												{/* Левый красный рожок */}
												<rect x="11" y="3" width="4" height="2" fill="#ef4444" />
												<rect x="9" y="2" width="4" height="2" fill="#dc2626" />
												<rect x="7" y={2 + bellShift} width="2" height="2" fill="#ef4444" />
												<rect x="6" y={3 + bellShift} width="2" height="2" fill="#facc15" />
												{/* Правый фиолетовый рожок */}
												<rect x="17" y="3" width="4" height="2" fill="#7c3aed" />
												<rect x="19" y="2" width="4" height="2" fill="#6d28d9" />
												<rect x="23" y={2 + (1 - bellShift)} width="2" height="2" fill="#7c3aed" />
												<rect x="24" y={3 + (1 - bellShift)} width="2" height="2" fill="#facc15" />
												{/* Центральный зубчик */}
												<rect x="15" y="2" width="2" height="3" fill="#f8fafc" />
												<rect x="15" y="1" width="2" height="1" fill="#facc15" />
											</g>

											{/* Клоунский грим: вертикальные ромбики/слёзки у глаз */}
											<rect x={ca.leftEyeX} y={ca.eyeY - 2} width="1" height="1" fill="#18181b" />
											<rect x={ca.leftEyeX} y={ca.eyeY + 2} width="1" height="2" fill="#dc2626" />
											<rect x={ca.rightEyeX} y={ca.eyeY - 2} width="1" height="1" fill="#18181b" />
											<rect x={ca.rightEyeX} y={ca.eyeY + 2} width="1" height="2" fill="#dc2626" />

											{/* Яркий красный глянцевый нос клоуна */}
											<rect x={ca.noseX} y={ca.noseY} width="2" height="2" fill="#ef4444" />
											<rect x={ca.noseX} y={ca.noseY} width="1" height="1" fill="#fecaca" />

											{/* Белый шутовской воротник-жабо с красными и золотыми точками */}
											<rect
												x={ca.collarX}
												y={ca.collarY}
												width={ca.collarW}
												height="2"
												fill="#f8fafc"
											/>
											<rect
												x={ca.collarX + 1}
												y={ca.collarY + 1}
												width="2"
												height="1"
												fill="#ef4444"
											/>
											<rect
												x={ca.collarX + Math.floor(ca.collarW / 2) - 1}
												y={ca.collarY + 1}
												width="2"
												height="1"
												fill="#facc15"
											/>
											<rect
												x={ca.collarX + ca.collarW - 3}
												y={ca.collarY + 1}
												width="2"
												height="1"
												fill="#7c3aed"
											/>
										</svg>
									);
								})()}

							{/* Прокачиваемые пиксельные аксессуары питомца с точной привязкой к спрайту */}
							{(() => {
								const acc = petAccessory;
								if (acc === 'none' || isHiding) return null;

								const effectiveState: PetAnimState =
									petAnimState === 'idle' && showZzz ? 'sleep' : petAnimState;

								// Точные координаты очков под глаза каждого вида и позы (32x32 SVG сетка)
								type ShadesAnchor = {
									x: number;
									y: number;
									w: number;
									lensW: number;
									gap: number;
								};
								const getShadesAnchor = (): ShadesAnchor => {
									if (resolvedSpecies === 'uni') {
										if (effectiveState === 'sleep') {
											return { x: 10, y: 19, w: 12, lensW: 4, gap: 2 };
										}
										return { x: 10, y: 15, w: 12, lensW: 4, gap: 2 };
									}
									if (resolvedSpecies === 'cat') {
										if (effectiveState === 'sleep') {
											return { x: 8, y: 19, w: 11, lensW: 4, gap: 1 };
										}
										return { x: 9, y: 13, w: 14, lensW: 5, gap: 2 };
									}
									if (resolvedSpecies === 'amur') {
										if (effectiveState === 'sleep') {
											return { x: 8, y: 18, w: 11, lensW: 4, gap: 1 };
										}
										return { x: 9, y: 13, w: 14, lensW: 5, gap: 2 };
									}
									if (resolvedSpecies === 'knopa') {
										if (effectiveState === 'petted') {
											return { x: 6, y: 19, w: 10, lensW: 3, gap: 2 };
										}
										if (effectiveState === 'sleep') {
											return { x: 8, y: 19, w: 11, lensW: 4, gap: 1 };
										}
										return { x: 9, y: 13, w: 14, lensW: 5, gap: 2 };
									}
									if (resolvedSpecies === 'bunny') {
										return {
											x: 10,
											y: effectiveState === 'sleep' ? 14 : 14,
											w: 12,
											lensW: 4,
											gap: 2,
										};
									}
									if (resolvedSpecies === 'dog') {
										return {
											x: 9,
											y: effectiveState === 'sleep' ? 13 : 13,
											w: 14,
											lensW: 5,
											gap: 2,
										};
									}
									if (resolvedSpecies === 'spider') {
										return {
											x: 10,
											y: effectiveState === 'sleep' ? 16 : 16,
											w: 12,
											lensW: 4,
											gap: 2,
										};
									}
									return { x: 9, y: 13, w: 14, lensW: 5, gap: 2 };
								};

								// Корона и нимб остаются парящими сверху (даже во сне),
								// но с аккуратным отступом под высоту конкретного спрайта
								const crownOffsetY =
									resolvedSpecies === 'uni'
										? 2
										: resolvedSpecies === 'spider'
											? 4
											: resolvedSpecies === 'dog'
												? 2
												: 0;
								const haloOffsetY =
									resolvedSpecies === 'uni' ? 1 : resolvedSpecies === 'spider' ? 3 : 0;

								const sh = getShadesAnchor();
								const leftLensX = sh.x + 1;
								const bridgeX = leftLensX + sh.lensW;
								const rightLensX = bridgeX + sh.gap;

								const wingsOffsetY =
									resolvedSpecies === 'spider' ? 3 : resolvedSpecies === 'uni' ? 1 : 0;

								return (
									<svg
										width={76}
										height={76}
										viewBox="0 0 32 32"
										shapeRendering="crispEdges"
										className={cn(
											'pointer-events-none absolute inset-0',
											acc === 'legend' ? 'z-0' : 'z-20'
										)}
										aria-hidden="true"
									>
										{acc === 'shades' && (
											<g>
												{/* Оправа пиксельных очков, привязанная ровно к глазам */}
												<rect x={sh.x} y={sh.y} width={sh.w} height="3" fill="#09090b" />
												<rect
													x={leftLensX}
													y={sh.y + 1}
													width={sh.lensW - 1}
													height="1"
													fill="#38bdf8"
												/>
												<rect x={leftLensX} y={sh.y + 1} width="1" height="1" fill="#e0f2fe" />
												<rect
													x={rightLensX}
													y={sh.y + 1}
													width={sh.lensW - 1}
													height="1"
													fill="#38bdf8"
												/>
												<rect x={rightLensX} y={sh.y + 1} width="1" height="1" fill="#e0f2fe" />
												<rect x={bridgeX} y={sh.y} width={sh.gap} height="1" fill="#27272a" />
											</g>
										)}
										{acc === 'crown' && (
											<g transform={`translate(0, ${crownOffsetY})`}>
												<rect x="11" y="2" width="2" height="3" fill="#facc15" />
												<rect x="15" y="1" width="2" height="4" fill="#facc15" />
												<rect x="19" y="2" width="2" height="3" fill="#facc15" />
												<rect x="11" y="4" width="10" height="2" fill="#eab308" />
												<rect x="15" y="4" width="2" height="1" fill="#f43f5e" />
											</g>
										)}
										{acc === 'halo' && (
											<g transform={`translate(0, ${haloOffsetY})`}>
												<rect x="10" y="0" width="12" height="1" fill="#fde047" />
												<rect x="9" y="1" width="2" height="1" fill="#fef08a" />
												<rect x="21" y="1" width="2" height="1" fill="#fef08a" />
											</g>
										)}
										{acc === 'legend' && (
											<g transform={`translate(0, ${wingsOffsetY})`}>
												{/* Чистые симметричные пиксельные неоновые крылья за спиной */}
												{/* Левое крыло */}
												<rect x="2" y="11" width="3" height="1" fill="#e0f2fe" />
												<rect x="1" y="12" width="5" height="2" fill="#38bdf8" />
												<rect x="2" y="12" width="2" height="1" fill="#f0f9ff" />
												<rect x="2" y="14" width="5" height="2" fill="#818cf8" />
												<rect x="3" y="16" width="4" height="2" fill="#a855f7" />
												<rect x="5" y="18" width="3" height="1" fill="#7c3aed" />
												{/* Правое крыло */}
												<rect x="27" y="11" width="3" height="1" fill="#e0f2fe" />
												<rect x="26" y="12" width="5" height="2" fill="#38bdf8" />
												<rect x="28" y="12" width="2" height="1" fill="#f0f9ff" />
												<rect x="25" y="14" width="5" height="2" fill="#818cf8" />
												<rect x="25" y="16" width="4" height="2" fill="#a855f7" />
												<rect x="24" y="18" width="3" height="1" fill="#7c3aed" />
											</g>
										)}
									</svg>
								);
							})()}

							{/* Потоки ветра от баса при 90-100% громкости */}
							{isBassBlown && (
								<div
									aria-hidden="true"
									className="pointer-events-none absolute -left-6 top-3 flex flex-col gap-1.5 opacity-95"
								>
									<span className="unisono-wind-streak block h-[2.5px] w-5 rounded-full bg-accent" />
									<span
										className="unisono-wind-streak block h-[2.5px] w-7 rounded-full bg-white/85"
										style={{ animationDelay: '0.1s' }}
									/>
									<span
										className="unisono-wind-streak block h-[2.5px] w-4 rounded-full bg-accent/85"
										style={{ animationDelay: '0.2s' }}
									/>
								</div>
							)}

							{/* Мини-вертушка при скретче (перемотке ползунка) */}
							{isScratching && !isHiding && (
								<svg
									width={34}
									height={20}
									viewBox="0 0 17 10"
									shapeRendering="crispEdges"
									aria-hidden="true"
									className="pointer-events-none absolute -bottom-1 -right-2 z-20 drop-shadow"
								>
									<rect x="0" y="2" width="17" height="8" fill="#181825" />
									<rect x="1" y="3" width="15" height="6" fill="#313244" />
									<rect x="3" y="4" width="7" height="4" fill="#0f0f17" />
									<rect x="5" y="5" width="3" height="2" fill="rgb(var(--accent, 139 92 246))" />
									<rect x="12" y="4" width="2" height="4" fill="#e5e7eb" />
									<rect x="14" y="6" width="1" height="2" fill="#f43f5e" />
								</svg>
							)}

							<div className="relative z-10">
								<PixelSprite
									species={resolvedSpecies}
									customPngUrl={customPngUrl}
									isSleeping={showZzz}
									frameTick={frameTick}
									animState={petAnimState}
									animStep={animStep}
									showSilk={resolvedSpecies === 'spider' && (isWalking || isDragging || isDancing)}
									mood={petMood}
									bassLevel={bassLevel}
									midLevel={midLevel}
								/>
							</div>
						</div>
					</div>

					{showZzz && (
						<span className="absolute -top-2 -right-1 rounded-full bg-card border border-border px-1.5 py-0.2 text-[10px] text-accent font-semibold">
							Zzz
						</span>
					)}

					{isHiding && (
						<span className="absolute -top-2 right-0 flex items-center gap-0.5 rounded-full bg-accent text-accent-foreground px-1.5 py-0.5 text-[10px] font-medium shadow">
							<Eye size={10} />
							<span>?</span>
						</span>
					)}
				</button>
			</div>
		</div>
	);
}
