import React, { useState } from 'react';
import { Button } from '../components/ui/Button';
import { Slider } from '../components/ui/Slider';
import {
	Dialog,
	DialogTrigger,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
	DialogAction,
} from '../components/ui/Dialog';
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '../components/ui/Tooltip';
import {
	ContextMenu,
	ContextMenuTrigger,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuLabel,
} from '../components/ui/ContextMenu';
import { ThemeToggle, ThemeToggleButton } from '../components/ui/ThemeToggle';

const colorTokens = [
	{ name: 'Background', token: '--background', fg: '--foreground' },
	{ name: 'Foreground', token: '--foreground', fg: '--background' },
	{ name: 'Muted', token: '--muted', fg: '--muted-foreground' },
	{ name: 'Muted Foreground', token: '--muted-foreground', fg: '--muted' },
	{ name: 'Border', token: '--border', fg: '--background' },
	{ name: 'Card', token: '--card', fg: '--card-foreground' },
	{ name: 'Popover', token: '--popover', fg: '--popover-foreground' },
	{ name: 'Accent', token: '--accent', fg: '--accent-foreground' },
	{ name: 'Accent Hover', token: '--accent-hover', fg: '--accent-foreground' },
	{ name: 'Danger', token: '--danger', fg: '--danger-foreground' },
	{ name: 'Success', token: '--success', fg: '--success-foreground' },
	{ name: 'Warning', token: '--warning', fg: '--warning-foreground' },
];

const fontSizes = [
	{ name: 'xs', className: 'text-xs' },
	{ name: 'sm', className: 'text-sm' },
	{ name: 'base', className: 'text-base' },
	{ name: 'lg', className: 'text-lg' },
	{ name: 'xl', className: 'text-xl' },
	{ name: '2xl', className: 'text-2xl' },
	{ name: '3xl', className: 'text-3xl' },
	{ name: '4xl', className: 'text-4xl' },
	{ name: '5xl', className: 'text-5xl' },
];

const fontWeights = [
	{ name: 'Normal', className: 'font-normal' },
	{ name: 'Medium', className: 'font-medium' },
	{ name: 'Semibold', className: 'font-semibold' },
	{ name: 'Bold', className: 'font-bold' },
];

const buttonVariants = ['primary', 'secondary', 'ghost', 'danger'] as const;
const buttonSizes = ['sm', 'md', 'lg', 'icon'] as const;

