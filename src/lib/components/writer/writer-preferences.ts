const ACTION_BAR_KEY = 'schrijver:action-bar:v1';
const ZOOM_KEY = 'schrijver:zoom:v1';
const MIN_ZOOM = 50;
const MAX_ZOOM = 300;
export const DEFAULT_ZOOM = 100;

export function parseActionBar(raw: string | null): boolean {
	return raw === 'false' ? false : true;
}

export function parseZoom(raw: string | null): number {
	const value = raw === null ? NaN : Number(raw);
	return Number.isFinite(value) && value >= MIN_ZOOM && value <= MAX_ZOOM ? value : DEFAULT_ZOOM;
}

/** Harmless preferences use defaults when storage cannot be accessed. Created only on mount. */
export function createWriterPreferences(storage: () => Pick<Storage, 'getItem' | 'setItem'>): {
	read(): { readonly actionBarOpen: boolean; readonly zoom: number };
	setActionBar(open: boolean): void;
	setZoom(value: number): number;
} {
	function read(key: string): string | null {
		try {
			return storage().getItem(key);
		} catch {
			return null;
		}
	}
	function write(key: string, value: string): void {
		try {
			storage().setItem(key, value);
		} catch {
			// Preference failure does not affect the manuscript or the current view choice.
		}
	}
	return {
		read: () => ({
			actionBarOpen: parseActionBar(read(ACTION_BAR_KEY)),
			zoom: parseZoom(read(ZOOM_KEY))
		}),
		setActionBar: (open) => write(ACTION_BAR_KEY, String(open)),
		setZoom(value) {
			const zoom = Number.isFinite(value)
				? Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value))
				: DEFAULT_ZOOM;
			write(ZOOM_KEY, String(zoom));
			return zoom;
		}
	};
}
