import { App, debounce, Editor, EventRef, MarkdownRenderer, MarkdownView, Menu, MenuItem, Setting } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';
import { generateSummaryTitle, sanitizeNonHtmlTags } from '../utils/textUtils';

/**
 * Interface representing internal MenuItem properties in Obsidian.
 */
interface ExtendedMenuItem extends MenuItem {
	title?: string;
	titleEl?: HTMLElement;
	dom?: HTMLElement;
	submenu?: Menu & { items?: ExtendedMenuItem[]; dom?: HTMLElement; sections?: string[] };
	setSubmenu?: () => Menu;
	section?: string;
	icon?: string;
}

/**
 * Interface representing internal Menu properties in Obsidian.
 */
interface ExtendedMenu extends Menu {
	items?: ExtendedMenuItem[];
	sections?: string[];
	submenuConfigs?: Record<string, any>;
	dom?: HTMLElement;
}

/**
 * Helper to extract title text from an Obsidian MenuItem across different versions/plugins.
 */
function getMenuItemTitle(item: ExtendedMenuItem): string {
	return (
		item.title ||
		item.titleEl?.textContent ||
		item.titleEl?.innerText ||
		item.dom?.textContent ||
		item.dom?.querySelector('.menu-item-title')?.textContent ||
		item.section ||
		''
	).trim().toLowerCase();
}

/**
 * UX Improvements module providing quality-of-life enhancements for editor interactions,
 * including smart foldouts, angle bracket sanitization, Make.md slash command integration,
 * and context menu shortcuts.
 */
export class UxImprovementsModule implements PluginModule {
	id = 'uxImprovements';
	name = 'UX Improvements';
	description = 'User experience enhancements for editing and note interactions in Obsidian.';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private editorMenuRef: EventRef | null = null;
	private editorChangeRef: EventRef | null = null;
	private livePreviewObserver: MutationObserver | null = null;
	private debouncedEditorChange: (editor: Editor) => void;

	constructor() {
		this.debouncedEditorChange = debounce(
			this.handleEditorChange.bind(this),
			250,
			false,
		);
	}

	/**
	 * Called when the UX Improvements module is loaded into Obsidian.
	 * Registers editor commands, context menu handlers, postprocessors, and observers.
	 *
	 * @param app - The Obsidian App instance.
	 * @param plugin - The main plugin instance.
	 */
	load(app: App, plugin: SanasObsidianQolPlugin): void {
		this.app = app;
		this.plugin = plugin;

		this.registerCommands();
		this.registerMakeMdSlashCommand();
		this.registerContextMenu();
		this.registerEditorChangeListener();
		this.registerPostProcessor();
		this.setupLivePreviewObserver();
	}

	/**
	 * Called when the UX Improvements module is unloaded or disabled.
	 * Cleans up registered workspace event listeners and observers.
	 *
	 * @param app - The Obsidian App instance.
	 * @param plugin - The main plugin instance.
	 */
	unload(app: App, plugin: SanasObsidianQolPlugin): void {
		if (this.editorMenuRef) {
			this.app.workspace.offref(this.editorMenuRef);
			this.editorMenuRef = null;
		}

		if (this.editorChangeRef) {
			this.app.workspace.offref(this.editorChangeRef);
			this.editorChangeRef = null;
		}

		if (this.livePreviewObserver) {
			this.livePreviewObserver.disconnect();
			this.livePreviewObserver = null;
		}

		this.unregisterMakeMdSlashCommand();

		const pluginWithCommands = this.plugin as unknown as {
			removeCommand?: (id: string) => void;
		};
		if (typeof pluginWithCommands.removeCommand === 'function') {
			pluginWithCommands.removeCommand('insert-foldout');
			pluginWithCommands.removeCommand(`${this.plugin.manifest.id}:insert-foldout`);
		}
	}

	/**
	 * Registers editor commands in Obsidian's command palette.
	 */
	private registerCommands(): void {
		this.plugin.addCommand({
			id: 'insert-foldout',
			name: 'Insert foldout',
			icon: 'list-collapse',
			editorCallback: (editor: Editor) => {
				this.insertFoldout(editor);
			},
		});
	}

