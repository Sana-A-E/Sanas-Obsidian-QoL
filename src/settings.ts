import { App, PluginSettingTab, Setting, setIcon } from 'obsidian';
import SanasObsidianQolPlugin from './main';
import { PluginModule } from './modules/PluginModule';

export type PatternType = 'regex' | 'wildcard' | 'substring' | 'exact';

export interface FileHiderPattern {
	value: string;
	type: PatternType;
}

/**
 * Settings interface for Sana's Obsidian Quality of Life Improvements plugin.
 */
export interface SanasObsidianQolSettings {
	module_fileHider_enabled: boolean;
	fileHider_patterns: FileHiderPattern[];
	fileHider_targetFiles: boolean;
	fileHider_targetSearch: boolean;
	fileHider_targetMakeMd: boolean;
	fileHider_lastSyncedMakeMdFiles: string[];
	module_markdownTableImprovements_enabled: boolean;
	/** Whether to make tables span the full pane width, breaking out of readable line width. */
	markdownTable_fullWidthTables: boolean;
	/** Whether custom header colors are enabled for markdown tables. */
	markdownTable_customHeaderColors_enabled: boolean;
	/** Background color for table header cells (hex string, e.g. '#2d3748'). */
	markdownTable_headerBgColor: string;
	/** Text color for table header cells (hex string, e.g. '#ffffff'). */
	markdownTable_headerTextColor: string;
	module_uxImprovements_enabled: boolean;
	uxImprovements_foldout_enabled: boolean;
	uxImprovements_foldout_title_length: number;
	uxImprovements_foldout_auto_sync: boolean;
	uxImprovements_foldout_hide_duplicate_summary: boolean;
	uxImprovements_tag_sanitizer_enabled: boolean;
	collapsed_modules?: Record<string, boolean>;
}

/**
 * Default setting values.
 */
export const DEFAULT_SETTINGS: SanasObsidianQolSettings = {
	module_fileHider_enabled: false,
	fileHider_patterns: [],
	fileHider_targetFiles: true,
	fileHider_targetSearch: true,
	fileHider_targetMakeMd: true,
	fileHider_lastSyncedMakeMdFiles: [],
	module_markdownTableImprovements_enabled: false,
	markdownTable_fullWidthTables: true,
	markdownTable_customHeaderColors_enabled: false,
	markdownTable_headerBgColor: '#262626',
	markdownTable_headerTextColor: '#c7c7c7',
	module_uxImprovements_enabled: false,
	uxImprovements_foldout_enabled: true,
	uxImprovements_foldout_title_length: 50,
	uxImprovements_foldout_auto_sync: true,
	uxImprovements_foldout_hide_duplicate_summary: true,
	uxImprovements_tag_sanitizer_enabled: true,
	collapsed_modules: {},
};

/**
 * Settings tab for configuring Sana's Obsidian Quality of Life Improvements.
 */
export class SanasObsidianQolSettingTab extends PluginSettingTab {
	plugin: SanasObsidianQolPlugin;

	/**
	 * Creates an instance of SanasObsidianQolSettingTab.
	 * @param app - The Obsidian App instance.
	 * @param plugin - The main plugin instance.
	 */
	constructor(app: App, plugin: SanasObsidianQolPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Checks if a specific module is currently enabled in settings.
	 * @param moduleId - ID of the module.
	 */
	private isModuleEnabled(moduleId: string): boolean {
		switch (moduleId) {
			case 'fileHider':
				return this.plugin.settings.module_fileHider_enabled;
			case 'markdownTableImprovements':
				return this.plugin.settings.module_markdownTableImprovements_enabled;
			case 'uxImprovements':
				return this.plugin.settings.module_uxImprovements_enabled;
			default:
				return false;
		}
	}

	/**
	 * Updates the enabled state of a specific module in settings.
	 * @param moduleId - ID of the module.
	 * @param value - New enabled state.
	 */
	private setModuleEnabled(moduleId: string, value: boolean): void {
		switch (moduleId) {
			case 'fileHider':
				this.plugin.settings.module_fileHider_enabled = value;
				break;
			case 'markdownTableImprovements':
				this.plugin.settings.module_markdownTableImprovements_enabled = value;
				break;
			case 'uxImprovements':
				this.plugin.settings.module_uxImprovements_enabled = value;
				break;
		}
	}

	/**
	 * Renders the settings tab UI elements.
	 */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		const headerContainer = containerEl.createDiv({ cls: 'sanas-settings-header' });
		new Setting(headerContainer).setName('Plugin modules').setHeading();

		const controlsRow = headerContainer.createDiv({ cls: 'sanas-settings-controls' });

		const expandAllBtn = controlsRow.createEl('button', {
			cls: 'mod-muted',
			text: 'Expand all',
			attr: { 'aria-label': 'Expand all module settings' },
		});
		expandAllBtn.addEventListener('click', () => {
			void this.setAllModulesCollapsed(false);
		});

		const collapseAllBtn = controlsRow.createEl('button', {
			cls: 'mod-muted',
			text: 'Collapse all',
			attr: { 'aria-label': 'Collapse all module settings' },
		});
		collapseAllBtn.addEventListener('click', () => {
			void this.setAllModulesCollapsed(true);
		});

		const descEl = containerEl.createEl('p', { cls: 'setting-item-description' });
		descEl.setText(
			'Enable or configure individual modules below. Click on any module card to expand or minimize its settings.',
		);

		const modules = this.plugin.moduleRegistry.getModules();
		for (const module of modules) {
			this.renderModuleCard(containerEl, module);
		}
	}

