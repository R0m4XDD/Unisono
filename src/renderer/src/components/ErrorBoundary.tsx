import React, { ReactNode } from 'react';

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

	componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
		console.error('Error caught by ErrorBoundary:', error, errorInfo);
	}

	render() {
		if (this.state.hasError) {
			return (
				<div className="min-h-screen flex items-center justify-center p-6 bg-border/20">
					<div className="text-center">
						<h2 className="text-2xl font-bold text-foreground mb-4">Something went wrong</h2>
						<p className="text-muted-foreground">Please try again or refresh the page.</p>
						<button onClick={() => window.location.reload()} className="mt-4 btn btn-primary">
							Reload
						</button>
					</div>
				</div>
			);
		}
		return this.props.children;
	}
}

export { ErrorBoundary };
export default ErrorBoundary;
