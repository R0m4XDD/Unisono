import React, { forwardRef } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
	[
		'inline-flex items-center justify-center gap-2',
		'font-medium',
		'transition-colors duration-fast',
		'focus-ring',
		'disabled:opacity-50 disabled:pointer-events-none',
		'select-none',
	],
	{
		variants: {
			variant: {
				primary: [
					'bg-accent text-accent-foreground',
					'hover:bg-accent-hover',
					'active:bg-accent-hover',
				],
				secondary: [
					'bg-muted text-foreground',
					'hover:bg-muted/80',
					'active:bg-muted/80',
					'border border-border',
				],
				ghost: ['bg-transparent text-foreground', 'hover:bg-muted', 'active:bg-muted'],
				danger: [
					'bg-danger text-danger-foreground',
					'hover:bg-danger-hover',
					'active:bg-danger-hover',
				],
			},
			size: {
				sm: 'h-8 px-3 text-xs rounded-md',
				md: 'h-10 px-4 text-sm rounded-md',
				lg: 'h-12 px-6 text-base rounded-lg',
				icon: 'h-10 w-10 rounded-md',
			},
		},
		defaultVariants: {
			variant: 'primary',
			size: 'md',
		},
	}
);

export interface ButtonProps
	extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
	loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
	({ className, variant, size, loading, disabled, children, ...props }, ref) => {
		return (
			<button
				ref={ref}
				className={cn(buttonVariants({ variant, size, className }))}
				disabled={disabled || loading}
				aria-busy={loading}
				{...props}
			>
				{loading && (
					<svg
						className="animate-spin h-4 w-4"
						xmlns="http://www.w3.org/2000/svg"
						fill="none"
						viewBox="0 0 24 24"
						aria-hidden="true"
					>
						<circle
							className="opacity-25"
							cx="12"
							cy="12"
							r="10"
							stroke="currentColor"
							strokeWidth="4"
						/>
						<path
							className="opacity-75"
							fill="currentColor"
							d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
						/>
					</svg>
				)}
				{children}
			</button>
		);
	}
);

Button.displayName = 'Button';
