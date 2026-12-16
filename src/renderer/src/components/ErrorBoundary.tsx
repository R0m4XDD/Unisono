import React, { ReactNode } from 'react';
import { Button } from '../components/ui/Button';

type ErrorBoundaryProps = {
	children: ReactNode;
};

type ErrorBoundaryState = {
	hasError: boolean;
	error?: Error;
	errorInfo?: React.ErrorInfo;
};

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
	constructor(props: ErrorBoundaryProps) {
		super(props);
		this.state = {
			hasError: false,
		};
	}

	static getDerivedStateFromError(error: Error): ErrorBoundaryState {
		return {
			hasError: true,
			error,
		};
	}

	componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
		console.error('Error caught by ErrorBoundary:', error, errorInfo);
	}

	override render(): ReactNode {
		if (this.state.hasError) {
			return (
				<div className="min-h-screen flex items-center justify-center p-6 bg-border/20">
					<div className="text-center">
						<h2 className="text-2xl font-bold text-foreground mb-4">Something went wrong</h2>
						{import.meta.env.DEV && this.state.error && (
							<div className="text-left mb-4 p-4 bg-danger/20 rounded text-danger-foreground">
								<strong>{this.state.error.message}</strong>
								<pre className="text-xs mt-2 whitespace-pre-wrap">{this.state.error.stack}</pre>
							</div>
						)}
						<p className="text-muted-foreground">Please try again or refresh the page.</p>
						<Button variant="primary" onClick={() => window.location.reload()}>
							Reload
						</Button>
					</div>
				</div>
			);
		}
		return this.props.children;
	}
}

export { ErrorBoundary };
export default ErrorBoundary;
