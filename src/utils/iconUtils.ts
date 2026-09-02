import { App, getIcon } from 'obsidian';

/**
 * Common emoji shortcode mappings for fast, zero-dependency resolution.
 */
const COMMON_EMOJIS: Record<string, string> = {
	smile: '😄',
	grin: '😁',
	joy: '😂',
	smiley: '😃',
	heart: '❤️',
	sparkles: '✨',
	star: '⭐',
	star2: '🌟',
	fire: '🔥',
	rocket: '🚀',
	tada: '🎉',
	check: '✅',
	x: '❌',
	warning: '⚠️',
	bulb: '💡',
	info: 'ℹ️',
	question: '❓',
	exclamation: '❗',
	note: '📝',
	pencil: '✏️',
	book: '📖',
	bookmark: '🔖',
	pin: '📌',
	bell: '🔔',
	clock: '⏰',
	calendar: '📅',
	folder: '📁',
	file: '📄',
	link: '🔗',
	lock: '🔒',
	unlock: '🔓',
	key: '🔑',
	search: '🔍',
	gear: '⚙️',
	wrench: '🔧',
	hammer: '🔨',
	thumbsup: '👍',
	thumbsdown: '👎',
	clap: '👏',
	wave: '👋',
	eyes: '👀',
	brain: '🧠',
	zap: '⚡',
	boom: '💥',
	target: '🎯',
	gem: '💎',
};

/**
 * Resolves and renders icon shortcodes (`:shortcode:`) within the given HTML container.
 *
 * Checks for:
 * 1. Third-party Icon Shortcodes / Iconize plugins (`obsidian-icon-shortcodes`, `icon-shortcodes`, `iconize`).
 * 2. Obsidian built-in Lucide icons via `getIcon(...)`.
 * 3. Standard emoji shortcodes.
 *
 * @param container - The DOM element (e.g. `<details>` or `<summary>`) to process.
 * @param app - The Obsidian App instance.
 */
export function renderIconShortcodes(container: HTMLElement, app: App): void {
	if (!container) return;

	// 1. Try running Icon Shortcodes plugin postProcessor if available
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const plugins = (app as any).plugins?.plugins;
	const iconPlugin =
		plugins?.['obsidian-icon-shortcodes'] ||
		plugins?.['icon-shortcodes'] ||
		plugins?.['iconize'];

	if (iconPlugin && typeof iconPlugin.postProcessor === 'function') {
		try {
			iconPlugin.postProcessor(container, { sourcePath: '' });
		} catch {
			// Ignore if postProcessor throws
		}
	}

	// 2. Walk text nodes and resolve any remaining :shortcode: patterns
	const walker = document.createTreeWalker(
		container,
		NodeFilter.SHOW_TEXT,
		null,
	);

	const textNodes: Text[] = [];
	let node: Node | null;
	while ((node = walker.nextNode())) {
		if (node.nodeType === Node.TEXT_NODE && node.nodeValue && node.nodeValue.includes(':')) {
			textNodes.push(node as Text);
		}
	}

	const SHORTCODE_REGEX = /:([a-zA-Z0-9_\-+]+):/g;

	for (const textNode of textNodes) {
		const text = textNode.nodeValue;
		if (!text) continue;

		SHORTCODE_REGEX.lastIndex = 0;
		if (!SHORTCODE_REGEX.test(text)) continue;

		SHORTCODE_REGEX.lastIndex = 0;
		const fragment = document.createDocumentFragment();
		let lastIndex = 0;
		let match: RegExpExecArray | null;
		let hasReplacement = false;

		while ((match = SHORTCODE_REGEX.exec(text)) !== null) {
			const fullMatch = match[0];
			const code = match[1];
			if (!code) continue;

			// Add preceding plain text
			if (match.index > lastIndex) {
				fragment.appendChild(
					document.createTextNode(text.slice(lastIndex, match.index)),
				);
			}

			// Try to resolve the icon
			const iconEl = resolveIconElement(code, iconPlugin);
			if (iconEl) {
				fragment.appendChild(iconEl);
				hasReplacement = true;
			} else {
				// If not resolved, keep original shortcode text
				fragment.appendChild(document.createTextNode(fullMatch));
			}

			lastIndex = match.index + fullMatch.length;
		}

		if (hasReplacement) {
			// Append trailing text
			if (lastIndex < text.length) {
				fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
			}
			textNode.parentNode?.replaceChild(fragment, textNode);
		}
	}
}

/**
 * Attempts to resolve an icon shortcode to a DOM element.
 *
 * @param code - The shortcode identifier without colons (e.g. "lucide-heart", "star", "smile").
 * @param iconPlugin - The active icon plugin instance if installed.
 * @returns An HTMLElement / SVGElement representing the icon, or null if unresolved.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveIconElement(code: string, iconPlugin: any): HTMLElement | SVGElement | null {
	const lowerCode = code.toLowerCase();

	// 1. Try plugin API
	if (iconPlugin) {
		try {
			if (typeof iconPlugin.getIcon === 'function') {
				const result = iconPlugin.getIcon(code) || iconPlugin.getIcon(lowerCode);
				if (result instanceof HTMLElement || result instanceof SVGElement) {
					return result;
				}
			}
			if (iconPlugin.api && typeof iconPlugin.api.getIcon === 'function') {
				const result = iconPlugin.api.getIcon(code) || iconPlugin.api.getIcon(lowerCode);
				if (result instanceof HTMLElement || result instanceof SVGElement) {
					return result;
				}
			}
			if (iconPlugin.packManager && typeof iconPlugin.packManager.getIcon === 'function') {
				const result = iconPlugin.packManager.getIcon(code) || iconPlugin.packManager.getIcon(lowerCode);
				if (result instanceof HTMLElement || result instanceof SVGElement) {
					return result;
				}
			}
		} catch {
			// Plugin API fallback
		}
	}

	// 2. Try Obsidian native Lucide icons
	let lucideName = lowerCode;
	if (lucideName.startsWith('lucide-') || lucideName.startsWith('lucide:')) {
		lucideName = lucideName.slice(7);
	} else if (lucideName.startsWith('lucide_')) {
		lucideName = lucideName.slice(7);
	}

	const obsidianSvg = getIcon(lucideName) || getIcon(lowerCode);
	if (obsidianSvg) {
		obsidianSvg.addClass('sanas-inline-icon');
		return obsidianSvg;
	}

	// 3. Try standard emoji shortcodes
	const emoji = COMMON_EMOJIS[lowerCode];
	if (emoji) {
		const span = document.createElement('span');
		span.className = 'sanas-inline-emoji';
		span.textContent = emoji;
		return span;
	}

	return null;
}
