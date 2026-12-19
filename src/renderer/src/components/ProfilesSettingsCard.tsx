import React, { useState } from 'react';
import {
	SlidersHorizontal,
	Gamepad2,
	Moon,
	Briefcase,
	Headphones,
	Sparkles,
	Plus,
	Trash2,
	RefreshCw,
	Check,
} from 'lucide-react';
import { useProfilesStore, BUILTIN_PROFILES, type ProfileIconId } from '../store/profilesStore';
import { cn } from '../lib/utils';

function ProfileIcon({
	icon,
	size = 15,
}: {
	icon: ProfileIconId;
	size?: number;
}): React.ReactElement {
	switch (icon) {
		case 'gamepad':
			return <Gamepad2 size={size} />;
		case 'moon':
			return <Moon size={size} />;
		case 'briefcase':
			return <Briefcase size={size} />;
		case 'headphones':
			return <Headphones size={size} />;
		default:
			return <Sparkles size={size} />;
	}
}

export function ProfilesSettingsCard(): React.ReactElement {
	const customProfiles = useProfilesStore(s => s.customProfiles);
	const activeProfileId = useProfilesStore(s => s.activeProfileId);
	const applyProfile = useProfilesStore(s => s.applyProfile);
	const saveCurrentAsProfile = useProfilesStore(s => s.saveCurrentAsProfile);
	const updateCustomProfileFromCurrent = useProfilesStore(s => s.updateCustomProfileFromCurrent);
	const deleteCustomProfile = useProfilesStore(s => s.deleteCustomProfile);

	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [notice, setNotice] = useState<string | null>(null);

	const allProfiles = [...BUILTIN_PROFILES, ...customProfiles];

	const showNotice = (msg: string): void => {
		setNotice(msg);
		window.setTimeout(() => setNotice(prev => (prev === msg ? null : prev)), 2500);
	};

	const handleCreate = (e: React.FormEvent): void => {
		e.preventDefault();
		if (!name.trim()) return;
		const created = saveCurrentAsProfile(name.trim(), description.trim() || undefined);
		if (created) {
			setName('');
			setDescription('');
			showNotice(`Профиль «${created.name}» сохранён`);
		}
	};

	return (
		<div className="space-y-4">
			<div className="flex items-center justify-between gap-2 flex-wrap">
				<div className="flex items-center gap-2">
					<SlidersHorizontal size={18} className="text-accent" />
					<div>
						<h2 className="text-sm font-semibold text-foreground">Профили настроек</h2>
						<p className="text-xs text-foreground/70">
							Мгновенное переключение темы, эквалайзера, DSP, режима производительности и громкости
						</p>
					</div>
				</div>
				{notice && <span className="text-xs text-emerald-400 font-medium">{notice}</span>}
			</div>

			<div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
				{allProfiles.map(profile => {
					const isActive = profile.id === activeProfileId;
					const volumeLabel =
						typeof profile.snapshot.volume === 'number'
							? `Громк. ${Math.round(profile.snapshot.volume * 100)}%`
							: 'Громк. текущая';
					return (
						<div
							key={profile.id}
							className={cn(
								'p-3 rounded-xl border transition-all flex items-start justify-between gap-2.5',
								isActive
									? 'bg-accent/15 border-accent/50 shadow-sm'
									: 'bg-background/70 border-border/70 hover:border-accent/35'
							)}
						>
							<button
								type="button"
								onClick={() => {
									applyProfile(profile.id);
									showNotice(`Применён профиль «${profile.name}»`);
								}}
								className="flex-1 min-w-0 flex items-start gap-2.5 text-left"
							>
								<div className="w-8 h-8 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0 mt-0.5">
									<ProfileIcon icon={profile.icon} size={15} />
								</div>
								<div className="min-w-0">
									<div className="flex items-center gap-1.5">
										<span className="text-xs font-semibold text-foreground truncate">
											{profile.name}
										</span>
										{isActive && <Check size={12} className="text-accent shrink-0" />}
									</div>
									<p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
										{profile.description}
									</p>
									<p className="text-[10px] text-foreground/55 mt-1 font-mono">
										{volumeLabel}
										{profile.snapshot.manualEcoMode ? ' • Макс. произв.' : ''}
										{profile.snapshot.eq.enabled ? ' • EQ' : ''}
									</p>
								</div>
							</button>

							{!profile.isBuiltIn && (
								<div className="flex flex-col gap-1 shrink-0">
									<button
										type="button"
										onClick={() => {
											updateCustomProfileFromCurrent(profile.id);
											showNotice(`Профиль «${profile.name}» обновлён`);
										}}
										className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
										title="Перезаписать текущими настройками"
									>
										<RefreshCw size={12} />
									</button>
									<button
										type="button"
										onClick={() => {
											deleteCustomProfile(profile.id);
											showNotice(`Профиль «${profile.name}» удалён`);
										}}
										className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-400 hover:bg-rose-500/15 transition-colors"
										title="Удалить профиль"
									>
										<Trash2 size={12} />
									</button>
								</div>
							)}
						</div>
					);
				})}
			</div>

			<form
				onSubmit={handleCreate}
				className="p-3 rounded-xl bg-background/75 border border-border/70 flex flex-wrap items-center gap-2"
			>
				<input
					type="text"
					value={name}
					onChange={e => setName(e.target.value)}
					placeholder="Название нового профиля (например: Стрим)..."
					className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-card/85 border border-border/80 text-xs text-foreground focus:outline-none focus:border-accent"
				/>
				<input
					type="text"
					value={description}
					onChange={e => setDescription(e.target.value)}
					placeholder="Краткое описание (необязательно)"
					className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-card/85 border border-border/80 text-xs text-foreground focus:outline-none focus:border-accent"
				/>
				<button
					type="submit"
					disabled={!name.trim()}
					className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:opacity-90 disabled:opacity-45 transition-opacity shrink-0"
				>
					<Plus size={13} />
					<span>Сохранить текущее</span>
				</button>
			</form>
		</div>
	);
}