	/**
	 * Integrates with Make.md's slash command menu by injecting the foldout command
	 * into Make.md's internal `commands` array.
	 */
	private registerMakeMdSlashCommand(): void {
		const inject = () => {
			const makeMd = (this.app as any).plugins?.plugins?.['make-md'];
			if (makeMd && Array.isArray(makeMd.commands)) {
				if (!makeMd.commands.some((c: any) => c.label === 'foldout')) {
					makeMd.commands.push({
						label: 'foldout',
						value: '<details data-auto="true">\n<summary></summary>\n\n\n\n</details>',
						icon: 'mk-make-callout',
						onSelect: (
							target: any,
							plugin: any,
							file: any,
							editor: Editor,
							start: any,
							cmdStartCh: number,
							end: any,
							close: () => void,
						) => {
							editor.replaceRange('', { line: start.line, ch: cmdStartCh }, end);
							this.insertFoldout(editor);
							close();
						},
					});
				}
			}
		};

		inject();
		this.app.workspace.onLayoutReady(inject);
		setTimeout(inject, 1000);
	}

	/**
	 * Cleans up the foldout command from Make.md's slash commands list on unload.
	 */
	private unregisterMakeMdSlashCommand(): void {
		const makeMd = (this.app as any).plugins?.plugins?.['make-md'];
		if (makeMd && Array.isArray(makeMd.commands)) {
			makeMd.commands = makeMd.commands.filter((c: any) => c.label !== 'foldout');
		}
	}

	/**
	 * Registers the editor right-click context menu event listener using Obsidian's native
	 * section-based sorting architecture.
	 *
	 * 1. Format: Injects Foldout in front of Code (when text is selected).
	 * 2. Paragraph: Injects Foldout at the end of Paragraph (with or without selection).
	 * 3. Insert: Injects Foldout between Callout and Horizontal rule (with or without selection).
	 */
	private registerContextMenu(): void {
		this.editorMenuRef = this.app.workspace.on(
			'editor-menu',
			(menu: Menu, editor: Editor) => {
				if (!this.plugin.settings.uxImprovements_foldout_enabled) {
					return;
				}

				const hasSelection = editor.somethingSelected();
				const extMenu = menu as ExtendedMenu;

				// ── 1. Format Submenu (when text selected -> placed in front of Code) ──
				if (hasSelection) {
					const formatItem = extMenu.items?.find((item) => {
						const title = getMenuItemTitle(item);
						return (
							item.section === 'selection.format' ||
							title.includes('format')
						);
					});

					if (formatItem && formatItem.submenu) {
						const sub = formatItem.submenu;
						const subSections = (sub as any).sections;
						if (Array.isArray(subSections)) {
							const advIdx = subSections.indexOf('selection.format.advanced');
							if (advIdx !== -1 && !subSections.includes('selection.format.foldout')) {
								subSections.splice(advIdx, 0, 'selection.format.foldout');
							}
						}

						sub.addItem((item: MenuItem) => {
							item.setSection('selection.format.foldout')
								.setTitle('Foldout')
								.setIcon('list-collapse')
								.onClick(() => {
									this.insertFoldout(editor);
								});
						});
					}
				}

				// ── 2. Paragraph Submenu (with or without selection -> at the end) ──
				// Obsidian sorts any item with section 'selection.paragraph.*' into the Paragraph submenu
				menu.addItem((item: MenuItem) => {
					item.setSection('selection.paragraph.foldout')
						.setTitle('Foldout')
						.setIcon('list-collapse')
						.onClick(() => {
							this.insertFoldout(editor);
						});
				});

				// Fallback if Paragraph was already instantiated as a submenu item (e.g. third-party plugin)
				const paraSubmenuItem = extMenu.items?.find((item) => {
					const title = getMenuItemTitle(item);
					return (
						(item.section === 'selection.paragraph' || title.includes('paragraph')) &&
						item.submenu
					);
				});
				if (paraSubmenuItem && paraSubmenuItem.submenu) {
					paraSubmenuItem.submenu.addItem((item: MenuItem) => {
						item.setTitle('Foldout')
							.setIcon('list-collapse')
							.onClick(() => {
								this.insertFoldout(editor);
							});
					});
				}

				// ── 3. Insert Submenu (with or without selection -> between Callout and Horizontal rule) ──
				let insertFoldoutItem: ExtendedMenuItem | null = null;
				menu.addItem((item: MenuItem) => {
					insertFoldoutItem = item as ExtendedMenuItem;
					item.setSection('selection.insert.basic')
						.setTitle('Foldout')
						.setIcon('list-collapse')
						.onClick(() => {
							this.insertFoldout(editor);
						});
				});

				// In Obsidian's menu.items, position the insertFoldoutItem directly before Horizontal rule
				if (insertFoldoutItem && Array.isArray(extMenu.items)) {
					const hrIdx = extMenu.items.findIndex(
						(i) =>
							i !== insertFoldoutItem &&
							(getMenuItemTitle(i).includes('horizontal') ||
								(i as any).icon === 'lucide-minus'),
					);

					if (hrIdx !== -1) {
						const currentIdx = extMenu.items.indexOf(insertFoldoutItem);
						if (currentIdx !== -1) {
							extMenu.items.splice(currentIdx, 1);
							extMenu.items.splice(hrIdx, 0, insertFoldoutItem);
						}
					}
				}

				// Fallback if Insert was already instantiated as a submenu item
				const insertSubmenuItem = extMenu.items?.find((item) => {
					const title = getMenuItemTitle(item);
					return (
						(item.section === 'selection.insert' || title.includes('insert')) &&
						item.submenu
					);
				});
				if (insertSubmenuItem && insertSubmenuItem.submenu) {
					const sub = insertSubmenuItem.submenu;
					const subItems = (sub as any).items;
					let targetIdx = -1;
					if (Array.isArray(subItems)) {
						const hrSubIdx = subItems.findIndex(
							(si: any) =>
								getMenuItemTitle(si).includes('horizontal') ||
								si.icon === 'lucide-minus',
						);
						if (hrSubIdx !== -1) {
							targetIdx = hrSubIdx;
						}
					}

					let createdSubItem: ExtendedMenuItem | null = null;
					sub.addItem((item: MenuItem) => {
						createdSubItem = item as ExtendedMenuItem;
						item.setTitle('Foldout')
							.setIcon('list-collapse')
							.onClick(() => {
								this.insertFoldout(editor);
							});
					});

					if (targetIdx !== -1 && createdSubItem && Array.isArray(subItems) && subItems.length > 1) {
						const popped = subItems.pop();
						if (popped) {
							subItems.splice(targetIdx, 0, popped);
						}
					}
				}
			},
		);

		this.plugin.registerEvent(this.editorMenuRef);
	}

