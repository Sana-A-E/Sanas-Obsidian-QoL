import { App, PluginSettingTab } from 'obsidian';
import SanasObsidianQolPlugin from './main';

/**
 * Settings interface for Sana's Obsidian Quality of Life Improvements plugin.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Empty settings interface before custom features are added
export interface SanasObsidianQolSettings {
	// Add custom plugin settings properties here
}

/**
 * Default setting values.
 */
export const DEFAULT_SETTINGS: SanasObsidianQolSettings = {
	// Define default values for plugin settings here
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
	}
}


