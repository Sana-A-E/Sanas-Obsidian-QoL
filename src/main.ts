import { Plugin } from 'obsidian';
import {
	DEFAULT_SETTINGS,
	SanasObsidianQolSettings,
	SanasObsidianQolSettingTab,
} from './settings';
import { ModuleRegistry } from './modules/ModuleRegistry';
import { FileHiderModule } from './modules/FileHiderModule';
import { MarkdownTableImprovementsModule } from './modules/MarkdownTableImprovementsModule';
import { UxImprovementsModule } from './modules/UxImprovementsModule';

/**
 * Main plugin class for Sana's Obsidian Quality of Life Improvements.
 */
export default class SanasObsidianQolPlugin extends Plugin {
	settings!: SanasObsidianQolSettings;
	moduleRegistry!: ModuleRegistry;
	settingTab!: SanasObsidianQolSettingTab;

	/**
	 * Called when the plugin is loaded into Obsidian.
	 */
	async onload() {
		await this.loadSettings();

		this.moduleRegistry = new ModuleRegistry(this.app, this);
		this.registerModules();

		// Load modules based on settings
		await this.moduleRegistry.loadModules();

		// Add settings tab
		this.settingTab = new SanasObsidianQolSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
	}

	/**
	 * Register all available modules.
	 */
	private registerModules() {
		this.moduleRegistry.registerModule(new FileHiderModule());
		this.moduleRegistry.registerModule(new MarkdownTableImprovementsModule());
		this.moduleRegistry.registerModule(new UxImprovementsModule());
	}

	/**
	 * Called when the plugin is unloaded.
	 */
	onunload() {
		this.moduleRegistry.unloadAll();
	}

	/**
	 * Loads plugin settings from disk.
	 */
	async loadSettings() {
		let loadedData: Partial<SanasObsidianQolSettings> | null = null;
		try {
			loadedData = (await this.loadData()) as Partial<SanasObsidianQolSettings> | null;
		} catch {
			loadedData = null;
		}
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			loadedData || {},
		);
	}

	/**
	 * Saves plugin settings to disk.
	 */
	async saveSettings() {
		await this.saveData(this.settings);
		
		// Let loaded modules know about settings changes if they implement onSettingsUpdate
		for (const module of this.moduleRegistry.getModules()) {
			if (this.moduleRegistry.isModuleLoaded(module.id) && typeof (module as any).onSettingsUpdate === 'function') {
				(module as any).onSettingsUpdate();
			}
		}
	}
}
