import { App, debounce, WorkspaceLeaf } from 'obsidian';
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

	private startObserver() {
		if (this.observer) return;

		this.observer = new MutationObserver((mutations) => {
			let shouldScan = false;
			for (const mutation of mutations) {
				if (mutation.addedNodes.length > 0) {
					for (let i = 0; i < mutation.addedNodes.length; i++) {
						const node = mutation.addedNodes[i];
						if (node.nodeType === Node.ELEMENT_NODE) {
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
								break;
							}
						}
					}
				}
				if (shouldScan) break;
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

		for (const p of patterns) {
			if (!p.value) continue;

			try {
				switch (p.type) {
					case 'exact':
						// Match exactly, or if it's a folder, path might just be the exact name
						if (path === p.value) return true;
						// Also match if the file is inside a hidden folder (e.g. if pattern is exact folder name)
						// However exact usually implies exactly matching the path.
						// Let's just do exact equality or exact folder prefix (folder/...)
						if (path.startsWith(p.value + '/')) return true;
						break;
					case 'substring':
						if (path.includes(p.value)) return true;
						break;
					case 'wildcard': {
						// Convert simple wildcard (*, ?) to regex
						const regexStr = '^' + p.value.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$';
						const regex = new RegExp(regexStr);
						if (regex.test(path)) return true;
						// Also match inside the folder
						const folderRegex = new RegExp('^' + p.value.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '/.*');
						if (folderRegex.test(path)) return true;
						break;
					}
					case 'regex': {
						const regex = new RegExp(p.value);
						if (regex.test(path)) return true;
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
		if (fileHider_targetMakeMd) {
			// Make.md usually uses something like [data-path] on its items
			// We might need to inspect actual DOM, but .mk-tree-item is a common class in Make.md
			const elements = document.querySelectorAll('.mk-tree-item, [data-path].mk-file-item');
			elements.forEach((el) => {
				const path = el.getAttribute('data-path') || el.getAttribute('data-id');
				if (path && typeof path === 'string') {
					if (this.matchPattern(path)) {
						el.classList.add('sanas-file-hidden');
					} else {
						el.classList.remove('sanas-file-hidden');
					}
				}
			});
		} else {
			const elements = document.querySelectorAll('.sanas-file-hidden.mk-tree-item, .sanas-file-hidden.mk-file-item');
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
