import { App, MarkdownRenderer } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

/** CSS class applied to the wrapper div we inject into processed cells. */
const WRAPPER_CLASS = 'sanas-table-cell-wrapper';
/** Attribute used to mark cells as already processed (idempotency guard). */
const PROCESSED_ATTR = 'data-sanas-table-processed';

/** Regex patterns that identify the start of a Markdown block element. */
const BLOCK_START_RE = /^([-*+]\s|\d+\.\s|>|```|#{1,6}\s)/;

export class MarkdownTableImprovementsModule implements PluginModule {
	id = 'markdownTableImprovements';
	name = 'Markdown Table Improvements';
	description =
		'Enhances Markdown tables in both Reading View and Live Preview by allowing rich text like lists, checkboxes, code blocks, and blockquotes inside cells (use Shift+Enter for multiline content).';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private livePreviewObserver: MutationObserver | null = null;

	// -------------------------------------------------------------------------
	// PluginModule lifecycle
	// -------------------------------------------------------------------------

	async load(app: App, plugin: SanasObsidianQolPlugin) {
		this.app = app;
		this.plugin = plugin;

		// Reading View: hook into Obsidian's Markdown post-processor pipeline.
		plugin.registerMarkdownPostProcessor((element, context) => {
			element.querySelectorAll('table').forEach((table) => {
				this.processTable(table as HTMLTableElement, context.sourcePath, false);
			});
		});

		// Live Preview: watch for widget tables added/replaced by CodeMirror.
		this.setupLivePreviewObserver();
	}

	async unload(_app: App, _plugin: SanasObsidianQolPlugin) {
		if (this.livePreviewObserver) {
			this.livePreviewObserver.disconnect();
			this.livePreviewObserver = null;
		}
		// Remove all our injected wrappers so unloading is clean.
		document.querySelectorAll(`.${WRAPPER_CLASS}`).forEach((el) => el.remove());
	}

	// -------------------------------------------------------------------------
	// Core table / cell processing
	// -------------------------------------------------------------------------

	/**
	 * Process all cells in a table.
	 *
	 * @param table      - The table element to process.
	 * @param sourcePath - Vault-relative path of the source file.
	 * @param resetFirst - When true, strips any prior processing before re-running.
	 */
	private async processTable(
		table: HTMLTableElement,
		sourcePath: string,
		resetFirst: boolean,
	): Promise<void> {
		if (resetFirst) {
			this.resetTable(table);
		}
		// Process cells sequentially so the DOM is not corrupted by concurrent
		// async renders writing to the same cell.
		const cells = Array.from(table.querySelectorAll<HTMLElement>('th, td'));
		for (const cell of cells) {
			await this.processCell(cell, sourcePath);
		}
	}

	/**
	 * Remove all previously injected wrappers from a table's cells and clear
	 * the processed attribute so the cells can be re-processed cleanly.
	 *
	 * @param table - The table element to reset.
	 */
	private resetTable(table: Element): void {
		table.querySelectorAll('th, td').forEach((cell) => {
			cell.querySelectorAll(`.${WRAPPER_CLASS}`).forEach((w) => w.remove());
			cell.removeAttribute(PROCESSED_ATTR);
		});
	}

	/**
	 * Extract the Markdown source text from a table cell's rendered HTML.
	 *
	 * The approach:
	 * 1. Clones the cell DOM to avoid mutating the live tree.
	 * 2. For each `<br>`, checks what immediately follows it.
	 *    - If the next text starts a Markdown block element (list, quote, fence):
	 *      replaces with `\n` so the block is parsed correctly.
	 *    - Otherwise replaces with `  \n` (Markdown hard line break) so the text
	 *      stays within a single `<p>` and renders as a single `<br>`, not as two
	 *      separate paragraphs.
	 * 3. Reads `textContent`, which automatically decodes all HTML entities
	 *    (`&lt;` → `<`, `&gt;` → `>`, etc.) without any manual string substitution.
	 *
	 * @param cell - The `<td>` or `<th>` element to extract text from.
	 * @returns The reconstructed Markdown string.
	 */
	private extractMarkdown(cell: HTMLElement): string {
		const clone = cell.cloneNode(true) as HTMLElement;

		clone.querySelectorAll('br').forEach((br) => {
			const nextText = this.textOfNextSibling(br).trimStart();
			const isBlockStart = BLOCK_START_RE.test(nextText);
			// Hard line break (two trailing spaces + newline) keeps sibling text
			// lines inside a single <p> so they render as one visual line break.
			br.replaceWith(isBlockStart ? '\n' : '  \n');
		});

		return clone.textContent ?? '';
	}

	/**
	 * Returns the text content of the first non-empty sibling node after `el`.
	 *
	 * @param el - The reference element.
	 * @returns The trimmed text of the next meaningful sibling, or ''.
	 */
	private textOfNextSibling(el: ChildNode): string {
		let next: ChildNode | null = el.nextSibling;
		while (next) {
			const text =
				next.nodeType === Node.TEXT_NODE
					? next.textContent ?? ''
					: next.nodeType === Node.ELEMENT_NODE
					? (next as HTMLElement).textContent ?? ''
					: '';
			if (text.trim()) return text;
			next = next.nextSibling;
		}
		return '';
	}

	/**
	 * Determine whether a cell's content needs rich-text re-rendering.
	 * We check for `<br>` (multiline), list markers, todo syntax, blockquotes,
	 * or fenced code blocks in the cell's raw HTML.
	 *
	 * @param cell - The cell element to inspect.
	 * @returns True if the cell should be processed.
	 */
	private cellNeedsProcessing(cell: HTMLElement): boolean {
		const html = cell.innerHTML;
		if (!html?.trim()) return false;
		return (
			/<br\s*\/?>/i.test(html) ||
			/(?:^|<br\s*\/?>)\s*[-*+]\s/.test(html) ||
			/(?:^|<br\s*\/?>)\s*[-*+]\s+\[[ x]\]/i.test(html) ||
			/(?:^|<br\s*\/?>)\s*>/.test(html) ||
			/(?:^|<br\s*\/?>)\s*```/.test(html)
		);
	}

	/**
	 * Render rich Markdown content into a single table cell.
	 * Does nothing if the cell has already been processed or doesn't need it.
	 *
	 * @param cell       - The `<td>` or `<th>` element to process.
	 * @param sourcePath - Vault-relative path used to resolve internal links.
	 */
	private async processCell(cell: HTMLElement, sourcePath: string): Promise<void> {
		if (cell.hasAttribute(PROCESSED_ATTR)) return;
		if (!this.cellNeedsProcessing(cell)) return;

		// Mark before the async gap to prevent a concurrent call from also
		// attempting to process the same cell.
		cell.setAttribute(PROCESSED_ATTR, 'true');

		const markdownText = this.extractMarkdown(cell);

		const wrapper = document.createElement('div');
		wrapper.addClass(WRAPPER_CLASS);

		await MarkdownRenderer.renderMarkdown(
			markdownText,
			wrapper,
			sourcePath,
			this.plugin,
		);

		// Guard: the cell may have been disconnected during the async render.
		if (!cell.isConnected) return;

		// Replace cell contents with our rendered wrapper.
		// In Reading View this is always safe.
		// In Live Preview, CodeMirror rebuilds the widget fresh on every
		// edit session, so we own the rendered state between edits.
		cell.empty();
		cell.appendChild(wrapper);
	}

	// -------------------------------------------------------------------------
	// Live Preview observer
	// -------------------------------------------------------------------------

	/**
	 * Set up a MutationObserver to detect when CodeMirror adds or replaces
	 * `.cm-table-widget` elements in the editor DOM, then re-process them.
	 *
	 * Key design decision: we explicitly filter out mutations caused by our
	 * own wrapper additions. Without this filter, `cell.appendChild(wrapper)`
	 * would re-trigger the observer, which would call `resetTable` (removing
	 * the wrapper just added) and then fail to re-process because the cell
	 * is now empty.
	 */
	private setupLivePreviewObserver(): void {
		this.livePreviewObserver = new MutationObserver((mutations) => {
			const widgetsToProcess = new Set<Element>();

			for (const mutation of mutations) {
				if (mutation.type !== 'childList') continue;

				mutation.addedNodes.forEach((node) => {
					if (node.nodeType !== Node.ELEMENT_NODE) return;
					const el = node as HTMLElement;

					// *** Skip our own wrapper additions ***
					// Without this guard, adding our wrapper div triggers the
					// observer again, which resets and re-processes the now-empty
					// cell, causing the cell to stay permanently empty.
					if (el.hasClass(WRAPPER_CLASS) || el.closest(`.${WRAPPER_CLASS}`)) {
						return;
					}

					// Direct widget addition.
					if (el.hasClass('cm-table-widget')) {
						widgetsToProcess.add(el);
						return;
					}
					// Widget added somewhere deeper in the subtree.
					el.querySelectorAll('.cm-table-widget').forEach((w) =>
						widgetsToProcess.add(w),
					);
					// Node added inside an existing widget.
					const ancestor = el.closest('.cm-table-widget');
					if (ancestor) widgetsToProcess.add(ancestor);
				});
			}

			if (widgetsToProcess.size > 0) {
				// processWidgets is async; fire and forget. The observer is
				// protected from infinite loops by the WRAPPER_CLASS filter above.
				void this.processWidgets(widgetsToProcess);
			}
		});

		this.livePreviewObserver.observe(document.body, {
			childList: true,
			subtree: true,
		});

		// Process any widgets already present when the module loads.
		const existing = new Set(document.querySelectorAll('.cm-table-widget'));
		if (existing.size > 0) {
			void this.processWidgets(existing);
		}
	}

	/**
	 * Process a specific set of `.cm-table-widget` elements.
	 * Always resets prior processing first to prevent duplicate content.
	 *
	 * @param widgets - Set of widget elements to process.
	 */
	private async processWidgets(widgets: Set<Element>): Promise<void> {
		for (const widget of widgets) {
			// Skip if the user is actively editing inside this widget.
			if (widget.contains(document.activeElement)) continue;

			const table = widget.querySelector('table');
			if (table) {
				// resetFirst = true: always clean slate to prevent stale wrappers
				// from a previous processing cycle accumulating alongside fresh content.
				await this.processTable(table as HTMLTableElement, '', true);
			}
		}
	}
}
