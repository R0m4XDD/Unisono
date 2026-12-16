export type AutoEqCategory = 'over-ear' | 'studio' | 'gaming' | 'tws' | 'in-ear';

export interface AutoEqPreset {
	id: string;
	brand: string;
	model: string;
	category: AutoEqCategory;
	target: string;
	/** 10-band gains for [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] Hz (dB) */
	gains: readonly [number, number, number, number, number, number, number, number, number, number];
	preamp: number;
	note: string;
	aliases?: readonly string[];
}

export const AUTO_EQ_CATEGORY_LABELS: Record<AutoEqCategory | 'all', string> = {
	all: 'Все',
	'over-ear': 'Накладные',
	studio: 'Студийные',
	gaming: 'Игровые',
	tws: 'TWS',
	'in-ear': 'IEM / Вкладыши',
};

/**
 * Built-in AutoEQ headphone frequency response correction presets
 * adapted for 10-band ISO octave EQ (32 Hz – 16 kHz) toward Harman 2018/2019 targets.
 */
export const AUTO_EQ_PRESETS: readonly AutoEqPreset[] = [
	// === SONY ===
	{
		id: 'sony-wh-1000xm5',
		brand: 'Sony',
		model: 'WH-1000XM5',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-2.5, -4.0, -5.0, -3.5, 0.5, 2.0, 3.0, 2.5, 1.5, 2.0],
		preamp: -3.5,
		note: 'Убирает гулкий мидбас, открывает вокал и воздух на верхах',
		aliases: ['xm5', 'wh1000xm5', '1000xm5'],
	},
	{
		id: 'sony-wh-1000xm4',
		brand: 'Sony',
		model: 'WH-1000XM4',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-3.5, -5.0, -5.5, -4.0, 0.0, 1.5, 3.5, 3.0, 1.0, 2.5],
		preamp: -4.0,
		note: 'Разгружает плотный бас и возвращает ясность середине',
		aliases: ['xm4', 'wh1000xm4', '1000xm4'],
	},
	{
		id: 'sony-wh-1000xm3',
		brand: 'Sony',
		model: 'WH-1000XM3',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-4.0, -5.5, -6.0, -4.0, 0.5, 2.0, 3.0, 2.5, 1.5, 3.0],
		preamp: -3.5,
		note: 'Смягчает избыточный бас и добавляет детальность',
		aliases: ['xm3', 'wh1000xm3', '1000xm3'],
	},
	{
		id: 'sony-wf-1000xm5',
		brand: 'Sony',
		model: 'WF-1000XM5',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [0.5, -1.0, -2.0, -1.5, 0.0, 0.5, 1.5, 3.0, 2.5, 2.0],
		preamp: -3.5,
		note: 'Подчёркивает разборчивость верхних средних и тарелок',
		aliases: ['wfxm5', 'wf1000xm5'],
	},
	{
		id: 'sony-wf-1000xm4',
		brand: 'Sony',
		model: 'WF-1000XM4',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [1.0, -1.0, -2.5, -2.0, 0.0, 0.5, 2.0, 4.0, 3.5, 3.0],
		preamp: -4.5,
		note: 'Компенсирует тёмную подачу на ВЧ и собирает бас',
		aliases: ['wfxm4', 'wf1000xm4'],
	},
	{
		id: 'sony-mdr-7506',
		brand: 'Sony',
		model: 'MDR-7506',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [4.5, 2.5, 0.0, -1.5, -0.5, -1.0, -2.5, -3.5, -2.0, 2.5],
		preamp: -4.5,
		note: 'Добавляет суббас и убирает резкий пик на 3–4 кГц',
		aliases: ['mdr7506', '7506'],
	},
	{
		id: 'sony-ult-wear',
		brand: 'Sony',
		model: 'ULT WEAR',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-4.5, -6.0, -5.5, -3.0, 1.0, 2.0, 3.0, 2.5, 1.0, 2.0],
		preamp: -3.5,
		note: 'Укрощает гипертрофированный бас до ровного баланса',
		aliases: ['ult', 'wh-ult900n'],
	},

	// === APPLE ===
	{
		id: 'apple-airpods-pro-2',
		brand: 'Apple',
		model: 'AirPods Pro 2',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [1.5, 0.5, -1.5, -1.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5],
		preamp: -2.5,
		note: 'Тонкая доводка суббаса и воздуха без потери фирменной ровности',
		aliases: ['app2', 'airpods pro 2nd gen', 'usb-c'],
	},
	{
		id: 'apple-airpods-pro-1',
		brand: 'Apple',
		model: 'AirPods Pro (1st Gen)',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [3.5, 2.0, 0.0, -1.5, -0.5, 0.0, 1.0, 2.5, 2.0, 3.0],
		preamp: -3.5,
		note: 'Возвращает глубину баса и свежесть верхних частот',
		aliases: ['app1', 'airpods pro'],
	},
	{
		id: 'apple-airpods-3',
		brand: 'Apple',
		model: 'AirPods 3',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [6.0, 4.0, 0.5, -2.0, -1.0, 0.5, 1.5, 2.5, 1.5, 2.0],
		preamp: -6.0,
		note: 'Компенсирует спад суббаса открытого корпуса вкладышей',
		aliases: ['airpods 3rd gen'],
	},
	{
		id: 'apple-airpods-4',
		brand: 'Apple',
		model: 'AirPods 4 / 4 ANC',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [4.5, 2.5, -0.5, -2.0, -0.5, 0.5, 1.5, 2.0, 1.5, 2.0],
		preamp: -4.5,
		note: 'Выравнивает открытую посадку и усиливает глубину низа',
		aliases: ['airpods 4 anc'],
	},
	{
		id: 'apple-airpods-max',
		brand: 'Apple',
		model: 'AirPods Max',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [0.5, 0.0, -1.5, -1.0, 0.5, 0.0, 2.0, 4.0, 1.5, 2.5],
		preamp: -4.0,
		note: 'Заполняет фирменный провал на 3–5 кГц для яркой сцены',
		aliases: ['apm'],
	},
	{
		id: 'apple-earpods',
		brand: 'Apple',
		model: 'EarPods (3.5mm / USB-C)',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [7.5, 5.0, 1.0, -2.5, -2.0, 0.0, 1.5, 2.0, 3.0, 4.0],
		preamp: -7.5,
		note: 'Оживляет суббас и убирает коробочный призвук нижней середины',
		aliases: ['earpods', 'проводные apple'],
	},

	// === SENNHEISER ===
	{
		id: 'sennheiser-hd-600',
		brand: 'Sennheiser',
		model: 'HD 600',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [6.0, 3.5, 0.5, -1.5, -0.5, -0.5, -1.0, -1.5, 0.5, 2.0],
		preamp: -6.0,
		note: 'Добавляет отсутствующий суббас, сохраняя легендарную середину',
		aliases: ['hd600'],
	},
	{
		id: 'sennheiser-hd-650',
		brand: 'Sennheiser',
		model: 'HD 650 / HD 6XX',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [6.0, 3.0, -0.5, -2.0, -0.5, 0.0, 0.0, 0.5, 1.5, 2.5],
		preamp: -6.0,
		note: 'Снимает «вуаль» на ВЧ и раскрывает глубокий суббас',
		aliases: ['hd650', 'hd6xx', '6xx', 'massdrop'],
	},
	{
		id: 'sennheiser-hd-560s',
		brand: 'Sennheiser',
		model: 'HD 560S',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [4.0, 2.5, 0.5, -0.5, 0.0, 0.0, -0.5, -2.0, -1.0, 1.0],
		preamp: -4.0,
		note: 'Чуть смягчает пик на 4–5 кГц и добавляет весомости басу',
		aliases: ['hd560s', '560s'],
	},
	{
		id: 'sennheiser-hd-599',
		brand: 'Sennheiser',
		model: 'HD 599',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [5.0, 2.0, -2.5, -3.5, -0.5, 0.5, 1.5, 0.5, 1.0, 2.0],
		preamp: -5.0,
		note: 'Подчищает тёплый горб на 150–250 Гц и поднимает суббас',
		aliases: ['hd599', '599'],
	},
	{
		id: 'sennheiser-hd-800s',
		brand: 'Sennheiser',
		model: 'HD 800 S',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [5.5, 3.5, 0.5, -1.0, 0.0, 0.0, 2.0, -1.0, -3.5, 0.5],
		preamp: -5.5,
		note: 'Убирает пик на 6–8 кГц и делает подачу телеснее и ровнее',
		aliases: ['hd800s', 'hd800'],
	},
	{
		id: 'sennheiser-momentum-4',
		brand: 'Sennheiser',
		model: 'Momentum 4 Wireless',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-2.0, -3.0, -3.0, -1.5, 0.5, 1.5, 2.0, 1.5, 0.5, 1.0],
		preamp: -2.5,
		note: 'Делает бас более собранным и выводит вокал на передний план',
		aliases: ['m4', 'momentum4'],
	},
	{
		id: 'sennheiser-ie-200',
		brand: 'Sennheiser',
		model: 'IE 200',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [2.5, 1.0, -0.5, -1.0, 0.0, 0.5, 1.5, 2.0, -1.5, 1.0],
		preamp: -2.5,
		note: 'Усиливает суббас и сглаживает акцент в области 8 кГц',
		aliases: ['ie200'],
	},

	// === BEYERDYNAMIC ===
	{
		id: 'beyerdynamic-dt-770-pro',
		brand: 'Beyerdynamic',
		model: 'DT 770 Pro (80 / 250 Ohm)',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [1.5, 0.5, -1.0, 1.5, 1.0, 0.0, 1.5, 1.5, -5.0, -1.5],
		preamp: -2.0,
		note: 'Гасит фирменный «песок» на 8 кГц и заполняет провал на 200–300 Гц',
		aliases: ['dt770', 'dt 770', '770 pro', 'beyer'],
	},
	{
		id: 'beyerdynamic-dt-990-pro',
		brand: 'Beyerdynamic',
		model: 'DT 990 Pro (250 Ohm)',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [4.5, 1.5, -2.5, -2.0, 0.5, 1.0, 2.0, 0.5, -6.5, -2.5],
		preamp: -4.5,
		note: 'Убирает сибилянты на 8–10 кГц и выравнивает V-образную АЧХ',
		aliases: ['dt990', 'dt 990', '990 pro'],
	},
	{
		id: 'beyerdynamic-dt-1990-pro',
		brand: 'Beyerdynamic',
		model: 'DT 1990 Pro',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [3.0, 1.0, -1.0, -1.0, 0.5, 0.5, 2.0, 0.0, -6.0, -1.5],
		preamp: -3.5,
		note: 'Сглаживает острый пик 8 кГц для комфортного долгого прослушивания',
		aliases: ['dt1990', '1990 pro'],
	},
	{
		id: 'beyerdynamic-dt-700-pro-x',
		brand: 'Beyerdynamic',
		model: 'DT 700 Pro X',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [1.5, 1.0, 0.0, -0.5, 0.0, 0.0, 1.5, 2.5, -2.0, 1.0],
		preamp: -2.5,
		note: 'Выравнивает верхнюю середину и чуть прибирает 8 кГц',
		aliases: ['dt700', '700 pro x'],
	},
	{
		id: 'beyerdynamic-dt-900-pro-x',
		brand: 'Beyerdynamic',
		model: 'DT 900 Pro X',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [3.5, 2.0, 0.0, -1.0, 0.0, 0.0, 1.0, -1.5, -2.5, 1.5],
		preamp: -3.5,
		note: 'Добавляет глубину суббаса и мягче подаёт верхние частоты',
		aliases: ['dt900', '900 pro x'],
	},

	// === HYPERX ===
	{
		id: 'hyperx-cloud-2',
		brand: 'HyperX',
		model: 'Cloud II',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [1.0, 0.5, -1.0, 0.5, 1.0, 0.5, 2.0, 3.0, -3.5, 1.5],
		preamp: -3.0,
		note: 'Убирает резкость на 8 кГц, добавляет чёткость шагам и вокалу',
		aliases: ['cloud 2', 'cloud ii', 'гиперикс'],
	},
	{
		id: 'hyperx-cloud-alpha',
		brand: 'HyperX',
		model: 'Cloud Alpha / Alpha Wireless',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [0.0, -1.5, -2.5, -1.0, 1.0, 1.0, 2.5, 2.5, -2.0, 1.5],
		preamp: -2.5,
		note: 'Очищает нижнюю середину от гула и поднимает разборчивость',
		aliases: ['cloud alpha', 'alpha'],
	},
	{
		id: 'hyperx-cloud-3',
		brand: 'HyperX',
		model: 'Cloud III',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [2.5, 1.5, -0.5, -1.0, 0.5, 0.5, 1.5, 2.0, -2.5, 1.0],
		preamp: -2.5,
		note: 'Добавляет панч в басах и смягчает яркие высокие частоты',
		aliases: ['cloud 3', 'cloud iii'],
	},
	{
		id: 'hyperx-cloud-stinger',
		brand: 'HyperX',
		model: 'Cloud Stinger / Stinger 2',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [2.0, -1.0, -3.0, -2.5, 0.5, 1.0, 2.5, 3.0, 1.5, 2.5],
		preamp: -3.0,
		note: 'Убирает бубнёж и делает звук значительно прозрачнее',
		aliases: ['stinger'],
	},

	// === LOGITECH ===
	{
		id: 'logitech-g-pro-x',
		brand: 'Logitech',
		model: 'G Pro X / G Pro X 2',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [1.5, 0.0, -2.0, -1.5, 0.5, 1.5, 3.0, 3.5, -1.5, 2.0],
		preamp: -3.5,
		note: 'Вытягивает проваленную верхнюю середину для музыки и игр',
		aliases: ['g pro x', 'gprox', 'g pro x 2', 'логитек'],
	},
	{
		id: 'logitech-g733',
		brand: 'Logitech',
		model: 'G733 Lightspeed',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [4.0, 1.5, -2.5, -3.0, -0.5, 1.5, 3.5, 3.0, -1.0, 2.5],
		preamp: -4.0,
		note: 'Исправляет мутный мидбас и добавляет глубину и детализацию',
		aliases: ['g733'],
	},
	{
		id: 'logitech-g435',
		brand: 'Logitech',
		model: 'G435 Lightspeed',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [5.5, 3.0, -1.0, -2.5, -0.5, 1.0, 2.5, 3.5, 1.0, 2.5],
		preamp: -5.5,
		note: 'Заметно усиливает суббас и раскрывает приглушённые высокие',
		aliases: ['g435'],
	},

	// === RAZER ===
	{
		id: 'razer-blackshark-v2',
		brand: 'Razer',
		model: 'BlackShark V2 / V2 Pro',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [-1.0, -2.5, -3.5, -2.0, 0.5, 2.0, 3.5, 3.0, -1.5, 2.0],
		preamp: -3.5,
		note: 'Убирает излишнюю теплоту и делает середину кристально чистой',
		aliases: ['blackshark', 'v2 pro', 'рейзер'],
	},
	{
		id: 'razer-kraken-v3',
		brand: 'Razer',
		model: 'Kraken V3 / Kraken X',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [-2.0, -4.0, -5.0, -3.0, 1.0, 2.0, 3.5, 3.0, 0.5, 2.5],
		preamp: -3.5,
		note: 'Очищает густой игровой бас и возвращает разборчивость вокалу',
		aliases: ['kraken', 'kraken x'],
	},
	{
		id: 'razer-barracuda-x',
		brand: 'Razer',
		model: 'Barracuda X',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [2.0, 0.5, -2.0, -2.0, 0.0, 1.0, 2.5, 3.0, 1.0, 2.0],
		preamp: -3.0,
		note: 'Выравнивает баланс для повседневной музыки и фильмов',
		aliases: ['barracuda'],
	},

	// === STEELSERIES / CORSAIR / AUDIO-TECHNICA ===
	{
		id: 'steelseries-arctis-nova-pro',
		brand: 'SteelSeries',
		model: 'Arctis Nova Pro',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [1.5, 0.5, -1.0, -1.0, 0.5, 0.5, 1.5, 2.5, -1.5, 1.5],
		preamp: -2.5,
		note: 'Убирает небольшой пик на 8 кГц и выравнивает тональный баланс',
		aliases: ['nova pro', 'arctis'],
	},
	{
		id: 'steelseries-arctis-7',
		brand: 'SteelSeries',
		model: 'Arctis 7 / 7+',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [3.5, 2.0, 0.0, -1.5, 0.0, 0.5, 2.0, 2.5, -1.0, 1.5],
		preamp: -3.5,
		note: 'Добавляет энергию в басах и выразительность голосам',
		aliases: ['arctis 7', 'arctis 7+'],
	},
	{
		id: 'corsair-hs80',
		brand: 'Corsair',
		model: 'HS80 RGB Wireless',
		category: 'gaming',
		target: 'Harman Over-Ear 2018',
		gains: [2.5, 0.5, -2.0, -2.0, 0.5, 1.0, 2.0, 1.5, -1.0, 1.5],
		preamp: -2.5,
		note: 'Подчищает мидбас и раскрывает глубину низких частот',
		aliases: ['hs80'],
	},
	{
		id: 'audio-technica-ath-m50x',
		brand: 'Audio-Technica',
		model: 'ATH-M50x',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [0.5, -1.5, -2.5, -0.5, 1.5, 0.5, 0.0, -1.5, -2.5, 1.0],
		preamp: -2.0,
		note: 'Смягчает V-образный окрас и выравнивает середину для сведения',
		aliases: ['m50x', 'athm50x', 'ат м50х'],
	},
	{
		id: 'audio-technica-ath-m40x',
		brand: 'Audio-Technica',
		model: 'ATH-M40x',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [1.5, -0.5, -2.0, -1.5, 0.5, 0.5, 1.0, -1.0, -2.0, 1.5],
		preamp: -2.0,
		note: 'Делает мониторную подачу ещё ровнее и воздушнее',
		aliases: ['m40x', 'athm40x'],
	},

	// === POPULAR CONSUMER & AUDIOPHILE OVER-EAR / TWS ===
	{
		id: 'samsung-galaxy-buds2-pro',
		brand: 'Samsung',
		model: 'Galaxy Buds2 Pro',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [0.5, -0.5, -1.0, -0.5, 0.0, 0.5, 0.5, -1.0, -2.5, 1.0],
		preamp: -1.5,
		note: 'Убирает лёгкую колкость на 7–8 кГц у близких к Harman наушников',
		aliases: ['buds2 pro', 'buds 2 pro', 'galaxy buds'],
	},
	{
		id: 'nothing-ear-2',
		brand: 'Nothing',
		model: 'Ear (2) / Ear (2024)',
		category: 'tws',
		target: 'Harman In-Ear 2019',
		gains: [0.0, -1.5, -2.5, -1.5, 0.5, 1.0, 1.5, 1.0, -1.5, 1.5],
		preamp: -2.0,
		note: 'Делает бас более точным и сбалансированным',
		aliases: ['nothing ear', 'ear 2', 'ear 2024'],
	},
	{
		id: 'bose-qc-ultra',
		brand: 'Bose',
		model: 'QuietComfort Ultra / QC45',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-1.5, -2.5, -2.5, -1.0, 0.5, 1.0, 1.5, 1.0, -2.5, 1.5],
		preamp: -2.0,
		note: 'Сглаживает ВЧ-пик и делает бас более сдержанным',
		aliases: ['qc45', 'qc ultra', 'bose'],
	},
	{
		id: 'marshall-major-4',
		brand: 'Marshall',
		model: 'Major IV',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [1.0, -2.0, -4.0, -3.5, 0.0, 1.5, 3.0, 2.5, -1.5, 2.0],
		preamp: -3.0,
		note: 'Убирает гулкий мидбас и открывает гитары и вокал',
		aliases: ['major 4', 'major iv', 'маршалл'],
	},
	{
		id: 'jbl-tune-720bt',
		brand: 'JBL',
		model: 'Tune 720BT / 710BT',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [-1.0, -1.5, -1.5, -0.5, 0.5, 0.5, 1.5, 1.5, -1.0, 1.5],
		preamp: -2.0,
		note: 'Лёгкая полировка фирменной кривой JBL Harman',
		aliases: ['720bt', '710bt', 'jbl'],
	},
	{
		id: 'philips-shp9500',
		brand: 'Philips',
		model: 'SHP9500',
		category: 'studio',
		target: 'Harman Over-Ear 2018',
		gains: [7.0, 4.5, 1.0, -1.0, 0.0, 0.0, 0.5, -1.5, -3.5, 0.5],
		preamp: -7.0,
		note: 'Добавляет глубокий бас и смягчает зернистые верхние частоты',
		aliases: ['shp9500', '9500'],
	},
	{
		id: 'koss-porta-pro',
		brand: 'Koss',
		model: 'Porta Pro',
		category: 'over-ear',
		target: 'Harman Over-Ear 2018',
		gains: [4.5, 0.5, -4.0, -4.5, -1.0, 0.5, 2.0, 3.5, 3.0, 3.5],
		preamp: -4.5,
		note: 'Снимает винтажную «теплоту» и раскрывает современную детальность',
		aliases: ['portapro', 'ksc75'],
	},

	// === IEM (CHI-FI & AUDIOPHILE) ===
	{
		id: 'moondrop-chu-2',
		brand: 'Moondrop',
		model: 'Chu II',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [0.5, 0.0, -1.0, -1.0, 0.0, 0.5, 0.5, 0.0, -1.5, 1.0],
		preamp: -1.5,
		note: 'Тонкая шлифовка отличной заводской настройки Chu II',
		aliases: ['chu 2', 'chu ii', 'iem'],
	},
	{
		id: 'moondrop-aria-2',
		brand: 'Moondrop',
		model: 'Aria / Aria 2',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [1.5, 0.5, -1.0, -1.5, 0.0, 0.5, 0.5, -0.5, -1.0, 1.5],
		preamp: -2.0,
		note: 'Добавляет суббаса и чуть больше прозрачности вверху',
		aliases: ['aria', 'aria 2', 'iem'],
	},
	{
		id: 'moondrop-blessing-3',
		brand: 'Moondrop',
		model: 'Blessing 3',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [2.5, 1.5, 0.0, -0.5, 0.0, 0.0, -0.5, -1.0, -1.5, 0.5],
		preamp: -2.5,
		note: 'Придаёт телесности низким частотам без потери кристальной сцены',
		aliases: ['blessing 3', 'b3', 'iem'],
	},
	{
		id: 'truthear-zero-red',
		brand: 'Truthear',
		model: 'x Crinacle ZERO:RED',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [1.5, 0.5, -0.5, -0.5, 0.0, 0.0, 0.5, 1.0, 0.0, 1.5],
		preamp: -1.5,
		note: 'Добавляет чуть больше суббаса и блеска к эталонной ровности',
		aliases: ['zero red', 'crinacle', 'truthear zero', 'iem'],
	},
	{
		id: 'truthear-hexa',
		brand: 'Truthear',
		model: 'Hexa',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [3.0, 2.0, 0.5, -0.5, 0.0, 0.0, 0.5, 0.5, -1.0, 1.0],
		preamp: -3.0,
		note: 'Добавляет драйва в суббасе нейтральным мониторным IEM',
		aliases: ['hexa', 'iem'],
	},
	{
		id: '7hz-salnotes-zero-2',
		brand: '7Hz',
		model: 'Salnotes Zero / Zero:2',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [1.0, 0.0, -1.0, -1.0, 0.0, 0.5, 0.5, 0.5, -1.5, 1.5],
		preamp: -1.5,
		note: 'Убирает лёгкий акцент на 8 кГц и выравнивает верх',
		aliases: ['salnotes', 'zero 2', '7hz zero', 'iem'],
	},
	{
		id: 'kz-zs10-pro',
		brand: 'KZ',
		model: 'ZS10 Pro / ZSN Pro',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [0.0, -1.5, -2.5, -1.5, 1.0, 1.5, 0.5, -2.5, -4.5, -1.0],
		preamp: -2.0,
		note: 'Заметно смягчает резкие арматурные ВЧ и балансирует середину',
		aliases: ['zs10', 'zsn pro', 'kz', 'iem'],
	},
	{
		id: 'tangzu-waner',
		brand: 'Tangzu',
		model: "Wan'er S.G.",
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [1.5, 0.0, -1.5, -1.5, 0.0, 0.0, 0.0, 0.5, 1.0, 2.0],
		preamp: -2.0,
		note: 'Подчищает мидбас и добавляет воздушности тарелкам',
		aliases: ['waner', 'wan er', 'iem'],
	},
	{
		id: 'shure-se215',
		brand: 'Shure',
		model: 'SE215',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [1.0, -1.0, -2.5, -2.0, 0.0, 0.5, 2.5, 4.5, 4.0, 4.5],
		preamp: -4.5,
		note: 'Раскрывает приглушённые высокие частоты сценических мониторов',
		aliases: ['se215', 'shure', 'iem'],
	},
	{
		id: 'simgot-ew200',
		brand: 'Simgot',
		model: 'EW200',
		category: 'in-ear',
		target: 'Harman In-Ear 2019',
		gains: [1.0, 0.0, -0.5, -0.5, 0.0, 0.0, -0.5, -1.5, -2.0, 0.5],
		preamp: -1.5,
		note: 'Чуть убирает яркость в области 4–8 кГц для мягкого вокала',
		aliases: ['ew200', 'simgot', 'iem'],
	},
];

