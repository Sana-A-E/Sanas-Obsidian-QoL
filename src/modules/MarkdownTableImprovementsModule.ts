import { App, Component, MarkdownRenderer, Setting } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

/** CSS class applied to the wrapper div we inject into processed cells. */
const WRAPPER_CLASS = 'sanas-table-cell-wrapper';

/** Attribute used to mark cells as already processed (idempotency guard). */
const PROCESSED_ATTR = 'data-sanas-table-processed';

/**
 * Attribute set on Obsidian's `.table-cell-wrapper` div when we hide it
 * so we can restore it cleanly when the cell is reset.
 */
const HIDDEN_ATTR = 'data-sanas-hidden';

/**
 * CSS class toggled on Obsidian's `.table-cell-wrapper` to visually hide it
 * while our own wrapper is displayed. Defined in `styles.css` as `display: none`
 * rather than set inline so that theming and style overrides remain possible.
 */
const HIDDEN_CLASS = 'sanas-cell-hidden';

/**
 * Selector for the Live Preview editor container (CodeMirror 6).
 * Tables visible in this container are rendered as widget decorations
 * and should be processed just like Reading View tables.
 */
const LIVE_PREVIEW_SELECTOR = '.markdown-source-view.mod-cm6';

/**
 * Class of the content-wrapper div that Obsidian's table widget injects
 * inside every `<td>` / `<th>` in Live Preview mode.
 * The cell also contains sibling drag-handle divs that we must NOT remove.
 */
