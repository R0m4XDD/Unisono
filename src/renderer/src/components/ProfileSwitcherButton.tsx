import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
	SlidersHorizontal,
	Gamepad2,
	Moon,
	Briefcase,
	Headphones,
	Sparkles,
	Check,
	Plus,
	ChevronDown,
} from 'lucide-react';
import { useProfilesStore, BUILTIN_PROFILES, type ProfileIconId } from '../store/profilesStore';
import { cn } from '../lib/utils';

function ProfileIcon({
	icon,
	size = 13,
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

export function ProfileSwitcherButton(): React.ReactElement {
	const [open, setOpen] = useState(false);
	const [creating, setCreating] = useState(false);
	const [newName, setNewName] = useState('');
	const [menuPos, setMenuPos] = useState<{ top: number; right: number }>({ top: 44, right: 12 });

	const wrapRef = useRef<HTMLDivElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);

	const customProfiles = useProfilesStore(s => s.customProfiles);
	const activeProfileId = useProfilesStore(s => s.activeProfileId);
	const applyProfile = useProfilesStore(s => s.applyProfile);
	const saveCurrentAsProfile = useProfilesStore(s => s.saveCurrentAsProfile);

	const allProfiles = [...BUILTIN_PROFILES, ...customProfiles];
	const activeProfile = allProfiles.find(p => p.id === activeProfileId) ?? null;

	const updatePosition = useCallback((): void => {
		const rect = wrapRef.current?.getBoundingClientRect();
		if (!rect) return;
		setMenuPos({
			top: Math.round(rect.bottom + 6),
			right: Math.max(8, Math.round(window.innerWidth - rect.right)),
		});
	}, []);

	useEffect(() => {
		if (!open) return;
		updatePosition();

		const onOutside = (e: MouseEvent): void => {
			const target = e.target as Node;
			const insideWrap = wrapRef.current?.contains(target) ?? false;
			const insideMenu = menuRef.current?.contains(target) ?? false;
			if (!insideWrap && !insideMenu) {
				setOpen(false);
				setCreating(false);
			}
		};
		const onKey = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				setOpen(false);
				setCreating(false);
			}
		};

		document.addEventListener('mousedown', onOutside);
		window.addEventListener('keydown', onKey);
		window.addEventListener('resize', updatePosition);
		return () => {
			document.removeEventListener('mousedown', onOutside);
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('resize', updatePosition);
		};
	}, [open, updatePosition]);

	const handleToggle = (): void => {
		setOpen(prev => {
			if (!prev) updatePosition();
			else setCreating(false);
			return !prev;
		});
	};

	const handleQuickSave = (e: React.FormEvent): void => {
		e.preventDefault();
		if (!newName.trim()) return;
		saveCurrentAsProfile(newName.trim());
		setNewName('');
		setCreating(false);
	};

	return (
		<div ref={wrapRef} className="relative flex items-center">
			<button
				type="button"
				onClick={handleToggle}
				className={cn(
					'hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors border',
					open || activeProfile
						? 'bg-accent/15 border-accent/35 text-foreground hover:bg-accent/25'
						: 'bg-muted/40 border-transparent text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
				)}
				title="Профили настроек Unisono"
			>
				{activeProfile ? (
					<ProfileIcon icon={activeProfile.icon} size={12} />
				) : (
					<SlidersHorizontal size={12} />
				)}
				<span className="max-w-[96px] truncate">{activeProfile?.name || 'Профили'}</span>
				<ChevronDown size={11} className={cn('transition-transform', open && 'rotate-180')} />
			</button>

			{open &&
				typeof document !== 'undefined' &&
				createPortal(
					<div
						ref={menuRef}
						style={{ top: menuPos.top, right: menuPos.right }}
						className="fixed w-64 rounded-2xl border border-white/15 bg-card/95 backdrop-blur-2xl shadow-2xl p-2 z-[9999] text-foreground [-webkit-app-region:no-drag]"
					>
						<div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
							Профили настроек
						</div>
						<div className="space-y-0.5 max-h-64 overflow-y-auto mt-1">
							{allProfiles.map(profile => {
								const isActive = profile.id === activeProfileId;
								return (
									<button
										key={profile.id}
										type="button"
										onClick={() => {
											applyProfile(profile.id);
											setOpen(false);
										}}
										className={cn(
											'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors',
											isActive
												? 'bg-accent/20 text-foreground'
												: 'hover:bg-white/10 text-foreground/85'
										)}
									>
										<span className="w-6 h-6 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0">
											<ProfileIcon icon={profile.icon} size={13} />
										</span>
										<div className="flex-1 min-w-0">
											<p className="text-xs font-medium truncate">{profile.name}</p>
											<p className="text-[10px] text-muted-foreground truncate">
												{profile.description}
											</p>
										</div>
										{isActive && <Check size={13} className="text-accent shrink-0" />}
									</button>
								);
							})}
						</div>

						<div className="mt-2 pt-2 border-t border-white/10">
							{creating ? (
								<form onSubmit={handleQuickSave} className="flex items-center gap-1.5">
									<input
										type="text"
										value={newName}
										onChange={e => setNewName(e.target.value)}
										placeholder="Название профиля..."
										autoFocus
										className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-background/85 border border-border/80 text-xs text-foreground focus:outline-none focus:border-accent"
									/>
									<button
										type="submit"
										disabled={!newName.trim()}
										className="px-2.5 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium disabled:opacity-45"
									>
										OK
									</button>
								</form>
							) : (
								<button
									type="button"
									onClick={() => setCreating(true)}
									className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-accent font-medium transition-colors"
								>
									<Plus size={13} />
									<span>Сохранить текущий как профиль</span>
								</button>
							)}
						</div>
					</div>,
					document.body
				)}
		</div>
	);
}
