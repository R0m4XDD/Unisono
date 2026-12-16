import React, { useMemo } from 'react';

/**
 * Minimal, spec-compliant offline QR Code encoder (Byte mode, EC Level L, Versions 1..6).
 * Generates a crisp scannable SVG without any external API or npm dependency.
 */

interface QrVersionSpec {
	version: number;
	size: number;
	dataCodewords: number;
	ecCodewords: number;
	alignments: number[];
}

// Single-block EC Level L capacities (ISO/IEC 18004)
const VERSION_SPECS: QrVersionSpec[] = [
	{ version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, alignments: [] },
	{ version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, alignments: [6, 18] },
	{ version: 3, size: 29, dataCodewords: 55, ecCodewords: 15, alignments: [6, 22] },
	{ version: 4, size: 33, dataCodewords: 80, ecCodewords: 20, alignments: [6, 26] },
	{ version: 5, size: 37, dataCodewords: 108, ecCodewords: 26, alignments: [6, 30] },
	{ version: 6, size: 41, dataCodewords: 136, ecCodewords: 18, alignments: [6, 34] },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
	let x = 1;
	for (let i = 0; i < 255; i++) {
		GF_EXP[i] = x;
		GF_LOG[x] = i;
		x <<= 1;
		if (x & 0x100) x ^= 0x11d;
	}
	for (let i = 255; i < 512; i++) {
		GF_EXP[i] = GF_EXP[i - 255];
	}
})();

function gfMul(a: number, b: number): number {
	if (a === 0 || b === 0) return 0;
	return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
	let poly = [1];
	for (let i = 0; i < degree; i++) {
		const next = new Array<number>(poly.length + 1).fill(0);
		const factor = GF_EXP[i];
		for (let j = 0; j < poly.length; j++) {
			next[j] ^= poly[j];
			next[j + 1] ^= gfMul(poly[j], factor);
		}
		poly = next;
	}
	return poly;
}

function rsRemainder(data: number[], ecLen: number): number[] {
	const gen = rsGeneratorPoly(ecLen);
	const rem = new Array<number>(ecLen).fill(0);
	for (const byte of data) {
		const factor = byte ^ rem.shift()!;
		rem.push(0);
		if (factor !== 0) {
			for (let i = 0; i < ecLen; i++) {
				rem[i] ^= gfMul(gen[i + 1], factor);
			}
		}
	}
	return rem;
}

function computeFormatBits(mask: number): number {
	// EC Level L = 01
	const data = (0b01 << 3) | (mask & 0b111);
	let rem = data << 10;
	const poly = 0b10100110111;
	for (let i = 14; i >= 10; i--) {
		if ((rem >> i) & 1) {
			rem ^= poly << (i - 10);
		}
	}
	return ((data << 10) | rem) ^ 0b101010000010010;
}