const OBSIDIAN_CELL_WRAPPER_CLASS = 'table-cell-wrapper';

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

	/** ID of the <style> element we inject into document.head for dynamic table CSS. */
	private static readonly STYLE_ID = 'sanas-table-improvements-styles';

	/** Tables queued for processing (batched to avoid redundant work). */
	private pendingTables = new Set<HTMLTableElement>();
	/** Whether a processing batch is currently running. */
	private isProcessing = false;

	// -------------------------------------------------------------------------
	// PluginModule lifecycle
	// -------------------------------------------------------------------------

	/**
	 * Load the module: inject dynamic styles, register the Reading View post-processor,
	 * set up the Live Preview MutationObserver, and register focus listeners that manage
	 * wrapper visibility during cell editing.
	 *
	 * @param app    - The Obsidian app instance.
	 * @param plugin - The parent plugin (used for registration helpers).
	 */
	async load(app: App, plugin: SanasObsidianQolPlugin) {
		this.app = app;
		this.plugin = plugin;

		// Inject our dynamic CSS for full-width tables and custom header colors.
		this.applyStyles();

		// Reading View: hook into Obsidian's Markdown post-processor pipeline.
		plugin.registerMarkdownPostProcessor((element, context) => {
			element.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
				void this.processTable(table, context.sourcePath);
			});
		});

		// Live Preview: watch for tables added to the editor DOM.
		this.setupLivePreviewObserver();

		// When focus enters a Live Preview cell, remove our rendered wrapper so
		// CM6 has an unobstructed cell to edit (prevents duplicate content).
		plugin.registerDomEvent(document, 'focusin', (e: FocusEvent) => {
			const target = e.target as HTMLElement;
			const cell = target.closest<HTMLElement>(
				`${LIVE_PREVIEW_SELECTOR} td, ${LIVE_PREVIEW_SELECTOR} th`,
			);
			if (cell) this.resetCell(cell);
		});

		// When focus leaves a Live Preview cell, re-queue the table for
		// re-processing (applies rich formatting again after editing ends).
		// We use setTimeout (150 ms) instead of requestAnimationFrame because
		// CM6 may commit edits back into the .table-cell-wrapper DOM across
		// multiple microtask / rAF cycles; a fixed delay is more reliable.
		plugin.registerDomEvent(document, 'focusout', (e: FocusEvent) => {
			const target = e.target as HTMLElement;
			const cell = target.closest<HTMLElement>(
				`${LIVE_PREVIEW_SELECTOR} td, ${LIVE_PREVIEW_SELECTOR} th`,
			);
			const table = target.closest<HTMLTableElement>(
				`${LIVE_PREVIEW_SELECTOR} table`,
			);
			if (!table) return;

			window.setTimeout(() => {
				// Reset the edited cell so PROCESSED_ATTR is cleared and
				// processCell will read fresh CM6 content.
				if (cell) this.resetCell(cell);

				this.pendingTables.add(table);
				if (!this.isProcessing) void this.drainQueue();
			}, 150);
		});
	}

	/**
	 * Unload the module: disconnect the observer, remove injected styles,
	 * and restore all cells to their original Obsidian-rendered state.
	 *
	 * @param _app    - Unused.
	 * @param _plugin - Unused.
	 */
	async unload(_app: App, _plugin: SanasObsidianQolPlugin) {
		if (this.livePreviewObserver) {
			this.livePreviewObserver.disconnect();
			this.livePreviewObserver = null;
		}
		// Remove all our injected wrappers and restore hidden originals.
		document.querySelectorAll<HTMLElement>(`[${PROCESSED_ATTR}]`).forEach((cell) => {
			this.resetCell(cell);
		});
		// Remove the dynamic CSS we injected.
		this.removeStyles();
	}

	// -------------------------------------------------------------------------
	// Dynamic CSS injection
	// -------------------------------------------------------------------------

	/**
	 * Called by the plugin whenever settings change, so that injected CSS
	 * stays in sync with the current settings values.
	 */
	onSettingsUpdate(): void {
		this.applyStyles();
	}

	/**
	 * Builds and injects a `<style>` element into `document.head` containing
	 * all dynamic CSS driven by the current settings:
	 * - Full-width tables (if enabled)
	 * - Custom header colors (if enabled)
	 *
	 * Safe to call repeatedly; replaces any previously injected content.
	 */
	private applyStyles(): void {
		let el = document.getElementById(MarkdownTableImprovementsModule.STYLE_ID);
		if (!el) {
			el = document.createElement('style');
			el.id = MarkdownTableImprovementsModule.STYLE_ID;
			document.head.appendChild(el);
		}

		const parts: string[] = [];
		const settings = this.plugin.settings;

		if (settings.markdownTable_fullWidthTables) {
			parts.push(this.buildFullWidthCss());
		}

		if (settings.markdownTable_customHeaderColors_enabled) {
			parts.push(this.buildHeaderColorCss(
				settings.markdownTable_headerBgColor,
				settings.markdownTable_headerTextColor,
			));
		}

		el.textContent = parts.join('\n\n');
	}

	/**
	 * Removes the injected `<style>` element from `document.head`, restoring
	 * default Obsidian table and layout behaviour.
	 */
	private removeStyles(): void {
		document.getElementById(MarkdownTableImprovementsModule.STYLE_ID)?.remove();
	}

	/**
	 * Returns the CSS block that makes tables break out of the readable line
	 * width container while keeping all other content (including the inline
	 * title, tags, and properties) centered within the readable width.
	 *
	 * This is a refined version of the user's snippet with a targeted fix for
	 * the edit-mode alignment of `.inline-title` and `.metadata-container`,
	 * which are direct children of `.cm-sizer` (not `.cm-content`) and
	 * therefore require their own centering rule.
	 *
	 * @returns The full-width table CSS string.
	 */
	private buildFullWidthCss(): string {
		return `
/* =================================================================
   SANA'S QOL: Full Width Tables
   - Bypasses "Readable line length" for tables only
   - Keeps properties, titles, and normal text centered
   - Limits per-cell max-width to avoid single columns hogging space
================================================================= */

/* READING MODE ------------------------------------------------- */

/* 1. Remove max-width from the reading mode preview sizer. */
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer {
    max-width: none !important;
    width: 100% !important;
}

/* 2. Re-center standard blocks, the inline title, and properties. */
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer > div,
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer > .inline-title,
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer > .metadata-container {
    max-width: var(--file-line-width) !important;
    width: 100%;
    margin-inline: auto !important;
}

/* 3. Allow table wrappers and dataview blocks to use full width. */
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer > div:has(> table),
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer > div:has(> .block-language-dataview) {
    max-width: 100% !important;
    width: 100%;
}

/* 4. Stretch the table itself across the full container. */
.markdown-preview-view.is-readable-line-width .markdown-preview-sizer table {
    width: 100%;
}

/* LIVE PREVIEW (EDIT MODE) ------------------------------------- */

/* 1. Remove max-width from the CM6 sizer and content containers. */
.markdown-source-view.mod-cm6.is-readable-line-width .cm-sizer,
.markdown-source-view.mod-cm6.is-readable-line-width .cm-content {
    max-width: none !important;
    width: 100% !important;
}

/* 2. Center every line/block inside cm-content by default. */
.markdown-source-view.mod-cm6.is-readable-line-width .cm-content > * {
    max-width: var(--file-line-width) !important;
    width: 100%;
    margin-inline: auto !important;
}

/* 3. FIX: Center the inline title, tags, and properties.
      These are direct children of .cm-sizer, NOT .cm-content,
      so the rule above does not apply to them. */
.markdown-source-view.mod-cm6.is-readable-line-width .cm-sizer > .inline-title,
.markdown-source-view.mod-cm6.is-readable-line-width .cm-sizer > .metadata-container {
    max-width: var(--file-line-width) !important;
    width: 100%;
    margin-inline: auto !important;
    box-sizing: border-box;
}

/* 4. Allow table widgets and dataview embeds to use full width. */
.markdown-source-view.mod-cm6.is-readable-line-width .cm-content > .cm-table-widget,
.markdown-source-view.mod-cm6.is-readable-line-width .cm-content > .cm-embed-block:has(.block-language-dataview) {
    max-width: 100% !important;
    width: 100% !important;
}

/* 5. Stretch the table widget's internal table across the full width. */
.markdown-source-view.mod-cm6.is-readable-line-width .cm-content > .cm-table-widget table {
    width: 100% !important;
}

/* COLUMN WIDTH LIMITS ------------------------------------------ */

/* Prevent any single column from hogging all the space. */
.markdown-preview-view table th,
.markdown-preview-view table td,
.markdown-source-view.mod-cm6 .cm-table-widget th,
.markdown-source-view.mod-cm6 .cm-table-widget td {
    max-width: var(--file-line-width);
    word-wrap: break-word;
}`;
	}

	/**
	 * Returns CSS that applies the given background and text colors to all
	 * table header cells (`<th>`) in both Reading View and Live Preview.
	 *
	 * @param bgColor   - Hex color string for the header background.
	 * @param textColor - Hex color string for the header text.
	 * @returns The header color CSS string.
	 */
	private buildHeaderColorCss(bgColor: string, textColor: string): string {
		return `
/* =================================================================
   SANA'S QOL: Custom Table Header Colors
================================================================= */
.markdown-preview-view table th,
.markdown-source-view.mod-cm6 .cm-table-widget th {
    background-color: ${bgColor} !important;
    color: ${textColor} !important;
}`;
	}

	// -------------------------------------------------------------------------

	/**
	 * Convert the rendered HTML of a cell's content element into Markdown
	 * suitable for re-rendering with `MarkdownRenderer.renderMarkdown`.
	 *
	 * **Content element** is either:
	 * - The `.table-cell-wrapper` div (Live Preview), whose `innerHTML` uses
	 *   actual `\n` characters between block elements and already-rendered
	 *   inline HTML (`<strong>`, `<em>`, `<code>`, `<a>`, etc.).
	 * - The `<td>`/`<th>` itself (Reading View), whose `innerHTML` uses `<br>`
	 *   as line separators for multiline cells.
	 *
	 * Special cases handled:
	 * 1. **Multiline code blocks**: Obsidian's table widget encodes fenced code
	 *    fences as `<code>` elements where newlines are stored as the literal
	 *    text `&lt;br&gt;`. We reconstruct them as proper ` ``` ` fences.
	 * 2. **`<br>` to `\n` or inline break**: A `<br>` is converted to `\n` if
	 *    the following content starts a block-level element (list, blockquote,
	 *    code fence, heading), or kept as an inline `<br>` otherwise.
	 * 3. **Blockquote/callout `>`**: Obsidian HTML-encodes `>` as `&gt;` inside
	 *    table cell HTML. We decode it at line starts so `MarkdownRenderer`
	 *    recognises blockquote and callout syntax.
	 *
	 * @param contentEl - The element whose innerHTML holds the cell's content.
	 * @returns The reconstructed Markdown string.
	 */
	private extractMarkdown(contentEl: HTMLElement): string {
		let html = contentEl.innerHTML;

		// Decode non-breaking spaces back to regular spaces, otherwise indentation is lost
		// and list markers are not recognized by MarkdownRenderer.
		html = html.replace(/&nbsp;/g, ' ').replace(/\u00A0/g, ' ');

		// Remove all actual newline characters and carriage returns (e.g. from pretty-printed SVGs).
		// Real line breaks in Obsidian tables are stored as <br> tags.
		// If left in, MarkdownRenderer may convert them to unexpected <br> tags causing huge height jumps.
		html = html.replace(/[\r\n]+/g, ' ');

		// Workaround for Obsidian's parser treating asterisk list markers as
		// italic delimiters inside table cells. Normalize ALL unordered list
		// asterisk markers ("* ") to hyphens ("-") before rendering.
		// Covers three positions:
		//   • Very first character of the cell (start-of-string anchor).
		//   • After a <br> tag (subsequent list items in Reading View / raw HTML).
		//   • After a real newline (CM6 Live Preview multiline storage).
		// Both "- " and "* " produce identical <ul> output, so this is lossless.
		html = html.replace(/(^|<br\s*\/?>|\n)([ \t]*)\* /gi, '$1$2- ');

		// Step 1: Reconstruct fenced code blocks.
		// Obsidian's table widget encodes multiline code fences as <code> elements
		// where newlines are stored as the literal text "&lt;br&gt;" (not real <br>
		// tags). Detect this pattern and reconstruct a proper ``` fence.
		html = html.replace(/<code>([\s\S]*?)<\/code>/gi, (_match, content: string) => {
			if (/&lt;br&gt;/i.test(content)) {
				// Multiline code block - reconstruct as a fenced code block.
				const codeText = content
					.replace(/&lt;br&gt;/gi, '\n')
					.replace(/&lt;/g, '<')
					.replace(/&gt;/g, '>')
					.replace(/&amp;/g, '&')
					.trimEnd();
				return '\n```\n' + codeText + '\n```\n';
			}
			// Single-line inline code - pass through as raw HTML so
			// MarkdownRenderer renders it as an inline <code> span.
			return '<code>' + content + '</code>';
		});

		// Step 2: Replace each <br> tag with a newline (if the following content
		// starts a block-level element) or with an inline placeholder otherwise.
		html = html.replace(/<br\s*\/?>/gi, (match, offset: number) => {
			const afterHtml = html.slice(offset + match.length);
			const afterPlain = afterHtml
				.replace(/<[^>]*>/g, '') // strip HTML tags to get plain text
				.replace(/&gt;/g, '>') // decode > for blockquote detection
				.trimStart();
			return BLOCK_START_RE.test(afterPlain) ? '\n' : INLINE_BR_MARKER;
		});

		// Step 3: Un-encode &gt; at the start of lines so MarkdownRenderer
		// recognises blockquote (`>`) and callout (`> [!type]`) syntax.
		html = html.replace(/((?:^|\n)\s*)&gt;/g, '$1>');

		// Step 4: Restore the inline break placeholders as literal <br> HTML
		// so MarkdownRenderer renders them as single line breaks within a <p>.
		html = html.replace(new RegExp(INLINE_BR_MARKER, 'g'), '<br>');

		return html;
	}

	// -------------------------------------------------------------------------
	// Cell / table processing
	// -------------------------------------------------------------------------

	/**
	 * Determine whether a cell's content element needs rich-text re-rendering.
	 *
	 * A cell is processed when its content contains any of:
	 * - `<br>` tags (multiline via Shift+Enter in Reading View)
	 * - Actual `\n` characters (CM6 Live Preview stores list/blockquote lines this way)
	 * - A list or checkbox marker (`-`, `*`, `+`) at the start of the content
	 * - A blockquote marker (`>` or HTML-encoded `&gt;`) at the start of the content
	 * - A `<code>` element with `&lt;br&gt;` (CM6's multiline code block storage)
	 *
	 * @param contentEl - The element whose innerHTML holds the cell's content.
	 * @returns True if the cell should be processed.
	 */
	private cellNeedsProcessing(contentEl: HTMLElement): boolean {
		const html = contentEl.innerHTML;
		if (!html?.trim() || html.trim() === '<br>') return false;
		
		// Remove real newlines before checking, as they are just HTML whitespace (e.g. in SVGs)
		// and CM6 uses <br> for actual line breaks.
		const normalizedHtml = html.replace(/\n/g, ' ');
		
		return (
			// Multiline via <br> tags (Shift+Enter in source, Reading View)
			/<br\s*\/?>/i.test(normalizedHtml) ||
			// List or checkbox marker at the very start of the cell
			// \xA0 (non-breaking space) is used by CM6 for indentation
			/^\s*[-*+]\s/.test(normalizedHtml.replace(/&nbsp;/g, ' ').replace(/\u00A0/g, ' ')) ||
			// Blockquote marker at the very start (encoded as &gt; by Obsidian, or raw >)
			/^\s*(&gt;|>)/.test(normalizedHtml) ||
			// Multiline fenced code block (encoded as <code> with literal &lt;br&gt;)
			/<code>[^<]*&lt;br&gt;/.test(normalizedHtml)
		);
	}

	/**
	 * Remove our injected wrapper and restore Obsidian's hidden
	 * `.table-cell-wrapper` for a single cell, clearing the processed
	 * attribute so the cell can be re-processed.
	 *
	 * Safe to call on both Live Preview and Reading View cells, and safe
	 * to call multiple times (idempotent).
	 *
	 * @param cell - The `<td>` or `<th>` element to reset.
	 */
	private resetCell(cell: HTMLElement): void {
		// Remove our rendered wrapper(s).
		cell.querySelectorAll(`.${WRAPPER_CLASS}`).forEach((w) => w.remove());
		// Restore Obsidian's hidden .table-cell-wrapper (Live Preview only).
		cell.querySelectorAll<HTMLElement>(`[${HIDDEN_ATTR}]`).forEach((el) => {
			el.removeClass(HIDDEN_CLASS);
			el.removeAttribute(HIDDEN_ATTR);
		});
		cell.removeAttribute(PROCESSED_ATTR);
	}

	/**
	 * Render rich Markdown content into a single table cell.
	 *
	 * **Live Preview cells** contain a `.table-cell-wrapper` div alongside
	 * drag-handle divs. We hide the `.table-cell-wrapper` and insert our
	 * rendered div before it, leaving the drag handles untouched.
	 *
	 * **Reading View cells** have content directly in the `<td>`/`<th>`.
	 * We replace the entire cell content with our rendered div.
	 *
	 * Skips cells that are already processed, contain no rich content, or are
	 * currently focused (being edited by the user).
	 *
	 * @param cell       - The `<td>` or `<th>` element to process.
	 * @param sourcePath - Vault-relative path used to resolve internal links.
	 */
	private async processCell(cell: HTMLElement, sourcePath: string): Promise<void> {
		if (cell.hasAttribute(PROCESSED_ATTR)) return;
		if (cell.contains(document.activeElement)) return;

		const obsidianWrapper = cell.querySelector<HTMLElement>(`.${OBSIDIAN_CELL_WRAPPER_CLASS}`);
		// In Live Preview the content lives in obsidianWrapper;
		// in Reading View the content is directly in the cell itself.
		const contentEl = obsidianWrapper ?? cell;

		if (!this.cellNeedsProcessing(contentEl)) return;

		// Mark as processed BEFORE the async gap to prevent concurrent calls
		// from also attempting to process the same cell.
		cell.setAttribute(PROCESSED_ATTR, 'true');

		const markdownText = this.extractMarkdown(contentEl);
		const ourWrapper = createDiv({ cls: WRAPPER_CLASS });

		// Use a short-lived Component so that MarkdownRenderer can manage
		// lifecycle (embedded views, link previews, etc.) without tying
		// rendered content to the long-lived plugin component.
		const renderComponent = new Component();
		renderComponent.load();

		try {
			await MarkdownRenderer.render(
				this.app,
				markdownText,
				ourWrapper,
				sourcePath,
				renderComponent,
			);
		} catch {
			renderComponent.unload();
			cell.removeAttribute(PROCESSED_ATTR);
			return;
		}

		// Guard: the cell may have been removed from the DOM during rendering,
		// or the user may have focused it to start editing.
		if (!cell.isConnected || cell.contains(document.activeElement)) {
			renderComponent.unload();
			cell.removeAttribute(PROCESSED_ATTR);
			return;
		}

		if (obsidianWrapper) {
			// Live Preview: hide Obsidian's wrapper and insert ours before it
			// so that the sibling drag-handle divs are left intact.
			obsidianWrapper.setAttribute(HIDDEN_ATTR, 'true');
			obsidianWrapper.addClass(HIDDEN_CLASS);
			cell.insertBefore(ourWrapper, obsidianWrapper);
		} else {
			// Reading View: the cell has no extra Obsidian wrappers to preserve,
			// so we can safely replace all its content.
			cell.empty();
			cell.appendChild(ourWrapper);
		}

		// Unload render component once the content is in the DOM. Child
		// components (e.g. embeds) will already have registered their own
		// cleanup via the component hierarchy before this point.
		renderComponent.unload();
	}

	/**
	 * Check if a cell is currently being edited.
	 * In CodeMirror 6 Live Preview, document.activeElement is often the .cm-content
	 * container, not the cell itself. We must check the selection and CM6 cursors.
	 */
	private isCellActive(cell: HTMLElement): boolean {
		if (cell.contains(document.activeElement)) return true;
		
		const selection = window.getSelection();
		if (selection && selection.rangeCount > 0) {
			const range = selection.getRangeAt(0);
			if (cell.contains(range.startContainer) || cell.contains(range.endContainer)) {
				return true;
			}
		}
		
		if (cell.querySelector('.cm-cursor, .cm-selectionBackground')) return true;
		if (cell.hasClass('is-active') || cell.hasClass('mod-active')) return true;
		
		return false;
	}

	/**
	 * Process all cells in a table that need rich-text rendering.
	 *
	 * Only unprocessed cells with rich content are queued. Cells currently
	 * focused (being edited) are always skipped to avoid interfering with
	 * CM6's active editing state.
	 *
	 * @param table      - The table element to process.
	 * @param sourcePath - Vault-relative path for link resolution.
	 */
	private async processTable(
		table: HTMLTableElement,
		sourcePath: string,
	): Promise<void> {
		const cells = Array.from(table.querySelectorAll<HTMLElement>('th, td'));

		// Identify cells that need processing, excluding any that:
		// - are currently being edited (contain the active element), or
		// - are already marked as processed.
		const cellsToProcess = cells.filter((c) => {
			if (this.isCellActive(c)) return false;
			if (c.hasAttribute(PROCESSED_ATTR)) return false;
			const obsidianWrapper = c.querySelector<HTMLElement>(`.${OBSIDIAN_CELL_WRAPPER_CLASS}`);
			return this.cellNeedsProcessing(obsidianWrapper ?? c);
		});

		if (cellsToProcess.length === 0) return;

		for (const cell of cellsToProcess) {
			await this.processCell(cell, sourcePath);
		}
	}

	// -------------------------------------------------------------------------
	// Live Preview observer
	// -------------------------------------------------------------------------

	/**
	 * Set up a `MutationObserver` to detect when tables are added to
	 * the Live Preview editor DOM, then schedule them for processing.
	 *
	 * Design decisions:
	 * 1. We observe `document.body` with subtree but only act on tables inside
	 *    `.markdown-source-view.mod-cm6` (the CM6 Live Preview container).
	 * 2. We skip mutations triggered by our own wrapper insertions to avoid
	 *    an infinite reset-and-empty loop.
	 * 3. Tables are batched and drained sequentially to prevent concurrent
	 *    async renders from corrupting the same cell.
	 * 4. Re-processing after editing is handled by focusin/focusout listeners
	 *    registered in `load`, which fire reliably when CM6 updates a cell
	 *    in-place (which the childList observer does not catch).
	 */
	private setupLivePreviewObserver(): void {
		this.livePreviewObserver = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				// Catch edits or text changes inside tables.
				// If the change happened inside an already-processed cell (but
				// NOT inside our own wrapper), it means CM6 updated the
				// underlying .table-cell-wrapper content. Reset the cell so
				// processTable will re-render it with the fresh content.
				if (mutation.type === 'childList' || mutation.type === 'characterData') {
					const target = mutation.target as Node;
					const el = (target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement) as HTMLElement;
					
					if (el && !el.hasClass(WRAPPER_CLASS) && !el.closest(`.${WRAPPER_CLASS}`)) {
						const closestTable = el.closest('table');
						if (closestTable && closestTable.closest(LIVE_PREVIEW_SELECTOR)) {
							// Only reset a processed cell if the mutation
							// happened inside Obsidian's .table-cell-wrapper
							// (i.e. CM6 updated the underlying content).
							// Mutations caused by our own wrapper being
							// added/removed to the cell must NOT trigger a
							// reset, otherwise we enter an infinite loop.
							const cell = el.closest<HTMLElement>('td, th');
							if (cell?.hasAttribute(PROCESSED_ATTR)) {
								const insideObsidianWrapper =
									el.hasClass(OBSIDIAN_CELL_WRAPPER_CLASS) ||
									!!el.closest(`.${OBSIDIAN_CELL_WRAPPER_CLASS}`);
								if (insideObsidianWrapper) {
									this.resetCell(cell);
								}
							}
							this.pendingTables.add(closestTable as HTMLTableElement);
						}
					}
				}

				// Catch when CodeMirror finishes editing a cell (removes .mod-active or .is-active)
				if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
					const el = mutation.target as HTMLElement;
					const closestTable = el.closest('table');
					if (closestTable && closestTable.closest(LIVE_PREVIEW_SELECTOR)) {
						this.pendingTables.add(closestTable as HTMLTableElement);
					}
				}

				if (mutation.type === 'childList') {
					mutation.addedNodes.forEach((node) => {
						if (node.nodeType !== Node.ELEMENT_NODE) return;
						const addedEl = node as HTMLElement;

						// Skip mutations triggered by our own wrapper additions.
						if (addedEl.hasClass(WRAPPER_CLASS) || addedEl.closest(`.${WRAPPER_CLASS}`)) {
							return;
						}

						const inEditor = (t: Element) =>
							t.closest(LIVE_PREVIEW_SELECTOR) !== null;

						if (addedEl.tagName === 'TABLE' && inEditor(addedEl)) {
							this.pendingTables.add(addedEl as HTMLTableElement);
						}
						addedEl.querySelectorAll<HTMLTableElement>('table').forEach((t) => {
							if (inEditor(t)) this.pendingTables.add(t);
						});
					});
				}
			}

			if (this.pendingTables.size > 0 && !this.isProcessing) {
				void this.drainQueue();
			}
		});

		this.livePreviewObserver.observe(document.body, {
			childList: true,
			subtree: true,
			characterData: true,
			attributes: true,
			attributeFilter: ['class'],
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
	 *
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
					const sourcePath = this.app.workspace.getActiveFile()?.path ?? '';
					await this.processTable(table, sourcePath);
				}
			}
		} finally {
			this.isProcessing = false;
		}
	}

	/**
	 * Renders module-specific settings for the Markdown Table Improvements module.
	 *
	 * @param containerEl - Container element where settings should be rendered.
	 * @param plugin - Main plugin instance.
	 */
	renderSettings(containerEl: HTMLElement, plugin: SanasObsidianQolPlugin): void {
		// ── How it works ─────────────────────────────────────────────────────
		const infoEl = containerEl.createDiv({ cls: 'setting-item-description' });

		const p1 = infoEl.createEl('p');
		p1.appendText('Markdown Table Improvements enhances tables in both ');
		p1.createEl('strong', { text: 'Live preview' });
		p1.appendText(' and ');
		p1.createEl('strong', { text: 'Reading view' });
		p1.appendText(' automatically.');

		const ul = infoEl.createEl('ul');

		const li1 = ul.createEl('li');
		li1.createEl('strong', { text: 'Multiline text: ' });
		li1.appendText('Press ');
		li1.createEl('kbd', { text: 'Shift' });
		li1.appendText(' + ');
		li1.createEl('kbd', { text: 'Enter' });
		li1.appendText(' to insert line breaks within table cells.');

		const li2 = ul.createEl('li');
		li2.createEl('strong', { text: 'Rich formatting: ' });
		li2.appendText('Use bullet lists, numbered lists, task checkboxes, inline code, and blockquotes directly inside table cells.');

		const li3 = ul.createEl('li');
		li3.appendText('No additional configuration is required.');

		// ── Full width tables ─────────────────────────────────────────────────
		containerEl.createEl('h4', { text: 'Layout' });

		new Setting(containerEl)
			.setName('Full width tables')
			.setDesc(
				'Make markdown tables occupy the full width of the open tab ' +
				'instead of being constrained by the readable line length. ' +
				'All other content (title, properties, paragraphs) remains centered.',
			)
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.markdownTable_fullWidthTables)
					.onChange(async (value) => {
						plugin.settings.markdownTable_fullWidthTables = value;
						await plugin.saveSettings();
					}),
			);

		// ── Custom header colors ──────────────────────────────────────────────
		containerEl.createEl('h4', { text: 'Table header styling' });

		new Setting(containerEl)
			.setName('Custom header colors')
			.setDesc('Apply a custom background and text color to the header row of all markdown tables.')
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.markdownTable_customHeaderColors_enabled)
					.onChange(async (value) => {
						plugin.settings.markdownTable_customHeaderColors_enabled = value;
						await plugin.saveSettings();
						// Re-render so the sub-settings appear / disappear.
						containerEl.empty();
						this.renderSettings(containerEl, plugin);
					}),
			);

		if (plugin.settings.markdownTable_customHeaderColors_enabled) {
			const colorSubContainer = containerEl.createDiv({ cls: 'sanas-sub-settings-container' });

			new Setting(colorSubContainer)
				.setName('Header background color')
				.setDesc('Background color applied to all <th> cells in reading view and live preview.')
				.addColorPicker((picker) =>
					picker
						.setValue(plugin.settings.markdownTable_headerBgColor)
						.onChange(async (value) => {
							plugin.settings.markdownTable_headerBgColor = value;
							await plugin.saveSettings();
						}),
				);

			new Setting(colorSubContainer)
				.setName('Header text color')
				.setDesc('Text color applied to all <th> cells in reading view and live preview.')
				.addColorPicker((picker) =>
					picker
						.setValue(plugin.settings.markdownTable_headerTextColor)
						.onChange(async (value) => {
							plugin.settings.markdownTable_headerTextColor = value;
							await plugin.saveSettings();
						}),
				);
		}
	}
}
