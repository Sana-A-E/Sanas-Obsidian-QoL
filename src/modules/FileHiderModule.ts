import { App, debounce, TAbstractFile } from 'obsidian';
import SanasObsidianQolPlugin from '../main';
import { PluginModule } from './PluginModule';

export class FileHiderModule implements PluginModule {
	id = 'fileHider';
	name = 'File/Folder Hider';
	description = 'Selectively hide files and folders from various Obsidian views.';

	private app!: App;
	private plugin!: SanasObsidianQolPlugin;
	private observer: MutationObserver | null = null;
	private debouncedScan: () => void;

	constructor() {
		this.debouncedScan = debounce(this.scanAndHide.bind(this), 100, true);
	}

	async load(app: App, plugin: SanasObsidianQolPlugin) {
		this.app = app;
		this.plugin = plugin;

		this.startObserver();
		this.scanAndHide();

		// Register an event to re-scan when layout changes
		this.plugin.registerEvent(
			this.app.workspace.on('layout-change', () => {
				this.scanAndHide();
			})
		);

		// Register file rename/move event
		this.plugin.registerEvent(
			this.app.vault.on('rename', async (file: TAbstractFile, oldPath: string) => {
				let changed = false;
				const newPath = file.path;

				for (const p of this.plugin.settings.fileHider_patterns) {
					if ((p.type === 'exact' || p.type === 'substring') && p.value === oldPath) {
						p.value = newPath;
						changed = true;
					}
				}

				if (changed) {
					await this.plugin.saveSettings();
				}
			})
		);

		// Register file menu for context menu "Hide" option
		this.plugin.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				menu.addItem((item) => {
					item.setTitle('Hide')
						.setIcon('eye-off')
						.onClick(async () => {
							this.plugin.settings.fileHider_patterns.push({
								type: 'exact',
								value: file.path
							});
							await this.plugin.saveSettings();
							if (this.plugin.settingTab && typeof this.plugin.settingTab.display === 'function') {
								// Only refresh if the settings tab is currently open
								const activeTab = (this.app as any).setting?.activeTab;
								if (activeTab && activeTab.id === this.plugin.manifest.id) {
									this.plugin.settingTab.display();
								}
							}
						});
				});
			})
		);
	}

	async unload(app: App, plugin: SanasObsidianQolPlugin) {
		this.stopObserver();
		this.unhideAll();
	}

	onSettingsUpdate() {
		if (this.plugin.moduleRegistry.isModuleLoaded(this.id)) {
			// Unhide all first, then rescan with new settings
			this.unhideAll();
			this.scanAndHide();
		}
	}

	private isMakeMdEnabled(): boolean {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		return !!(this.app as any).plugins?.plugins['make-md'];
	}

	private lastMakeMdContextPath = '';

	private startObserver() {
		if (this.observer) return;

		// Capture context menu to know which file Make.md menu is for
		document.addEventListener('contextmenu', (e) => {
			if (!this.isMakeMdEnabled()) return;
			const target = e.target as HTMLElement;
			const fileEl = target.closest('[data-path]');
			if (fileEl) {
				this.lastMakeMdContextPath = fileEl.getAttribute('data-path') || '';
			}
		}, { capture: true });

		this.observer = new MutationObserver((mutations) => {
			let shouldScan = false;
			for (const mutation of mutations) {
				if (mutation.addedNodes.length > 0) {
					for (let i = 0; i < mutation.addedNodes.length; i++) {
						const node = mutation.addedNodes[i];
						if (node.nodeType === Node.ELEMENT_NODE) {
							const el = node as HTMLElement;

							// Handle Make.md context menu injection
							if (el.classList?.contains('mk-menu') && this.lastMakeMdContextPath) {
								const pathToHide = this.lastMakeMdContextPath;
								this.lastMakeMdContextPath = '';
								
								// Wait slightly for Make.md to render the menu items
								setTimeout(() => {
									const allDivs = Array.from(el.querySelectorAll('div'));
									for (const item of allDivs) {
										if (item.textContent?.trim() === 'Hide') {
											// Intercept click in the capture phase to override Make.md's native Hide
											item.addEventListener('click', async (e) => {
												e.stopPropagation();
												e.preventDefault();
												
												this.plugin.settings.fileHider_patterns.push({
													type: 'exact',
													value: pathToHide
												});
												await this.plugin.saveSettings();
												
												// Refresh Settings UI if open
												if (this.plugin.settingTab && typeof this.plugin.settingTab.display === 'function') {
													const activeTab = (this.app as any).setting?.activeTab;
													if (activeTab && activeTab.id === this.plugin.manifest.id) {
														this.plugin.settingTab.display();
													}
												}
												
												// Simulate a click on the body to let Make.md cleanly close the menu
												document.body.click();
											}, { capture: true });
											break;
										}
									}
								}, 50);
							}

							// Check if the added node is or contains something we care about
							if (
								el.classList?.contains('nav-file-title') ||
								el.classList?.contains('nav-folder-title') ||
								el.classList?.contains('search-result-file-title') ||
								el.classList?.contains('mk-tree-item') ||
								el.querySelector('.nav-file-title, .nav-folder-title, .search-result-file-title, .mk-tree-item')
							) {
								shouldScan = true;
							}
						}
					}
				}
			}

			if (shouldScan) {
				this.debouncedScan();
			}
		});

		this.observer.observe(document.body, {
			childList: true,
			subtree: true,
		});
	}

	private stopObserver() {
		if (this.observer) {
			this.observer.disconnect();
			this.observer = null;
		}
	}

	private matchPattern(path: string): boolean {
		const patterns = this.plugin.settings.fileHider_patterns;
		if (!patterns || patterns.length === 0) return false;

		const baseName = path.split('/').pop() || path;

		for (const p of patterns) {
			if (!p.value) continue;

			try {
				const hasSlash = p.value.includes('/');
				const targetString = hasSlash ? path : baseName;

				switch (p.type) {
					case 'exact':
						if (targetString === p.value) return true;
						if (hasSlash && path.startsWith(p.value + '/')) return true;
						break;
					case 'substring':
						if (targetString.includes(p.value)) return true;
						break;
					case 'wildcard': {
						// Convert simple wildcard (*, ?) to regex
						const regexStr = '^' + p.value.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$';
						const regex = new RegExp(regexStr);
						if (regex.test(targetString)) return true;
						// Also match inside the folder if it has slash
						if (hasSlash) {
							const folderRegex = new RegExp('^' + p.value.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '/.*');
							if (folderRegex.test(path)) return true;
						}
						break;
					}
					case 'regex': {
						const regex = new RegExp(p.value);
						if (regex.test(targetString)) return true;
						break;
					}
				}
			} catch (e) {
				// Ignore invalid regex
			}
		}

		return false;
	}

	private scanAndHide() {
		const {
			fileHider_targetFiles,
			fileHider_targetSearch,
			fileHider_targetMakeMd,
		} = this.plugin.settings;

		// 1. Native Files
		if (fileHider_targetFiles) {
			const elements = document.querySelectorAll('.nav-file-title, .nav-folder-title');
			elements.forEach((el) => {
				const path = el.getAttribute('data-path');
				if (path) {
					if (this.matchPattern(path)) {
						el.classList.add('sanas-file-hidden');
						// Hide the children container for folders as well
						const parent = el.parentElement;
						if (parent && parent.classList.contains('nav-folder')) {
							parent.classList.add('sanas-file-hidden-parent');
						}
					} else {
						el.classList.remove('sanas-file-hidden');
						const parent = el.parentElement;
						if (parent && parent.classList.contains('nav-folder')) {
							parent.classList.remove('sanas-file-hidden-parent');
						}
					}
				}
			});
		} else {
			const elements = document.querySelectorAll('.nav-file-title.sanas-file-hidden, .nav-folder-title.sanas-file-hidden');
			elements.forEach(el => el.classList.remove('sanas-file-hidden'));
			const parents = document.querySelectorAll('.sanas-file-hidden-parent');
			parents.forEach(el => el.classList.remove('sanas-file-hidden-parent'));
		}

		// 2. Native Search
		if (fileHider_targetSearch) {
			const elements = document.querySelectorAll('.search-result-file-title');
			elements.forEach((el) => {
				const path = el.getAttribute('data-path');
				if (path) {
					// The search result structure usually has the title and a children container
					const parent = el.parentElement; // .tree-item or .search-result-file-match
					if (this.matchPattern(path)) {
						if (parent) parent.classList.add('sanas-file-hidden');
					} else {
						if (parent) parent.classList.remove('sanas-file-hidden');
					}
				}
			});
		} else {
			const elements = document.querySelectorAll('.search-result-file-match.sanas-file-hidden, .tree-item.sanas-file-hidden');
			elements.forEach(el => el.classList.remove('sanas-file-hidden'));
		}

		// 3. Make.md Navigator
		if (fileHider_targetMakeMd && this.isMakeMdEnabled()) {
			const elements = document.querySelectorAll('.mk-tree-item, [data-path].mk-file-item');
			elements.forEach((el) => {
				const path = el.getAttribute('data-path') || el.getAttribute('data-id');
				if (path && typeof path === 'string') {
					// Use an expanded selector to find the absolute positioned row wrapper
					const targetEl = el.closest('.mk-list-item') || el.closest('.mk-file') || el.closest('.mk-tree-item-wrapper') || el.parentElement || el;
					if (this.matchPattern(path)) {
						(targetEl as HTMLElement).classList.add('sanas-file-hidden');
					} else {
						(targetEl as HTMLElement).classList.remove('sanas-file-hidden');
					}
				}
			});
		} else {
			const elements = document.querySelectorAll('.sanas-file-hidden.mk-list-item, .sanas-file-hidden.mk-file, .sanas-file-hidden.mk-tree-item, .sanas-file-hidden.mk-file-item, .sanas-file-hidden.mk-tree-item-wrapper, .sanas-file-hidden');
			elements.forEach(el => el.classList.remove('sanas-file-hidden'));
		}
	}

	private unhideAll() {
		const elements = document.querySelectorAll('.sanas-file-hidden');
		elements.forEach(el => el.classList.remove('sanas-file-hidden'));

		const parents = document.querySelectorAll('.sanas-file-hidden-parent');
		parents.forEach(el => el.classList.remove('sanas-file-hidden-parent'));
	}
}
