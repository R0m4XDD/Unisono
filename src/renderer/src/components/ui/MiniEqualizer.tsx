import React from 'react';
import { cn } from '../../lib/utils';

export function MiniEqualizer({
	playing = true,
	className,
}: {
	playing?: boolean;
	className?: string;
}) {
	return (
		<span className={cn('unisono-eq', !playing && 'is-paused', className)} aria-hidden="true">
			<span />
			<span />
			<span />
		</span>
	);
}
