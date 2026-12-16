import React from 'react';
import { useTheme } from '../../lib/theme';
import { Button } from './Button';
import {
	ContextMenu,
	ContextMenuTrigger,
	ContextMenuContent,
	ContextMenuRadioItem,
	ContextMenuRadioGroup,
} from './ContextMenu';

const CYCLE: Array<'dark' | 'light' | 'system'> = ['dark', 'light', 'system'];

export function ThemeToggle() {
	const { theme, resolvedTheme, setTheme } = useTheme();

	const nextTheme = () => {
		const next = CYCLE[(CYCLE.indexOf(theme) + 1) % CYCLE.length];
		setTheme(next);
	};

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<Button
					variant="ghost"
					size="icon"
					aria-label="Theme"
					onClick={nextTheme}
					title={`Theme: ${theme}`}
				>
					{resolvedTheme === 'dark' ? (
						<svg
							className="h-5 w-5"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
						>
							<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
						</svg>
					) : (
						<svg
							className="h-5 w-5"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
						>
							<circle cx="12" cy="12" r="5" />
							<path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
						</svg>
					)}
				</Button>
			</ContextMenuTrigger>
			<ContextMenuContent align="end" sideOffset={5}>
				<ContextMenuRadioGroup
					value={theme}
					onValueChange={v => setTheme(v as 'dark' | 'light' | 'system')}
				>
					<ContextMenuRadioItem value="dark">Dark</ContextMenuRadioItem>
					<ContextMenuRadioItem value="light">Light</ContextMenuRadioItem>
					<ContextMenuRadioItem value="system">System</ContextMenuRadioItem>
				</ContextMenuRadioGroup>
			</ContextMenuContent>
		</ContextMenu>
	);
}

export function ThemeToggleButton() {
	const { theme, setTheme } = useTheme();

	const themeOptions: Array<{
		value: 'dark' | 'light' | 'system';
		label: string;
		icon: React.ReactNode;
	}> = [
		{
			value: 'dark',
			label: 'Dark',
			icon: (
				<svg
					className="h-4 w-4"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
				>
					<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
				</svg>
			),
		},
		{
			value: 'light',
			label: 'Light',
			icon: (
				<svg
					className="h-4 w-4"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
				>
					<circle cx="12" cy="12" r="5" />
					<path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
				</svg>
			),
		},
		{
			value: 'system',
			label: 'System',
			icon: (
				<svg
					className="h-4 w-4"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
				>
					<rect x="2" y="3" width="20" height="14" rx="2" />
					<path d="M8 21h8M12 17v4" />
				</svg>
			),
		},
	];

	const currentOption = themeOptions.find(o => o.value === theme) || themeOptions[0];
	const nextTheme = () => {
		const next = CYCLE[(CYCLE.indexOf(theme) + 1) % CYCLE.length];
		setTheme(next);
	};

	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<Button variant="ghost" size="sm" className="gap-1" aria-label="Theme" onClick={nextTheme}>
					{currentOption.icon}
					<span className="hidden sm:inline">{currentOption.label}</span>
				</Button>
			</ContextMenuTrigger>
			<ContextMenuContent align="end" sideOffset={5}>
				<ContextMenuRadioGroup
					value={theme}
					onValueChange={v => setTheme(v as 'dark' | 'light' | 'system')}
				>
					{themeOptions.map(option => (
						<ContextMenuRadioItem key={option.value} value={option.value}>
							{option.label}
						</ContextMenuRadioItem>
					))}
				</ContextMenuRadioGroup>
			</ContextMenuContent>
		</ContextMenu>
	);
}
