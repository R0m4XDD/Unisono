import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

export type ThemeMode = 'dark' | 'light' | 'system';

interface ThemeContextValue {
	theme: ThemeMode;
	resolvedTheme: 'dark' | 'light';
	setTheme: (theme: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
	const [theme, setThemeState] = useState<ThemeMode>(() => {
		if (typeof window !== 'undefined') {
			return (localStorage.getItem('theme') as ThemeMode) || 'dark';
		}
		return 'dark';
	});

	const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('dark');

	const updateResolvedTheme = useCallback((newTheme: ThemeMode) => {
		if (newTheme === 'system') {
			const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
			setResolvedTheme(isDark ? 'dark' : 'light');
		} else {
			setResolvedTheme(newTheme);
		}
	}, []);

	useEffect(() => {
		updateResolvedTheme(theme);
		localStorage.setItem('theme', theme);
		document.documentElement.setAttribute('data-theme', resolvedTheme);
	}, [theme, resolvedTheme, updateResolvedTheme]);

	useEffect(() => {
		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const handleChange = (e: MediaQueryListEvent) => {
			if (theme === 'system') {
				const newResolved = e.matches ? 'dark' : 'light';
				setResolvedTheme(newResolved);
				document.documentElement.setAttribute('data-theme', newResolved);
			}
		};

		mediaQuery.addEventListener('change', handleChange);
		return () => mediaQuery.removeEventListener('change', handleChange);
	}, [theme]);

	const setTheme = useCallback((newTheme: ThemeMode) => {
		setThemeState(newTheme);
	}, []);

	return (
		<ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
			{children}
		</ThemeContext.Provider>
	);
}

export function useTheme() {
	const context = useContext(ThemeContext);
	if (!context) {
		throw new Error('useTheme must be used within a ThemeProvider');
	}
	return context;
}
