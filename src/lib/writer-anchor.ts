// Saved anchors are historical. Resolve them against the current text before using live offsets.
export interface TextSelector {
	readonly from: number;
	readonly to: number;
	readonly quote: string;
	readonly prefix?: string;
	readonly suffix?: string;
}

export function resolveTextSelector(
	selector: TextSelector,
	document: string,
	searchRadius = 250
): { readonly from: number; readonly to: number } | undefined {
	if (
		selector.from >= 0 &&
		selector.to > selector.from &&
		selector.to <= document.length &&
		document.slice(selector.from, selector.to) === selector.quote
	) {
		return { from: selector.from, to: selector.to };
	}

	if (!selector.quote || selector.from < 0 || selector.to <= selector.from) {
		return undefined;
	}

	const quoteLen = selector.quote.length;
	const searchStart = Math.max(0, selector.from - searchRadius);
	const searchEnd = Math.min(document.length, selector.to + searchRadius);

	if (searchStart >= searchEnd) {
		return undefined;
	}

	const windowText = document.slice(searchStart, searchEnd);
	let bestPos: number | undefined;
	let bestScore = -1;
	let index = windowText.indexOf(selector.quote);

	while (index !== -1) {
		const absolutePos = searchStart + index;
		let score = 100 - (Math.abs(absolutePos - selector.from) / searchRadius) * 50;

		if (selector.prefix) {
			const actualPrefix = document.slice(
				Math.max(0, absolutePos - selector.prefix.length),
				absolutePos
			);
			if (actualPrefix === selector.prefix) {
				score += 50;
			} else if (actualPrefix.endsWith(selector.prefix.slice(-10))) {
				score += 25;
			}
		}

		if (selector.suffix) {
			const actualSuffix = document.slice(
				absolutePos + quoteLen,
				absolutePos + quoteLen + selector.suffix.length
			);
			if (actualSuffix === selector.suffix) {
				score += 50;
			} else if (actualSuffix.startsWith(selector.suffix.slice(0, 10))) {
				score += 25;
			}
		}

		if (score > bestScore) {
			bestScore = score;
			bestPos = absolutePos;
		}

		index = windowText.indexOf(selector.quote, index + 1);
	}

	return bestPos !== undefined ? { from: bestPos, to: bestPos + quoteLen } : undefined;
}
