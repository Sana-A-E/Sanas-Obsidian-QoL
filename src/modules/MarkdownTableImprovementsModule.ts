import { App, MarkdownRenderer } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

export class MarkdownTableImprovementsModule implements PluginModule {
	id = 'markdownTableImprovements';
	name = 'Markdown Table Improvements';
	description = 'Enhances Markdown tables in both Reading View and Live Preview by allowing rich text like lists, checkboxes, and multiline codeblocks inside cells (use Shift+Enter).';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private livePreviewObserver: MutationObserver | null = null;
	private isProcessingMutation = false;

	async load(app: App, plugin: SanasObsidianQolPlugin) {
		this.app = app;
		this.plugin = plugin;

		// 1. Reading View Improvements
		plugin.registerMarkdownPostProcessor((element, context) => {
			const tables = element.querySelectorAll('table');
			tables.forEach((table) => {
				this.processTable(table, context.sourcePath);
			});
		});

		// 2. Live Preview Improvements
		this.setupLivePreviewObserver();
	}

	async unload(app: App, plugin: SanasObsidianQolPlugin) {
		if (this.livePreviewObserver) {
			this.livePreviewObserver.disconnect();
			this.livePreviewObserver = null;
		}
	}

	private processTable(table: HTMLTableElement, sourcePath: string) {
		const cells = table.querySelectorAll('th, td');
		cells.forEach((cell) => {
			this.processCell(cell as HTMLElement, sourcePath);
		});
	}

	private async processCell(cell: HTMLElement, sourcePath: string) {
		const innerHTML = cell.innerHTML;
		if (!innerHTML) return;

		const hasBr = innerHTML.includes('<br>') || innerHTML.includes('<br/>') || innerHTML.includes('<br />');
		const hasList = innerHTML.match(/(?:^|<br\s*\/?>)\s*[-*+]\s/);
		const hasTodo = innerHTML.match(/(?:^|<br\s*\/?>)\s*[-*+]\s+\[[ x]\]/i);
		const hasQuote = innerHTML.match(/(?:^|<br\s*\/?>)\s*>/);
		const hasCodeBlock = innerHTML.match(/(?:^|<br\s*\/?>)\s*```/);

		if (!hasBr && !hasList && !hasTodo && !hasQuote && !hasCodeBlock) {
			return; 
		}

		if (cell.hasAttribute('data-sanas-table-processed')) return;
		cell.setAttribute('data-sanas-table-processed', 'true');

		// Extract content by replacing <br> with \n
		const textToRender = innerHTML
			.replace(/<br\s*\/?>/gi, '\n')
			.replace(/&nbsp;/g, ' ')
			.replace(/&amp;/g, '&')
			// Escape < so it isn't treated as an HTML tag by MarkdownRenderer
			.replace(/&lt;/g, '\\<')
			// Keep > for blockquotes at start of line, escape others
			.replace(/(^|\n)(\s*)&gt;/g, '$1$2>')
			.replace(/&gt;/g, '\\>');
			
		const wrapper = document.createElement('div');
		wrapper.addClass('sanas-table-cell-wrapper');
		
		await MarkdownRenderer.renderMarkdown(textToRender, wrapper, sourcePath, this.plugin);
		
		// Ensure cell hasn't been removed from DOM during async rendering
		if (!cell.isConnected) return;
		
		// Hide original content but keep it in DOM so CodeMirror doesn't lose references
		Array.from(cell.childNodes).forEach(node => {
			if (node.nodeType === Node.ELEMENT_NODE) {
				const el = node as HTMLElement;
				if (!el.hasClass('sanas-table-cell-wrapper')) {
					el.style.display = 'none';
				}
			} else if (node.nodeType === Node.TEXT_NODE) {
				const span = document.createElement('span');
				span.style.display = 'none';
				span.textContent = node.textContent;
				cell.replaceChild(span, node);
			}
		});

		cell.appendChild(wrapper);
	}

	private setupLivePreviewObserver() {
		this.livePreviewObserver = new MutationObserver((mutations) => {
			if (this.isProcessingMutation) return;

			let shouldProcess = false;

			for (const mutation of mutations) {
				if (mutation.type === 'childList') {
					mutation.addedNodes.forEach((node) => {
						if (node.nodeType === Node.ELEMENT_NODE) {
							const el = node as HTMLElement;
							if (el.hasClass('cm-table-widget') || el.querySelector('.cm-table-widget')) {
								shouldProcess = true;
							}
							
							if (el.tagName === 'TR' || el.tagName === 'TD' || el.tagName === 'TH') {
								if (el.closest('.cm-table-widget')) {
									shouldProcess = true;
								}
							}
						}
					});
				} else if (mutation.type === 'characterData') {
					const el = mutation.target.parentElement;
					if (el && el.closest('.cm-table-widget')) {
						shouldProcess = true;
					}
				}
			}

			if (shouldProcess) {
				this.processLivePreviewTables();
			}
		});

		this.livePreviewObserver.observe(document.body, {
			childList: true,
			subtree: true,
			characterData: true
		});
		
		this.processLivePreviewTables();
	}

	private processLivePreviewTables() {
		this.isProcessingMutation = true;
		
		try {
			const tables = document.querySelectorAll('.cm-table-widget table');
			tables.forEach((table) => {
				const activeElement = document.activeElement;
				if (activeElement && table.contains(activeElement)) {
					return; // Skip table being edited
				}
				
				const cells = table.querySelectorAll('th, td');
				cells.forEach((cell) => {
					if (!cell.hasAttribute('data-sanas-table-processed')) {
						// Source path is not readily available for live preview widgets, pass empty
						this.processCell(cell as HTMLElement, '');
					}
				});
			});
		} finally {
			this.isProcessingMutation = false;
		}
	}
}
