import { Plugin } from 'obsidian';
import {
	DEFAULT_SETTINGS,
	SanasObsidianQolSettings,
	SanasObsidianQolSettingTab,
} from './settings';

/**
 * Main plugin class for Sana's Obsidian Quality of Life Improvements.
 */
export default class SanasObsidianQolPlugin extends Plugin {
	settings!: SanasObsidianQolSettings;

	/**
	 * Called when the plugin is loaded into Obsidian.
	 */
	async onload() {
		await this.loadSettings();

		// Add settings tab
		this.addSettingTab(new SanasObsidianQolSettingTab(this.app, this));
	}

	/**
	 * Called when the plugin is unloaded.
	 */
	onunload() {}

	/**
	 * Loads plugin settings from disk.
	 */
	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<SanasObsidianQolSettings>,
		);
	}

	/**
	 * Saves plugin settings to disk.
	 */
	async saveSettings() {
		await this.saveData(this.settings);
	}
}


