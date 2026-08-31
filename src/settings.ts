import { App, PluginSettingTab, Setting } from 'obsidian';
import SanasObsidianQolPlugin from './main';

/**
 * Settings interface for Sana's Obsidian Quality of Life Improvements plugin.
 */
export interface SanasObsidianQolSettings {
	mySetting: string;
}

/**
 * Default setting values.
 */
export const DEFAULT_SETTINGS: SanasObsidianQolSettings = {
	mySetting: 'default',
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

		new Setting(containerEl)
			.setName('Settings #1')
			.setDesc("It's a secret")
			.addText((text) =>
				text
					.setPlaceholder('Enter your secret')
					.setValue(this.plugin.settings.mySetting)
					.onChange(async (value) => {
						this.plugin.settings.mySetting = value;
						await this.plugin.saveSettings();
					}),
			);
	}
}

