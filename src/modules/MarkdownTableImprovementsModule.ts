import { App, MarkdownRenderer } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

/** CSS class applied to the wrapper div we inject into processed cells. */
const WRAPPER_CLASS = 'sanas-table-cell-wrapper';
/** Attribute used to mark cells as already processed (idempotency guard). */
const PROCESSED_ATTR = 'data-sanas-table-processed';
/**
 * Selector for the Live Preview editor container (CodeMirror 6).
 * Tables visible in this container are rendered as widget decorations
 * and should be processed just like Reading View tables.
 */
const LIVE_PREVIEW_SELECTOR = '.markdown-source-view.mod-cm6';
/**
 * Unicode private-use character used as a temporary placeholder for
 * inline `<br>` line breaks while we manipulate the HTML string.
 */
const INLINE_BR_MARKER = '\uFFFE';
/**
 * Regex that identifies the first token of a Markdown block-level element.
 * Used to decide whether a `<br>` separator should become a newline (block break)
 * or stay as an inline `<br>`.
 */
const BLOCK_START_RE = /^([-*+]\s|\d+\.\s|>|```|#{1,6}\s)/;

export class MarkdownTableImprovementsModule implements PluginModule {
	id = 'markdownTableImprovements';
	name = 'Markdown Table Improvements';
	description =
		'Enhances Markdown tables in both Reading View and Live Preview by allowing rich text like lists, checkboxes, code blocks, and blockquotes inside cells (use Shift+Enter for multiline content).';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private livePreviewObserver: MutationObserver | null = null;

	/** Tables queued for processing (batched to avoid redundant work). */
	private pendingTables = new Set<HTMLTableElement>();
	/** Whether a processing batch is currently running. */
	private isProcessing = false;

	// -------------------------------------------------------------------------
	// PluginModule lifecycle
	// -------------------------------------------------------------------------

	async load(app: App, plugin: SanasObsidianQolPlugin) {
		this.app = app;
		this.plugin = plugin;

		// Reading View: hook into Obsidian's Markdown post-processor pipeline.
		plugin.registerMarkdownPostProcessor((element, context) => {
			element.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
				// Reading View post-processor runs once per render; no need to reset.
				void this.processTable(table, context.sourcePath);
			});
		});

		// Live Preview: watch for tables added to the editor DOM.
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
	// Markdown extraction
	// -------------------------------------------------------------------------

	/**
	 * Convert a table cell's rendered HTML into Markdown suitable for
	 * re-rendering with `MarkdownRenderer.renderMarkdown`.
	 *
	 * Strategy: operate on `innerHTML` (not `textContent`) so that HTML
	 * entities like `&lt;Subject&gt;` are preserved as-is. `MarkdownRenderer`
	 * decodes them back to `<Subject>` and renders them as literal text,
	 * which is the correct outcome. Inline HTML tags such as `<strong>` are
	 * also preserved, maintaining bold/italic formatting inside cells.
	 *
	 * For line breaks:
	 * - If the content after a `<br>` starts a block-level element (list,
	 *   blockquote, code fence, heading), we emit a `\n` so the block
	 *   parser kicks in.
	 * - Otherwise we emit a literal `<br>` (inline HTML) so the text stays
	 *   within a single `<p>` and renders as exactly one visual line break.
	 *
	 * @param cell - The `<td>` or `<th>` element to extract text from.
	 * @returns The reconstructed Markdown string.
	 */
	private extractMarkdown(cell: HTMLElement): string {
		let html = cell.innerHTML;

		// Step 1: Replace each <br> with either INLINE_BR_MARKER or '\n'
		// depending on what follows it.
		html = html.replace(/<br\s*\/?>/gi, (match, offset: number) => {
			// Peek at the HTML that comes after this <br>.
			const afterHtml = html.slice(offset + match.length);

			// Decode &gt; → > so we can detect blockquote markers, then strip
			// tags to get a plain-text prefix for block-start detection.
			const afterPlain = afterHtml
				.replace(/<[^>]*>/g, '')
				.replace(/&gt;/g, '>')
				.trimStart();

			return BLOCK_START_RE.test(afterPlain) ? '\n' : INLINE_BR_MARKER;
		});

		// Step 2: Un-encode &gt; at the beginning of lines so blockquote
		// markers are recognized by MarkdownRenderer (Obsidian may encode
		// a leading > as &gt; in table cell HTML).
		html = html.replace(/((?:^|\n)\s*)&gt;/g, '$1>');

		// Step 3: Restore inline break markers as literal <br> HTML so
		// MarkdownRenderer renders them as single line breaks within a <p>.
		html = html.replace(new RegExp(INLINE_BR_MARKER, 'g'), '<br>');

		return html;
	}

	// -------------------------------------------------------------------------
	// Cell / table processing
	// -------------------------------------------------------------------------

	/**
	 * Determine whether a cell's content needs rich-text re-rendering.
	 * Only cells that contain a `<br>` (multiline content) or a Markdown
	 * block-level construct are processed; plain single-line cells are
	 * left untouched.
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
	 * Does nothing if the cell has already been processed or does not need it.
	 *
	 * @param cell       - The `<td>` or `<th>` element to process.
	 * @param sourcePath - Vault-relative path used to resolve internal links.
	 */
	private async processCell(cell: HTMLElement, sourcePath: string): Promise<void> {
		if (cell.hasAttribute(PROCESSED_ATTR)) return;
		if (!this.cellNeedsProcessing(cell)) return;

		// Set the attribute synchronously (before the async gap) to prevent
		// a concurrent call from also attempting to process the same cell.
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

		// Guard: the cell may have been removed from the DOM during rendering.
		if (!cell.isConnected) return;

		cell.empty();
		cell.appendChild(wrapper);
	}

	/**
	 * Remove all previously injected wrappers from a table's cells and clear
	 * the processed attribute so the cells can be re-processed cleanly.
	 *
	 * @param table - The table element to reset.
	 */
	private resetTable(table: HTMLTableElement): void {
		table.querySelectorAll('th, td').forEach((cell) => {
			cell.querySelectorAll(`.${WRAPPER_CLASS}`).forEach((w) => w.remove());
			cell.removeAttribute(PROCESSED_ATTR);
		});
	}

	/**
	 * Process all cells in a table that need rich-text rendering.
	 * If any cell is unprocessed, the whole table is first reset to ensure
	 * a consistent state (prevents stale wrappers from accumulating if
	 * Obsidian partially updates a widget).
	 *
	 * @param table      - The table element to process.
	 * @param sourcePath - Vault-relative path for link resolution.
	 */
	private async processTable(
		table: HTMLTableElement,
		sourcePath: string,
	): Promise<void> {
		const cells = Array.from(table.querySelectorAll<HTMLElement>('th, td'));

		// If all cells are already processed, there is nothing to do.
		const hasUnprocessed = cells.some(
			(c) => !c.hasAttribute(PROCESSED_ATTR) && this.cellNeedsProcessing(c),
		);
		if (!hasUnprocessed) return;

		// Reset the whole table first so we never end up with a mix of
		// our wrappers and fresh CM-rendered content side by side.
		this.resetTable(table);

		for (const cell of cells) {
			await this.processCell(cell, sourcePath);
		}
	}

	// -------------------------------------------------------------------------
	// Live Preview observer
	// -------------------------------------------------------------------------

	/**
	 * Set up a `MutationObserver` to detect when tables are added or updated
	 * inside the Live Preview editor DOM, then schedule them for processing.
	 *
	 * Key design decisions:
	 * 1. We observe the whole `document.body` but only act on tables that
	 *    are inside `.markdown-source-view.mod-cm6` (the CM6 Live Preview
	 *    container). This is more robust than targeting a specific widget class
	 *    (e.g. `.cm-table-widget`) whose name may change between Obsidian versions.
	 * 2. We explicitly skip mutations caused by our own wrapper additions.
	 *    Without this, `cell.appendChild(wrapper)` would re-trigger the
	 *    observer, which would reset the table and find the cell empty, causing
	 *    the cell to appear permanently blank.
	 * 3. Tables are batched and processed sequentially via a simple queue to
	 *    prevent concurrent async renders from corrupting the same cell.
	 */
	private setupLivePreviewObserver(): void {
		this.livePreviewObserver = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				if (mutation.type !== 'childList') continue;

				mutation.addedNodes.forEach((node) => {
					if (node.nodeType !== Node.ELEMENT_NODE) return;
					const el = node as HTMLElement;

					// *** Skip our own wrapper additions ***
					// Adding the wrapper div triggers a mutation; if we don't
					// filter it out, we get an infinite reset-and-empty loop.
					if (el.hasClass(WRAPPER_CLASS) || el.closest(`.${WRAPPER_CLASS}`)) {
						return;
					}

					// Collect any tables that live inside the Live Preview editor.
					const inEditor = (t: Element) =>
						t.closest(LIVE_PREVIEW_SELECTOR) !== null;

					if (el.tagName === 'TABLE' && inEditor(el)) {
						this.pendingTables.add(el as HTMLTableElement);
					}

					el.querySelectorAll<HTMLTableElement>('table').forEach((t) => {
						if (inEditor(t)) this.pendingTables.add(t);
					});
				});
			}

			if (this.pendingTables.size > 0 && !this.isProcessing) {
				void this.drainQueue();
			}
		});

		this.livePreviewObserver.observe(document.body, {
			childList: true,
			subtree: true,
		});

		// Process any tables already visible when the module loads.
		document
			.querySelectorAll<HTMLTableElement>(`${LIVE_PREVIEW_SELECTOR} table`)
			.forEach((t) => this.pendingTables.add(t));

		if (this.pendingTables.size > 0) {
			void this.drainQueue();
		}
	}

	/**
	 * Process all queued tables one by one.
	 * Runs as a single async chain to prevent concurrent renders; any tables
	 * added to `pendingTables` while we are running are picked up in the
	 * same drain cycle.
	 */
	private async drainQueue(): Promise<void> {
		this.isProcessing = true;
		try {
			while (this.pendingTables.size > 0) {
				const batch = new Set(this.pendingTables);
				this.pendingTables.clear();

				for (const table of batch) {
					if (!table.isConnected) continue;
					// Skip if the user is actively editing inside this table.
					if (table.contains(document.activeElement)) continue;
					await this.processTable(table, '');
				}
			}
		} finally {
			this.isProcessing = false;
		}
	}
}