	/**
	 * Renders an individual module card with a foldable settings container.
	 * @param containerEl - The parent container element.
	 * @param module - The module to render.
	 */
	private renderModuleCard(containerEl: HTMLElement, module: PluginModule): void {
		const isEnabled = this.isModuleEnabled(module.id);

		// Determine collapsed state: default to open if enabled, collapsed if disabled, unless saved in settings
		const savedCollapsed = this.plugin.settings.collapsed_modules?.[module.id];
		const isCollapsed = savedCollapsed !== undefined ? savedCollapsed : !isEnabled;

		const cardEl = containerEl.createDiv({
			cls: `sanas-module-card ${isCollapsed ? 'is-collapsed' : 'is-expanded'} ${isEnabled ? 'is-enabled' : 'is-disabled'}`,
		});

		// Header row
		const headerEl = cardEl.createDiv({ cls: 'sanas-module-card-header' });
		headerEl.setAttribute('role', 'button');
		headerEl.setAttribute('tabindex', '0');
		headerEl.setAttribute('aria-expanded', String(!isCollapsed));
		headerEl.setAttribute('aria-label', `Toggle settings for ${module.name}`);

		const titleGroup = headerEl.createDiv({ cls: 'sanas-module-title-group' });

		// Chevron fold icon
		const foldIconEl = titleGroup.createSpan({ cls: 'sanas-module-fold-icon' });
		setIcon(foldIconEl, 'chevron-right');

		// Module Title
		titleGroup.createSpan({ cls: 'sanas-module-title', text: module.name });

		// Status Badge (Enabled / Disabled)
		titleGroup.createSpan({
			cls: `sanas-module-badge ${isEnabled ? 'is-enabled' : 'is-disabled'}`,
			text: isEnabled ? 'Enabled' : 'Disabled',
		});

		// Toggle container (stops click propagation so toggle click doesn't fold/unfold)
		const toggleWrapper = headerEl.createDiv({ cls: 'sanas-module-toggle-wrapper' });
		toggleWrapper.addEventListener('click', (e) => e.stopPropagation());

		new Setting(toggleWrapper).addToggle((toggle) =>
			toggle.setValue(isEnabled).onChange(async (value) => {
				this.setModuleEnabled(module.id, value);
				await this.plugin.saveSettings();

				if (value) {
					await this.plugin.moduleRegistry.enableModule(module.id);
					// Auto-expand when enabled if previously unconfigured
					if (this.plugin.settings.collapsed_modules?.[module.id] === undefined) {
						await this.setModuleCollapsed(module.id, false, false);
					}
				} else {
					await this.plugin.moduleRegistry.disableModule(module.id);
				}

				this.display();
			}),
		);

		// Description row
		const descEl = cardEl.createDiv({ cls: 'sanas-module-description' });
		descEl.setText(module.description);

		// Foldable Content Container
		const contentEl = cardEl.createDiv({ cls: 'sanas-module-content' });

		if (!isEnabled) {
			const bannerEl = contentEl.createDiv({ cls: 'sanas-module-disabled-banner' });
			bannerEl.setText('This module is currently disabled. Toggle the switch above to activate it.');
		}

		const settingsBody = contentEl.createDiv({ cls: 'sanas-module-settings-body' });
		if (typeof module.renderSettings === 'function') {
			module.renderSettings(settingsBody, this.plugin);
		} else {
			const noSettingsEl = settingsBody.createDiv({ cls: 'setting-item-description' });
			noSettingsEl.setText('No additional settings available for this module.');
		}

		// Toggle fold action
		const toggleFold = async () => {
			const currentlyCollapsed = cardEl.classList.contains('is-collapsed');
			const nextCollapsed = !currentlyCollapsed;

			if (nextCollapsed) {
				cardEl.classList.remove('is-expanded');
				cardEl.classList.add('is-collapsed');
				headerEl.setAttribute('aria-expanded', 'false');
			} else {
				cardEl.classList.remove('is-collapsed');
				cardEl.classList.add('is-expanded');
				headerEl.setAttribute('aria-expanded', 'true');
			}

			await this.setModuleCollapsed(module.id, nextCollapsed, false);
		};

		headerEl.addEventListener('click', () => {
			void toggleFold();
		});

		headerEl.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				void toggleFold();
			}
		});
	}

	/**
	 * Sets the collapsed state for a single module.
	 * @param moduleId - ID of the module.
	 * @param collapsed - Whether the module container is collapsed.
	 * @param reRender - Whether to re-render the entire tab (default: true).
	 */
	async setModuleCollapsed(moduleId: string, collapsed: boolean, reRender = true): Promise<void> {
		if (!this.plugin.settings.collapsed_modules) {
			this.plugin.settings.collapsed_modules = {};
		}
		this.plugin.settings.collapsed_modules[moduleId] = collapsed;
		await this.plugin.saveSettings();
		if (reRender) {
			this.display();
		}
	}

	/**
	 * Sets the collapsed state for all modules simultaneously.
	 * @param collapsed - Whether all module containers should be collapsed.
	 */
	async setAllModulesCollapsed(collapsed: boolean): Promise<void> {
		if (!this.plugin.settings.collapsed_modules) {
			this.plugin.settings.collapsed_modules = {};
		}
		for (const mod of this.plugin.moduleRegistry.getModules()) {
			this.plugin.settings.collapsed_modules[mod.id] = collapsed;
		}
		await this.plugin.saveSettings();
		this.display();
	}
}