	/**
	 * Registers an editor-change listener to automatically synchronize autogenerated
	 * foldout summary titles when the body text inside details is edited.
	 */
	private registerEditorChangeListener(): void {
		this.editorChangeRef = this.app.workspace.on(
			'editor-change',
			(editor: Editor) => {
				if (
					!this.plugin.settings.module_uxImprovements_enabled ||
					!this.plugin.settings.uxImprovements_foldout_enabled ||
					!this.plugin.settings.uxImprovements_foldout_auto_sync
				) {
					return;
				}

				this.debouncedEditorChange(editor);
			},
		);

		this.plugin.registerEvent(this.editorChangeRef);
	}

	/**
	 * Handles debounced editor changes to synchronize autogenerated foldout summaries.
	 *
	 * Uses range replacement to avoid full-document reloads and preserve editor state.
	 *
	 * @param editor - The active editor.
	 */
	private handleEditorChange(editor: Editor): void {
		const doc = editor.getValue();
		if (!doc || !doc.includes('<details')) return;

		const FOLDOUT_REGEX = /<details([^>]*)>([\s\n]*)<summary>(.*?)<\/summary>([\s\S]*?)<\/details>/gi;
		let match: RegExpExecArray | null;
		const maxLength = this.plugin.settings.uxImprovements_foldout_title_length ?? 50;
		const cursorOffset = editor.posToOffset(editor.getCursor());

		while ((match = FOLDOUT_REGEX.exec(doc)) !== null) {
			const detailsAttrs = match[1] || '';
			const summary = match[3] || '';
			const body = match[4] || '';

			const isAuto = detailsAttrs.includes('data-auto="true"');

			if (isAuto) {
				const matchStart = match.index;
				const summaryStart = doc.indexOf('<summary>', matchStart) + '<summary>'.length;
				const summaryEnd = doc.indexOf('</summary>', summaryStart);

				// Check if the user's cursor is currently inside the <summary>...</summary> tags
				const isCursorInSummary = cursorOffset >= summaryStart && cursorOffset <= summaryEnd;

				if (isCursorInSummary) {
					// The user is manually editing the summary title. Detach auto-sync!
					const detailsTagStart = matchStart;
					const detailsTagEnd = doc.indexOf('>', matchStart) + 1;
					const newDetailsTag = `<details${detailsAttrs.replace(' data-auto="true"', '')}>`;

					editor.replaceRange(
						newDetailsTag,
						editor.offsetToPos(detailsTagStart),
						editor.offsetToPos(detailsTagEnd),
					);
				} else {
					// Auto-update the summary title based on the body
					const expectedSummary = generateSummaryTitle(body, maxLength);
					if (expectedSummary && expectedSummary !== summary) {
						editor.replaceRange(
							`<summary>${expectedSummary}</summary>`,
							editor.offsetToPos(summaryStart - '<summary>'.length),
							editor.offsetToPos(summaryEnd + '</summary>'.length),
						);
						return;
					}
				}
			}
		}
	}