export function getAutoEqPresetById(id: string | null | undefined): AutoEqPreset | undefined {
	if (!id) return undefined;
	return AUTO_EQ_PRESETS.find(p => p.id === id);
}

export function searchAutoEqPresets(
	query: string,
	category: AutoEqCategory | 'all' = 'all'
): AutoEqPreset[] {
	const filteredByCategory =
		category === 'all'
			? [...AUTO_EQ_PRESETS]
			: AUTO_EQ_PRESETS.filter(p => p.category === category);

	const normalized = query.trim().toLowerCase();
	if (!normalized) return filteredByCategory;

	const tokens = normalized.split(/\s+/).filter(Boolean);
	const scored: Array<{ preset: AutoEqPreset; score: number }> = [];

	for (const preset of filteredByCategory) {
		const brandLower = preset.brand.toLowerCase();
		const modelLower = preset.model.toLowerCase();
		const fullName = `${brandLower} ${modelLower}`;
		const aliasesJoined = (preset.aliases ?? []).join(' ').toLowerCase();
		const catLabel = AUTO_EQ_CATEGORY_LABELS[preset.category].toLowerCase();
		const haystack = `${fullName} ${aliasesJoined} ${catLabel} ${preset.note.toLowerCase()}`;

		const allTokensMatch = tokens.every(tok => haystack.includes(tok));
		if (!allTokensMatch) continue;

		let score = 0;
		if (fullName === normalized || modelLower === normalized) score += 100;
		else if (fullName.startsWith(normalized) || modelLower.startsWith(normalized)) score += 70;
		else if (brandLower.startsWith(normalized)) score += 50;
		else if (fullName.includes(normalized)) score += 40;
		else if (aliasesJoined.includes(normalized)) score += 35;
		else score += 20;

		scored.push({ preset, score });
	}

	scored.sort((a, b) => b.score - a.score || a.preset.brand.localeCompare(b.preset.brand));
	return scored.map(item => item.preset);
}