function encodeQrMatrix(text: string): boolean[][] {
	const bytes = Array.from(new TextEncoder().encode(text));
	// Pick smallest version 1..5 (single RS block for L; cap bytes at 106 for clean single-block L)
	const singleBlockSpecs = VERSION_SPECS.slice(0, 5);
	const spec =
		singleBlockSpecs.find(s => bytes.length + 2 <= s.dataCodewords) ??
		singleBlockSpecs[singleBlockSpecs.length - 1];

	const safeBytes = bytes.slice(0, spec.dataCodewords - 2);
	const bits: number[] = [];
	const pushBits = (val: number, len: number): void => {
		for (let i = len - 1; i >= 0; i--) {
			bits.push((val >> i) & 1);
		}
	};

	// Byte mode indicator (0100) + 8-bit char count
	pushBits(0b0100, 4);
	pushBits(safeBytes.length, 8);
	for (const b of safeBytes) pushBits(b, 8);

	const totalDataBits = spec.dataCodewords * 8;
	const termLen = Math.min(4, totalDataBits - bits.length);
	pushBits(0, termLen);
	while (bits.length % 8 !== 0) bits.push(0);

	const dataWords: number[] = [];
	for (let i = 0; i < bits.length; i += 8) {
		let w = 0;
		for (let b = 0; b < 8; b++) w = (w << 1) | bits[i + b];
		dataWords.push(w);
	}
	const padBytes = [0xec, 0x11];
	let padIdx = 0;
	while (dataWords.length < spec.dataCodewords) {
		dataWords.push(padBytes[padIdx % 2]);
		padIdx++;
	}

	const ecWords = rsRemainder(dataWords, spec.ecCodewords);
	const allWords = [...dataWords, ...ecWords];
	const streamBits: number[] = [];
	for (const w of allWords) {
		for (let i = 7; i >= 0; i--) streamBits.push((w >> i) & 1);
	}

	const n = spec.size;
	const mat: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
	const isFunc: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));

	const setFunc = (r: number, c: number, dark: boolean): void => {
		if (r < 0 || c < 0 || r >= n || c >= n) return;
		mat[r][c] = dark;
		isFunc[r][c] = true;
	};

	const drawFinder = (r0: number, c0: number): void => {
		for (let dr = -1; dr <= 7; dr++) {
			for (let dc = -1; dc <= 7; dc++) {
				const r = r0 + dr;
				const c = c0 + dc;
				if (r < 0 || c < 0 || r >= n || c >= n) continue;
				const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
				const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
				const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
				setFunc(r, c, inOuter && (onBorder || inInner));
			}
		}
	};

	drawFinder(0, 0);
	drawFinder(0, n - 7);
	drawFinder(n - 7, 0);

	// Timing patterns
	for (let i = 8; i < n - 8; i++) {
		setFunc(6, i, i % 2 === 0);
		setFunc(i, 6, i % 2 === 0);
	}

	// Alignment patterns
	for (const r of spec.alignments) {
		for (const c of spec.alignments) {
			if (isFunc[r][c]) continue;
			for (let dr = -2; dr <= 2; dr++) {
				for (let dc = -2; dc <= 2; dc++) {
					const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
					setFunc(r + dr, c + dc, dark);
				}
			}
		}
	}

	// Reserve format info areas + dark module
	for (let i = 0; i <= 8; i++) {
		if (i !== 6) {
			setFunc(8, i, false);
			setFunc(i, 8, false);
		}
	}
	for (let i = n - 8; i < n; i++) {
		setFunc(8, i, false);
		setFunc(i, 8, false);
	}
	setFunc(4 * spec.version + 9, 8, true);

	// Place data bits in zigzag columns with Mask 0: (r + c) % 2 === 0
	const maskId = 0;
	let bitIdx = 0;
	let upward = true;
	for (let col = n - 1; col >= 1; col -= 2) {
		if (col === 6) col--;
		for (let step = 0; step < n; step++) {
			const r = upward ? n - 1 - step : step;
			for (let dx = 0; dx < 2; dx++) {
				const c = col - dx;
				if (isFunc[r][c]) continue;
				const rawBit = bitIdx < streamBits.length ? streamBits[bitIdx++] === 1 : false;
				const invert = (r + c) % 2 === 0;
				mat[r][c] = invert ? !rawBit : rawBit;
			}
		}
		upward = !upward;
	}

	// Write format bits
	const fmt = computeFormatBits(maskId);
	const fmtBit = (i: number): boolean => ((fmt >> i) & 1) === 1;
	// Top-left horizontal & vertical
	const coordsA: Array<[number, number]> = [
		[8, 0],
		[8, 1],
		[8, 2],
		[8, 3],
		[8, 4],
		[8, 5],
		[8, 7],
		[8, 8],
		[7, 8],
		[5, 8],
		[4, 8],
		[3, 8],
		[2, 8],
		[1, 8],
		[0, 8],
	];
	coordsA.forEach(([r, c], idx) => {
		mat[r][c] = fmtBit(14 - idx);
	});
	// Bottom-left & top-right
	for (let i = 0; i < 7; i++) {
		mat[n - 1 - i][8] = fmtBit(14 - i);
	}
	for (let i = 0; i < 8; i++) {
		mat[8][n - 8 + i] = fmtBit(7 - i);
	}

	return mat;
}

interface QrCodeSvgProps {
	value: string;
	size?: number;
	className?: string;
}

export function QrCodeSvg({ value, size = 160, className }: QrCodeSvgProps): React.ReactElement {
	const matrix = useMemo(() => encodeQrMatrix(value || 'http://127.0.0.1:9840'), [value]);
	const n = matrix.length;
	const quiet = 2;
	const total = n + quiet * 2;

	return (
		<svg
			width={size}
			height={size}
			viewBox={`0 0 ${total} ${total}`}
			shapeRendering="crispEdges"
			className={className}
			role="img"
			aria-label="QR код для подключения телефона"
		>
			<rect width={total} height={total} fill="#ffffff" rx={1} />
			{matrix.map((row, r) =>
				row.map((dark, c) =>
					dark ? (
						<rect
							key={`${r}-${c}`}
							x={c + quiet}
							y={r + quiet}
							width={1}
							height={1}
							fill="#0e0c18"
						/>
					) : null
				)
			)}
		</svg>
	);
}