	/**
	 * Registers a Markdown postprocessor for Reading View.
	 */
	private registerPostProcessor(): void {
		this.plugin.registerMarkdownPostProcessor((element) => {
			this.processFoldouts(element);
		});
	}

	/**
	 * Sets up a MutationObserver to process foldouts in Live Preview.
	 */
	private setupLivePreviewObserver(): void {
		if (this.livePreviewObserver) return;

		this.livePreviewObserver = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				if (mutation.addedNodes.length > 0) {
					for (let i = 0; i < mutation.addedNodes.length; i++) {
						const node = mutation.addedNodes[i];
						if (!node || node.nodeType !== Node.ELEMENT_NODE) continue;
						const el = node as HTMLElement;
						if (el.matches?.('details') || el.querySelector?.('details')) {
							this.processFoldouts(el);
						}
					}
				}
			}
		});

		this.livePreviewObserver.observe(document.body, {
			childList: true,
			subtree: true,
		});
	}

	/**
	 * Processes all `<details>` elements within a container:
	 * - Detects autogenerated foldout summaries and applies `sanas-autotitle-foldout` class.
	 * - Renders Icon Shortcodes inside `<summary>`.
	 * - Renders rich Markdown (lists, tables, callouts) inside `<details>` in Live Preview.
	 *
	 * @param container - The container element to scan.
	 */
	private processFoldouts(container: HTMLElement): void {
		const detailsList = container.matches('details')
			? [container as HTMLDetailsElement]
			: Array.from(container.querySelectorAll<HTMLDetailsElement>('details'));

		for (const details of detailsList) {
			const summary = details.querySelector('summary');
			if (!summary) continue;

			// 1. Tag autogenerated foldout
			const isAuto = details.getAttribute('data-auto') === 'true';
			if (isAuto && this.plugin.settings.uxImprovements_foldout_hide_duplicate_summary) {
				details.classList.add('sanas-autotitle-foldout');
			} else {
				details.classList.remove('sanas-autotitle-foldout');
			}

			// 2. Render Icon Shortcodes inside summary
			this.renderSummaryIcons(summary);

			// 3. Render rich Markdown in Live Preview
			const isLivePreview = !!details.closest('.markdown-source-view.mod-cm6');
			if (isLivePreview) {
				this.renderLivePreviewBody(details, summary);
			}
		}
	}

	/**
	 * Renders icon shortcodes (e.g. `:icon_name:`) inside the `<summary>` element using
	 * the official API of `obsidian-icon-shortcodes`.
	 *
	 * @param summary - The summary HTMLElement.
	 */
	private renderSummaryIcons(summary: HTMLElement): void {
		if (summary.dataset.sanasIconsRendered === 'true') return;

		const iconPlugin = (this.app as any).plugins?.plugins?.['obsidian-icon-shortcodes'];
		const SHORTCODE_REGEX = /:([a-zA-Z0-9_\-+]+):/g;

		const textNodes: Text[] = [];
		const walker = document.createTreeWalker(summary, NodeFilter.SHOW_TEXT);
		let node: Node | null;
		while ((node = walker.nextNode())) {
			if (node.nodeType === Node.TEXT_NODE && node.textContent?.includes(':')) {
				textNodes.push(node as Text);
			}
		}

		for (const textNode of textNodes) {
			const text = textNode.textContent || '';
			if (!SHORTCODE_REGEX.test(text)) continue;
			SHORTCODE_REGEX.lastIndex = 0;

			const frag = document.createDocumentFragment();
			let lastIndex = 0;
			let m: RegExpExecArray | null;

			while ((m = SHORTCODE_REGEX.exec(text)) !== null) {
				const matchIndex = m.index;
				const fullMatch = m[0];
				const iconName = m[1];

				if (matchIndex > lastIndex) {
					frag.appendChild(document.createTextNode(text.substring(lastIndex, matchIndex)));
				}

				let iconInserted = false;
				if (iconPlugin?.api) {
					try {
						const iconRes = iconPlugin.api.getSVGIcon(iconName);
						if (iconRes instanceof Promise) {
							const placeholder = document.createElement('span');
							placeholder.className = 'sanas-summary-icon';
							iconRes.then((res: any) => {
								if (res instanceof HTMLElement || res instanceof SVGElement) {
									res.style.color = 'inherit';
									res.style.fill = 'currentColor';
									res.style.verticalAlign = '-0.15em';
									placeholder.replaceWith(res);
								} else if (typeof res === 'string') {
									placeholder.textContent = res;
								}
							}).catch(() => {});
							frag.appendChild(placeholder);
							iconInserted = true;
						} else if (iconRes instanceof HTMLElement || iconRes instanceof SVGElement) {
							iconRes.style.color = 'inherit';
							iconRes.style.fill = 'currentColor';
							iconRes.style.verticalAlign = '-0.15em';
							frag.appendChild(iconRes);
							iconInserted = true;
						} else if (typeof iconRes === 'string') {
							frag.appendChild(document.createTextNode(iconRes));
							iconInserted = true;
						}
					} catch {
						iconInserted = false;
					}
				}

				if (!iconInserted) {
					frag.appendChild(document.createTextNode(fullMatch));
				}

				lastIndex = matchIndex + fullMatch.length;
			}

			if (lastIndex < text.length) {
				frag.appendChild(document.createTextNode(text.substring(lastIndex)));
			}

			textNode.replaceWith(frag);
		}

		summary.dataset.sanasIconsRendered = 'true';
	}

	/**
	 * Renders rich Markdown (lists, tables, callouts, and icon shortcodes) inside the `<details>`
	 * body when viewed in Live Preview mode.
	 *
	 * @param details - The HTMLDetailsElement being rendered.
	 * @param summary - The child summary element.
	 */
	private renderLivePreviewBody(details: HTMLDetailsElement, summary: HTMLElement): void {
		if (details.dataset.sanasBodyRendered === 'true') return;

		// Extract raw markdown body from child nodes excluding <summary>
		const bodyNodes = Array.from(details.childNodes).filter((n) => n !== summary);
		if (bodyNodes.length === 0) return;

		// Don't double wrap if already has body container
		if (details.querySelector(':scope > .sanas-foldout-body')) return;

		const rawText = bodyNodes.map((n) => n.textContent).join('');
		if (!rawText.trim()) return;

		const bodyContainer = document.createElement('div');
		bodyContainer.className = 'sanas-foldout-body markdown-rendered';

		for (const node of bodyNodes) {
			node.remove();
		}
		details.appendChild(bodyContainer);
		details.dataset.sanasBodyRendered = 'true';

		const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
		const sourcePath = activeView?.file?.path ?? '';

		MarkdownRenderer.render(
			this.app,
			rawText,
			bodyContainer,
			sourcePath,
			this.plugin,
		);
	}

	/**
	 * Executes foldout insertion or wrapping on the given editor instance.
	 *
	 * - If text is selected: Wraps the selection into a `<details data-auto="true"><summary>Title...</summary>\n\nWhole text\n\n</details>`
	 *   block, deriving the summary title from the first X characters.
	 * - If nothing is selected: Inserts an empty foldout template and positions the caret inside
	 *   the `<summary>` tags.
	 *
	 * @param editor - The active editor instance.
	 */
	public insertFoldout(editor: Editor): void {
		if (editor.somethingSelected()) {
			const selection = editor.getSelection();
			const sanitizedSelection = this.plugin.settings.uxImprovements_tag_sanitizer_enabled
				? sanitizeNonHtmlTags(selection)
				: selection;
			const maxLength =
				this.plugin.settings.uxImprovements_foldout_title_length ?? 50;
			const summaryTitle = generateSummaryTitle(sanitizedSelection, maxLength);

			const foldout = `<details data-auto="true">\n<summary>${summaryTitle}</summary>\n\n${sanitizedSelection}\n\n</details>`;
			editor.replaceSelection(foldout);
		} else {
			const cursor = editor.getCursor();
			const foldout = '<details data-auto="true">\n<summary></summary>\n\n\n\n</details>';
			editor.replaceRange(foldout, cursor);

			// Position caret inside <summary>|</summary>
			editor.setCursor({
				line: cursor.line + 1,
				ch: '<summary>'.length,
			});
		}
	}

	/**
	 * Renders module-specific settings for the UX Improvements module.
	 * @param containerEl - Container element where settings should be rendered.
	 * @param plugin - Main plugin instance.
	 */
	renderSettings(containerEl: HTMLElement, plugin: SanasObsidianQolPlugin): void {
		containerEl.createEl('h4', { text: 'Smart foldouts (<details>)' });

		new Setting(containerEl)
			.setName('Foldout support')
			.setDesc('Enable foldout (<details><summary>...</summary></details>) commands, auto-summarization, and formatting.')
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.uxImprovements_foldout_enabled)
					.onChange(async (value) => {
						plugin.settings.uxImprovements_foldout_enabled = value;
						await plugin.saveSettings();
						containerEl.empty();
						this.renderSettings(containerEl, plugin);
					}),
			);

		if (plugin.settings.uxImprovements_foldout_enabled) {
			const foldoutSubContainer = containerEl.createDiv({ cls: 'sanas-sub-settings-container' });

			new Setting(foldoutSubContainer)
				.setName('Autogenerated title length')
				.setDesc('Maximum character length for autogenerated summary titles (rounded to nearest word).')
				.addText((text) =>
					text
						.setPlaceholder('50')
						.setValue(String(plugin.settings.uxImprovements_foldout_title_length ?? 50))
						.onChange(async (value) => {
							const parsed = parseInt(value, 10);
							if (!isNaN(parsed) && parsed > 0) {
								plugin.settings.uxImprovements_foldout_title_length = parsed;
								await plugin.saveSettings();
							}
						}),
				);

			new Setting(foldoutSubContainer)
				.setName('Auto-update summary on edit')
				.setDesc('Automatically update autogenerated summary titles when note content inside the foldout changes.')
				.addToggle((toggle) =>
					toggle
						.setValue(plugin.settings.uxImprovements_foldout_auto_sync)
						.onChange(async (value) => {
							plugin.settings.uxImprovements_foldout_auto_sync = value;
							await plugin.saveSettings();
						}),
				);

			new Setting(foldoutSubContainer)
				.setName('Hide duplicate summary when expanded')
				.setDesc('Prevent redundant text by visually hiding the summary row when an autogenerated foldout is expanded.')
				.addToggle((toggle) =>
					toggle
						.setValue(plugin.settings.uxImprovements_foldout_hide_duplicate_summary)
						.onChange(async (value) => {
							plugin.settings.uxImprovements_foldout_hide_duplicate_summary = value;
							await plugin.saveSettings();
						}),
				);
		}

		containerEl.createEl('h4', { text: 'Text formatting & parsing' });

		new Setting(containerEl)
			.setName('Angle bracket text sanitizer')
			.setDesc('Safely display non-HTML angle brackets (e.g. <Subject 1>, 5 < 10) as visible text in notes without breaking layout or formatting.')
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.uxImprovements_tag_sanitizer_enabled)
					.onChange(async (value) => {
						plugin.settings.uxImprovements_tag_sanitizer_enabled = value;
						await plugin.saveSettings();
					}),
			);
	}
}
