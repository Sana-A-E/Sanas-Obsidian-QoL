import { App, Editor, EventRef, Menu, MenuItem } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';
import { generateSummaryTitle } from '../utils/textUtils';

/**
 * Interface representing internal MenuItem properties in Obsidian.
 */
interface ExtendedMenuItem extends MenuItem {
	title?: string;
	titleEl?: HTMLElement;
	dom?: HTMLElement;
	submenu?: Menu & { items?: ExtendedMenuItem[] };
	setSubmenu?: () => Menu;
}

/**
 * Interface representing internal Menu properties in Obsidian.
 */
interface ExtendedMenu extends Menu {
	items?: ExtendedMenuItem[];
}

/**
 * UX Improvements module providing quality-of-life enhancements for editor interactions,
 * including foldout (<details><summary>...</summary></details>) generation.
 */
export class UxImprovementsModule implements PluginModule {
	id = 'uxImprovements';
	name = 'UX Improvements';
	description = 'User experience enhancements for editing and note interactions in Obsidian.';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private editorMenuRef: EventRef | null = null;

	/**
	 * Called when the UX Improvements module is loaded into Obsidian.
	 * Registers editor commands and context menu handlers.
	 *
	 * @param app - The Obsidian App instance.
	 * @param plugin - The main plugin instance.
	 */
	load(app: App, plugin: SanasObsidianQolPlugin): void {
		this.app = app;
		this.plugin = plugin;

		this.registerCommands();
		this.registerContextMenu();
	}

	/**
	 * Called when the UX Improvements module is unloaded or disabled.
	 * Cleans up registered workspace event listeners.
	 *
	 * @param app - The Obsidian App instance.
	 * @param plugin - The main plugin instance.
	 */
	unload(app: App, plugin: SanasObsidianQolPlugin): void {
		if (this.editorMenuRef) {
			this.app.workspace.offref(this.editorMenuRef);
			this.editorMenuRef = null;
		}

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
			editorCheckCallback: (checking: boolean, editor: Editor) => {
				const isEnabled =
					this.plugin.settings.module_uxImprovements_enabled &&
					this.plugin.settings.uxImprovements_foldout_enabled;

				if (checking) {
					return isEnabled;
				}

				if (isEnabled) {
					this.insertFoldout(editor);
					return true;
				}

				return false;
			},
		});
	}

	/**
	 * Registers the editor right-click context menu event listener.
	 * Injects "Foldout" under "Format > Foldout" positioned directly above "Code" when text is selected.
	 */
	private registerContextMenu(): void {
		this.editorMenuRef = this.app.workspace.on(
			'editor-menu',
			(menu: Menu, editor: Editor) => {
				if (!this.plugin.settings.uxImprovements_foldout_enabled) {
					return;
				}

				// Only display the context menu item when text is actively selected
				if (!editor.somethingSelected()) {
					return;
				}

				const extMenu = menu as ExtendedMenu;
				const menuItems = extMenu.items;

				if (Array.isArray(menuItems)) {
					// Locate Obsidian's native "Format" submenu item
					const formatItem = menuItems.find((item) => {
						const title = (
							item.title ||
							item.titleEl?.textContent ||
							item.dom?.innerText ||
							''
						).trim().toLowerCase();
						return title === 'format';
					});

					if (formatItem) {
						let subMenu = formatItem.submenu;
						if (!subMenu && typeof formatItem.setSubmenu === 'function') {
							subMenu = formatItem.setSubmenu();
						}

						if (subMenu) {
							const subItems = subMenu.items;
							let codeIndex = -1;

							if (Array.isArray(subItems)) {
								codeIndex = subItems.findIndex((subItem) => {
									const title = (
										subItem.title ||
										subItem.titleEl?.textContent ||
										subItem.dom?.innerText ||
										''
									).trim().toLowerCase();
									return title === 'code';
								});
							}

							subMenu.addItem((item: MenuItem) => {
								item.setTitle('Foldout')
									.setIcon('list-collapse')
									.onClick(() => {
										this.insertFoldout(editor);
									});
							});

							// Reposition the newly added Foldout item to sit immediately above "Code"
							if (
								Array.isArray(subItems) &&
								codeIndex >= 0 &&
								codeIndex < subItems.length - 1
							) {
								const newItem = subItems.pop();
								if (newItem) {
									subItems.splice(codeIndex, 0, newItem);
								}
							}
							return;
						}
					}
				}

				// Fallback: If "Format" submenu is not found, append to top-level context menu
				menu.addItem((item: MenuItem) => {
					item.setTitle('Foldout')
						.setIcon('list-collapse')
						.setSection('action')
						.onClick(() => {
							this.insertFoldout(editor);
						});
				});
			},
		);

		this.plugin.registerEvent(this.editorMenuRef);
	}

	/**
	 * Executes foldout insertion or wrapping on the given editor instance.
	 *
	 * - If text is selected: Wraps the selection into a `<details><summary>Title...</summary>Whole text</details>`
	 *   block, deriving the summary title from the first X characters rounded to the nearest word.
	 * - If nothing is selected: Inserts `<details><summary></summary></details>` and positions the caret inside
	 *   the `<summary>` tags.
	 *
	 * @param editor - The active editor instance.
	 */
	public insertFoldout(editor: Editor): void {
		if (editor.somethingSelected()) {
			const selection = editor.getSelection();
			const maxLength =
				this.plugin.settings.uxImprovements_foldout_title_length ?? 50;
			const summaryTitle = generateSummaryTitle(selection, maxLength);
			const foldout = `<details><summary>${summaryTitle}</summary>${selection}</details>`;
			editor.replaceSelection(foldout);
		} else {
			const cursor = editor.getCursor();
			const foldout = '<details><summary></summary></details>';
			editor.replaceRange(foldout, cursor);

			const openTagLength = '<details><summary>'.length;
			editor.setCursor({
				line: cursor.line,
				ch: cursor.ch + openTagLength,
			});
		}
	}
}
