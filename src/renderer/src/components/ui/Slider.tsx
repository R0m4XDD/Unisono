import React, { forwardRef } from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '../../lib/utils';

const Slider = forwardRef<
	HTMLDivElement,
	React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root>
>(({ className, max = 100, min = 0, step = 1, ...props }, ref) => {
	return (
		<SliderPrimitive.Root
			ref={ref}
			className={cn('relative flex w-full touch-none select-none items-center', className)}
			max={max}
			min={min}
			step={step}
			{...props}
		>
			<SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-full bg-muted">
				<SliderPrimitive.Range className="absolute h-full bg-accent" />
			</SliderPrimitive.Track>
			<SliderPrimitive.Thumb className="block h-5 w-5 rounded-full bg-accent-foreground border-2 border-accent shadow-lg transition-all duration-fast focus-ring hover:scale-110 active:scale-105" />
		</SliderPrimitive.Root>
	);
});

Slider.displayName = 'Slider';

export { Slider };
