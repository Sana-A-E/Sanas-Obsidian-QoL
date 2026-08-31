import { App, PluginSettingTab, Setting } from 'obsidian';
import SanasObsidianQolPlugin from './main';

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
	 * Renders the settings tab UI elements.
	 */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('h2', { text: 'Modules' });

		// General module toggle
		const fileHiderModule = this.plugin.moduleRegistry.getModule('fileHider');
		if (fileHiderModule) {
			new Setting(containerEl)
				.setName(fileHiderModule.name)
				.setDesc(fileHiderModule.description)
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.module_fileHider_enabled)
						.onChange(async (value) => {
							this.plugin.settings.module_fileHider_enabled = value;
							await this.plugin.saveSettings();
							if (value) {
								await this.plugin.moduleRegistry.enableModule('fileHider');
							} else {
								await this.plugin.moduleRegistry.disableModule('fileHider');
							}
							this.display(); // Re-render to show/hide specific settings
						}),
				);
		}

		if (this.plugin.settings.module_fileHider_enabled) {
			containerEl.createEl('h3', { text: 'File/Folder Hider Settings' });

			containerEl.createEl('h4', { text: 'Patterns' });
			const desc = containerEl.createEl('p', { cls: 'setting-item-description' });
			desc.setText('Define filename patterns. Files/folders matching these patterns will be hidden. If a folder is hidden, all files within it are also hidden.');

			this.plugin.settings.fileHider_patterns.forEach((pattern, index) => {
				const setting = new Setting(containerEl)
					.addDropdown((cb) => {
						cb.addOption('exact', 'Exact');
						cb.addOption('substring', 'Substring');
						cb.addOption('wildcard', 'Wildcard');
						cb.addOption('regex', 'Regex');
						cb.setValue(pattern.type);
						cb.onChange(async (value) => {
							this.plugin.settings.fileHider_patterns[index].type = value as PatternType;
							await this.plugin.saveSettings();
						});
					})
					.addText((text) =>
						text
							.setPlaceholder('Pattern')
							.setValue(pattern.value)
							.onChange(async (value) => {
								this.plugin.settings.fileHider_patterns[index].value = value;
								await this.plugin.saveSettings();
							}),
					)
					.addButton((btn) =>
						btn
							.setIcon('trash')
							.setTooltip('Delete pattern')
							.onClick(async () => {
								this.plugin.settings.fileHider_patterns.splice(index, 1);
								await this.plugin.saveSettings();
								this.display();
							}),
					);
				setting.settingEl.style.borderTop = 'none';
			});

			new Setting(containerEl).addButton((btn) =>
				btn
					.setButtonText('Add pattern')
					.setCta()
					.onClick(async () => {
						this.plugin.settings.fileHider_patterns.push({
							value: '',
							type: 'substring',
						});
						await this.plugin.saveSettings();
						this.display();
					}),
			);

			containerEl.createEl('h4', { text: 'Hide from:' });

			new Setting(containerEl)
				.setName('Files')
				.setDesc('Hide matching files/folders from the native file explorer.')
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.fileHider_targetFiles)
						.onChange(async (value) => {
							this.plugin.settings.fileHider_targetFiles = value;
							await this.plugin.saveSettings();
						}),
				);

			new Setting(containerEl)
				.setName('Search')
				.setDesc('Hide matching files/folders from native search results.')
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.fileHider_targetSearch)
						.onChange(async (value) => {
							this.plugin.settings.fileHider_targetSearch = value;
							await this.plugin.saveSettings();
						}),
				);

			new Setting(containerEl)
				.setName('Navigator (Make.md)')
				.setDesc('Hide matching files/folders from the Make.md Navigator view.')
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.fileHider_targetMakeMd)
						.onChange(async (value) => {
							this.plugin.settings.fileHider_targetMakeMd = value;
							await this.plugin.saveSettings();
						}),
				);
		}
	}
}
