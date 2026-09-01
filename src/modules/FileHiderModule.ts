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
		await this.clearMakeMdSync();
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

		// Capture context menu clicks to know which file Make.md menu is for
		document.addEventListener('contextmenu', (e) => {
			if (!this.isMakeMdEnabled()) return;
			const target = e.target as HTMLElement;
			const fileEl = target.closest('[data-path]');
			if (fileEl) {
				this.lastMakeMdContextPath = fileEl.getAttribute('data-path') || '';
			}
		}, { capture: true });

		// Global capture-phase click listener to robustly intercept Make.md's React-based menu
		document.addEventListener('click', async (e) => {
			if (!this.isMakeMdEnabled() || !this.lastMakeMdContextPath) return;
			const target = e.target as HTMLElement;
			
			// Try to find if we clicked a Make.md menu item
			const menuItem = target.closest('.mk-menu div');
			if (menuItem && menuItem.textContent?.trim() === 'Hide') {
				// Stop the event before it bubbles up to React's root listener
				e.stopPropagation();
				e.preventDefault();
				
				const pathToHide = this.lastMakeMdContextPath;
				this.lastMakeMdContextPath = '';

				// Add to our plugin's hide list
				this.plugin.settings.fileHider_patterns.push({
					type: 'exact',
					value: pathToHide
				});
				await this.plugin.saveSettings();
				
				// Immediately trigger the sync to update Make.md's list and UI
				this.onSettingsUpdate();

				// Refresh Settings UI if open
				if (this.plugin.settingTab && typeof this.plugin.settingTab.display === 'function') {
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					const activeTab = (this.app as any).setting?.activeTab;
					if (activeTab && activeTab.id === this.plugin.manifest.id) {
						this.plugin.settingTab.display();
					}
				}
				
				// Close the menu cleanly
				document.body.click();
			} else if (!target.closest('.mk-menu')) {
				// If clicked outside menu, clear the stored path
				this.lastMakeMdContextPath = '';
			}
		}, { capture: true });

		this.observer = new MutationObserver((mutations) => {
			let shouldScan = false;
			for (const mutation of mutations) {
				if (mutation.addedNodes.length > 0) {
					for (let i = 0; i < mutation.addedNodes.length; i++) {
						const node = mutation.addedNodes[i];
						if (!node || node.nodeType !== Node.ELEMENT_NODE) continue;
						{
						const el = node as HTMLElement;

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
		// The Make.md Navigator uses a virtualized list where vertical positions are explicitly
		// computed as inline absolute styles. CSS `display: none` leaves physical blank gaps.
		// Therefore, we must sync our hidden files natively with Make.md's internal API.
		if (fileHider_targetMakeMd && this.isMakeMdEnabled()) {
			this.syncWithMakeMd();
		} else {
			this.clearMakeMdSync();
		}
	}

	/**
	 * Syncs files matching our plugin's hide patterns directly into Make.md's internal
	 * hiddenFiles list, so they are cleanly removed from its virtualized layout engine.
	 */
	private async syncWithMakeMd() {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const makeMd = (this.app as any).plugins?.plugins['make-md'];
		const superstate = makeMd?.superstate;
		if (!superstate || !superstate.settings || !Array.isArray(superstate.settings.hiddenFiles)) return;

		const allFiles = this.app.vault.getAllLoadedFiles();
		const matchedPaths = new Set<string>();
		
		for (const file of allFiles) {
			if (this.matchPattern(file.path)) {
				matchedPaths.add(file.path);
			}
		}

		let settingsChanged = false;
		const hiddenFiles: string[] = superstate.settings.hiddenFiles;
		
		// Use the setting we added to track exactly which files WE added,
		// so we don't accidentally unhide files the user hid manually in Make.md
		const previouslySynced = new Set(this.plugin.settings.fileHider_lastSyncedMakeMdFiles || []);
		const newSyncedFiles: string[] = [];

		// 1. Remove files we previously hid but no longer match our patterns
		for (const path of previouslySynced) {
			if (!matchedPaths.has(path)) {
				const idx = hiddenFiles.indexOf(path);
				if (idx !== -1) {
					hiddenFiles.splice(idx, 1);
					settingsChanged = true;
					if (typeof superstate.reloadPath === 'function') {
						superstate.reloadPath(path, true);
					}
				}
			}
		}

		// 2. Add files that match now but aren't hidden yet
		for (const path of matchedPaths) {
			newSyncedFiles.push(path);
			if (!hiddenFiles.includes(path)) {
				hiddenFiles.push(path);
				settingsChanged = true;
				if (typeof superstate.reloadPath === 'function') {
					superstate.reloadPath(path, true);
				}
			}
		}

		if (settingsChanged) {
			superstate.settings.hiddenFiles = hiddenFiles;
			// Dispatch event BEFORE saveSettings, passing `{ path: '/' }` which forces Make.md 
			// to rebuild its tree immediately, bypassing any React state delays.
			if (superstate.eventsDispatcher && typeof superstate.eventsDispatcher.dispatchEvent === 'function') {
				superstate.eventsDispatcher.dispatchEvent('settingsChanged');
				superstate.eventsDispatcher.dispatchEvent('spaceStateUpdated', { path: '/' });
				superstate.eventsDispatcher.dispatchEvent('superstateUpdated', null);
			}
			// Do NOT await saveSettings to prevent UI blocking
			superstate.saveSettings().catch(console.error);
		}

		this.plugin.settings.fileHider_lastSyncedMakeMdFiles = newSyncedFiles;
		await this.plugin.saveSettings();
	}

	/**
	 * Removes all files we've added to Make.md's internal hidden array.
	 * Used when disabling Make.md targeting or unloading the plugin.
	 */
	private async clearMakeMdSync() {
		const previouslySynced = this.plugin.settings.fileHider_lastSyncedMakeMdFiles || [];
		if (previouslySynced.length === 0) return;

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const makeMd = (this.app as any).plugins?.plugins['make-md'];
		const superstate = makeMd?.superstate;
		if (!superstate || !superstate.settings || !Array.isArray(superstate.settings.hiddenFiles)) return;

		const hiddenFiles: string[] = superstate.settings.hiddenFiles;
		let settingsChanged = false;

		for (const path of previouslySynced) {
			const idx = hiddenFiles.indexOf(path);
			if (idx !== -1) {
				hiddenFiles.splice(idx, 1);
				settingsChanged = true;
				if (typeof superstate.reloadPath === 'function') {
					superstate.reloadPath(path, true);
				}
			}
		}

		if (settingsChanged) {
			superstate.settings.hiddenFiles = hiddenFiles;
			if (superstate.eventsDispatcher && typeof superstate.eventsDispatcher.dispatchEvent === 'function') {
				superstate.eventsDispatcher.dispatchEvent('settingsChanged');
				superstate.eventsDispatcher.dispatchEvent('spaceStateUpdated', { path: '/' });
				superstate.eventsDispatcher.dispatchEvent('superstateUpdated', null);
			}
			superstate.saveSettings().catch(console.error);
		}

		this.plugin.settings.fileHider_lastSyncedMakeMdFiles = [];
		await this.plugin.saveSettings();
	}

	private unhideAll() {
		const elements = document.querySelectorAll<HTMLElement>('.sanas-file-hidden');
		elements.forEach(el => el.classList.remove('sanas-file-hidden'));

		const parents = document.querySelectorAll<HTMLElement>('.sanas-file-hidden-parent');
		parents.forEach(el => el.classList.remove('sanas-file-hidden-parent'));
	}
}