export function ShowcasePage() {
	const [sliderValue, setSliderValue] = useState(50);
	const [dialogOpen, setDialogOpen] = useState(false);

	return (
		<TooltipProvider>
			<div className="max-w-4xl mx-auto space-y-12 p-6">
				{/* Header */}
				<section>
					<h1 className="text-4xl font-bold text-foreground mb-2">Design System Showcase</h1>
					<p className="text-muted-foreground">All components and tokens in one place</p>
				</section>

				{/* Theme Toggle */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Theme Toggle</h2>
					<div className="flex items-center gap-4">
						<ThemeToggle />
						<ThemeToggleButton />
					</div>
				</section>

				{/* Colors */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Color Tokens</h2>
					<div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
						{colorTokens.map(color => (
							<div key={color.name} className="rounded-lg border border-border overflow-hidden">
								<div
									className="h-20"
									style={{
										backgroundColor: `rgb(var(${color.token}))`,
										color: `rgb(var(${color.fg}))`,
									}}
								/>
								<div className="p-3">
									<p className="font-medium text-sm text-foreground">{color.name}</p>
									<p className="text-xs text-muted-foreground font-mono">{color.token}</p>
								</div>
							</div>
						))}
					</div>
				</section>

				{/* Typography */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Typography</h2>
					<div className="space-y-8">
						<div>
							<h3 className="text-lg font-medium text-foreground mb-4">Font Sizes</h3>
							<div className="space-y-3">
								{fontSizes.map(size => (
									<p key={size.name} className={size.className}>
										<span className="font-mono text-muted-foreground mr-3">{size.className}</span>
										The quick brown fox jumps over the lazy dog
									</p>
								))}
							</div>
						</div>
						<div>
							<h3 className="text-lg font-medium text-foreground mb-4">Font Weights</h3>
							<div className="flex flex-wrap gap-6">
								{fontWeights.map(weight => (
									<p key={weight.name} className={weight.className}>
										<span className="font-mono text-muted-foreground mr-2">{weight.className}</span>
										The quick brown fox
									</p>
								))}
							</div>
						</div>
						<div>
							<h3 className="text-lg font-medium text-foreground mb-4">Font Families</h3>
							<div className="space-y-2">
								<p className="font-sans">
									<span className="font-mono text-muted-foreground mr-2">font-sans</span>
									The quick brown fox jumps over the lazy dog (Inter)
								</p>
								<p className="font-mono">
									<span className="font-mono text-muted-foreground mr-2">font-mono</span>
									The quick brown fox jumps over the lazy dog (JetBrains Mono)
								</p>
							</div>
						</div>
					</div>
				</section>

				{/* Buttons */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Buttons</h2>
					<div className="space-y-8">
						<div>
							<h3 className="text-lg font-medium text-foreground mb-4">Variants (md size)</h3>
							<div className="flex flex-wrap items-center gap-4">
								{buttonVariants.map(variant => (
									<Button key={variant} variant={variant}>
										{variant.charAt(0).toUpperCase() + variant.slice(1)}
									</Button>
								))}
							</div>
						</div>
						<div>
							<h3 className="text-lg font-medium text-foreground mb-4">Sizes (primary variant)</h3>
							<div className="flex flex-wrap items-center gap-4">
								{buttonSizes.map(size => (
									<Button key={size} size={size}>
										{size === 'icon' ? (
											<svg
												className="h-4 w-4"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												strokeWidth="2"
											>
												<path d="M5 12h14M12 5l7 7-7 7" />
											</svg>
										) : (
											size
										)}
									</Button>
								))}
							</div>
						</div>
						<div>
							<h3 className="text-lg font-medium text-foreground mb-4">States</h3>
							<div className="flex flex-wrap items-center gap-4">
								<Button variant="primary">Default</Button>
								<Button variant="primary" disabled>
									Disabled
								</Button>
								<Button variant="primary" loading>
									Loading
								</Button>
							</div>
						</div>
					</div>
				</section>

				{/* Slider */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Slider</h2>
					<div className="space-y-4 max-w-md">
						<div className="flex items-center gap-4">
							<span className="text-sm text-muted-foreground w-16">Volume</span>
							<Slider
								value={[sliderValue]}
								onValueChange={([value]) => setSliderValue(value)}
								max={100}
								min={0}
								step={1}
								aria-label="Volume"
							/>
							<span className="text-sm font-mono text-foreground w-12 text-right">
								{sliderValue}%
							</span>
						</div>
						<div className="flex items-center gap-4">
							<span className="text-sm text-muted-foreground w-16">Progress</span>
							<Slider value={[37]} max={100} min={0} step={1} aria-label="Playback progress" />
							<span className="text-sm font-mono text-foreground w-12 text-right">37%</span>
						</div>
						<div className="flex items-center gap-4">
							<span className="text-sm text-muted-foreground w-16">Disabled</span>
							<Slider
								value={[50]}
								max={100}
								min={0}
								step={1}
								disabled
								aria-label="Disabled slider"
							/>
							<span className="text-sm font-mono text-foreground w-12 text-right">50%</span>
						</div>
					</div>
				</section>

				{/* Dialog */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Dialog</h2>
					<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
						<DialogTrigger asChild>
							<Button variant="primary">Open Dialog</Button>
						</DialogTrigger>
						<DialogContent>
							<DialogHeader>
								<DialogTitle>Confirm Action</DialogTitle>
								<DialogDescription>
									Are you sure you want to proceed? This action cannot be undone.
								</DialogDescription>
							</DialogHeader>
							<DialogFooter>
								<DialogAction variant="ghost" onClick={() => setDialogOpen(false)}>
									Cancel
								</DialogAction>
								<DialogAction variant="danger" onClick={() => setDialogOpen(false)}>
									Confirm
								</DialogAction>
							</DialogFooter>
						</DialogContent>
					</Dialog>
				</section>

				{/* Tooltip */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Tooltip</h2>
					<div className="flex flex-wrap items-center gap-4">
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="secondary">Hover me</Button>
							</TooltipTrigger>
							<TooltipContent side="top">Tooltip on top</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="secondary">Hover me</Button>
							</TooltipTrigger>
							<TooltipContent side="bottom">Tooltip on bottom</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="secondary">Hover me</Button>
							</TooltipTrigger>
							<TooltipContent side="left">Tooltip on left</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="secondary">Hover me</Button>
							</TooltipTrigger>
							<TooltipContent side="right">Tooltip on right</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="secondary">Focus me</Button>
							</TooltipTrigger>
							<TooltipContent>Also works on focus</TooltipContent>
						</Tooltip>
					</div>
				</section>

				{/* Context Menu */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Context Menu</h2>
					<ContextMenu>
						<ContextMenuTrigger asChild>
							<div className="rounded-lg border border-border bg-card p-8 text-center cursor-pointer hover:bg-muted/50 transition-colors">
								<p className="text-foreground">Right-click here</p>
								<p className="text-sm text-muted-foreground mt-1">
									Or right-click anywhere in this area
								</p>
							</div>
						</ContextMenuTrigger>
						<ContextMenuContent>
							<ContextMenuLabel>Actions</ContextMenuLabel>
							<ContextMenuItem inset>Edit</ContextMenuItem>
							<ContextMenuItem inset>Duplicate</ContextMenuItem>
							<ContextMenuSeparator />
							<ContextMenuLabel>Options</ContextMenuLabel>
							<ContextMenuItem inset>Copy</ContextMenuItem>
							<ContextMenuItem inset>Paste</ContextMenuItem>
							<ContextMenuSeparator />
							<ContextMenuItem inset className="text-danger">
								Delete
							</ContextMenuItem>
						</ContextMenuContent>
					</ContextMenu>
				</section>

				{/* Spacing & Radius */}
				<section>
					<h2 className="text-xl font-semibold text-foreground mb-4">Spacing & Radius</h2>
					<div className="grid grid-cols-2 md:grid-cols-4 gap-6">
						<div className="space-y-2">
							<h3 className="text-sm font-medium text-muted-foreground">Spacing Scale</h3>
							<div className="space-y-2">
								{[
									{ name: 'space-1', value: 'var(--space-1)' },
									{ name: 'space-2', value: 'var(--space-2)' },
									{ name: 'space-3', value: 'var(--space-3)' },
									{ name: 'space-4', value: 'var(--space-4)' },
									{ name: 'space-6', value: 'var(--space-6)' },
									{ name: 'space-8', value: 'var(--space-8)' },
								].map(s => (
									<div key={s.name} className="flex items-center gap-2">
										<div className="h-4 bg-muted rounded" style={{ width: s.value }} />
										<span className="text-xs font-mono text-muted-foreground">{s.name}</span>
									</div>
								))}
							</div>
						</div>
						<div className="space-y-2">
							<h3 className="text-sm font-medium text-muted-foreground">Border Radius</h3>
							<div className="space-y-2">
								{[
									{ name: 'sm', value: 'var(--radius-sm)' },
									{ name: 'md', value: 'var(--radius-md)' },
									{ name: 'lg', value: 'var(--radius-lg)' },
									{ name: 'xl', value: 'var(--radius-xl)' },
									{ name: 'full', value: 'var(--radius-full)' },
								].map(r => (
									<div key={r.name} className="flex items-center gap-2">
										<div className="h-8 w-8 bg-muted" style={{ borderRadius: r.value }} />
										<span className="text-xs font-mono text-muted-foreground">
											rounded-{r.name}
										</span>
									</div>
								))}
							</div>
						</div>
						<div className="space-y-2">
							<h3 className="text-sm font-medium text-muted-foreground">Shadows</h3>
							<div className="space-y-2">
								{[
									{ name: 'sm', value: 'var(--shadow-sm)' },
									{ name: 'md', value: 'var(--shadow-md)' },
									{ name: 'lg', value: 'var(--shadow-lg)' },
									{ name: 'xl', value: 'var(--shadow-xl)' },
									{ name: '2xl', value: 'var(--shadow-2xl)' },
								].map(s => (
									<div key={s.name} className="flex items-center gap-2">
										<div
											className="h-8 w-16 bg-card border border-border"
											style={{ boxShadow: s.value }}
										/>
										<span className="text-xs font-mono text-muted-foreground">shadow-{s.name}</span>
									</div>
								))}
							</div>
						</div>
						<div className="space-y-2">
							<h3 className="text-sm font-medium text-muted-foreground">Transitions</h3>
							<div className="space-y-2">
								{[
									{ name: 'fast', value: 'var(--duration-fast)' },
									{ name: 'normal', value: 'var(--duration-normal)' },
									{ name: 'slow', value: 'var(--duration-slow)' },
								].map(t => (
									<div key={t.name} className="flex items-center gap-2">
										<div
											className="h-4 w-12 bg-muted rounded"
											style={{ transitionDuration: t.value }}
										/>
										<span className="text-xs font-mono text-muted-foreground">
											duration-{t.name}
										</span>
									</div>
								))}
							</div>
						</div>
					</div>
				</section>
			</div>
		</TooltipProvider>
	);
}
