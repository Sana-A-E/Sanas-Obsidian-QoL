import { App, MarkdownRenderer } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

/** CSS class applied to the wrapper div we inject into processed cells. */
const WRAPPER_CLASS = 'sanas-table-cell-wrapper';
/** Attribute used to mark cells as already processed (idempotency guard). */
const PROCESSED_ATTR = 'data-sanas-table-processed';

export class MarkdownTableImprovementsModule implements PluginModule {
	id = 'markdownTableImprovements';
	name = 'Markdown Table Improvements';
	description =
		'Enhances Markdown tables in both Reading View and Live Preview by allowing rich text like lists, checkboxes, code blocks, and blockquotes inside cells (use Shift+Enter for multiline content).';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private livePreviewObserver: MutationObserver | null = null;
	/** Guard to prevent the observer from re-triggering while we modify the DOM. */
	private isProcessingMutation = false;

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
	 * @param table     - The table element to process.
	 * @param sourcePath - Vault-relative path of the source file (may be '' for live preview).
	 * @param resetFirst - When true, strip any previous processing before re-running.
	 */
	private processTable(
		table: HTMLTableElement,
		sourcePath: string,
		resetFirst: boolean,
	) {
		if (resetFirst) {
			this.resetTable(table);
		}
		table.querySelectorAll('th, td').forEach((cell) => {
			this.processCell(cell as HTMLElement, sourcePath);
		});
	}

	/**
	 * Remove all previously injected wrappers from a table's cells and clear
	 * the processed attribute so the cells can be re-processed cleanly.
	 *
	 * @param table - The table element to reset.
	 */
	private resetTable(table: Element) {
		table.querySelectorAll(`th, td`).forEach((cell) => {
			cell.querySelectorAll(`.${WRAPPER_CLASS}`).forEach((w) => w.remove());
			cell.removeAttribute(PROCESSED_ATTR);
		});
	}

	/**
	 * Extract the Markdown source text from a table cell's rendered HTML.
	 *
	 * The approach clones the cell, replaces `<br>` elements with newline
	 * text nodes, then reads `textContent`. This correctly decodes all HTML
	 * entities (including `&lt;` → `<`) without any manual string replacement,
	 * avoiding the backslash-escape issues of previous approaches.
	 *
	 * @param cell - The `<td>` or `<th>` element to extract text from.
	 * @returns The reconstructed Markdown string.
	 */
	private extractMarkdown(cell: HTMLElement): string {
		const clone = cell.cloneNode(true) as HTMLElement;
		// Replace every <br> with a literal newline before reading textContent.
		clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
		return clone.textContent ?? '';
	}

	/**
	 * Determine whether a cell's content needs rich-text re-rendering.
	 * We check for `<br>` (multiline), list markers, todo syntax, blockquotes,
	 * or fenced code blocks.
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
	private async processCell(cell: HTMLElement, sourcePath: string) {
		if (cell.hasAttribute(PROCESSED_ATTR)) return;
		if (!this.cellNeedsProcessing(cell)) return;

		// Mark immediately (before the async gap) to prevent double-processing.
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

		// Replace cell contents entirely. In Reading View this is always safe.
		// In Live Preview the widget is fully rebuilt by CM when editing starts,
		// so we own the rendered state between edits.
		cell.empty();
		cell.appendChild(wrapper);
	}

	// -------------------------------------------------------------------------
	// Live Preview observer
	// -------------------------------------------------------------------------

	/**
	 * Set up a MutationObserver to detect when CodeMirror adds or replaces
	 * `.cm-table-widget` elements in the editor DOM, then re-process them.
	 */
	private setupLivePreviewObserver() {
		this.livePreviewObserver = new MutationObserver((mutations) => {
			if (this.isProcessingMutation) return;

			// Collect the distinct `.cm-table-widget` ancestors of mutated nodes.
			const widgetsToProcess = new Set<Element>();

			for (const mutation of mutations) {
				if (mutation.type !== 'childList') continue;

				mutation.addedNodes.forEach((node) => {
					if (node.nodeType !== Node.ELEMENT_NODE) return;
					const el = node as HTMLElement;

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
				this.processWidgets(widgetsToProcess);
			}
		});

		this.livePreviewObserver.observe(document.body, {
			childList: true,
			subtree: true,
		});

		// Process any widgets already present when the module loads.
		this.processAllLivePreviewTables();
	}

	/**
	 * Process a specific set of `.cm-table-widget` elements.
	 * Always resets prior processing first to prevent duplicate content.
	 *
	 * @param widgets - Set of widget elements to process.
	 */
	private processWidgets(widgets: Set<Element>) {
		this.isProcessingMutation = true;
		try {
			for (const widget of widgets) {
				// Skip if the user is actively editing inside this widget.
				if (widget.contains(document.activeElement)) continue;

				const table = widget.querySelector('table');
				if (table) {
					// resetFirst = true so we never accumulate duplicate wrappers.
					this.processTable(table as HTMLTableElement, '', true);
				}
			}
		} finally {
			this.isProcessingMutation = false;
		}
	}

	/**
	 * Scan the entire document for `.cm-table-widget` tables and process them.
	 * Used on initial load.
	 */
	private processAllLivePreviewTables() {
		const allWidgets = new Set(
			document.querySelectorAll('.cm-table-widget'),
		);
		if (allWidgets.size > 0) {
			this.processWidgets(allWidgets);
		}
	}
}
