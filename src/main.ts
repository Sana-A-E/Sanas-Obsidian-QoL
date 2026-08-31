import {
	Editor,
	MarkdownView,
	MarkdownFileInfo,
	Modal,
	Notice,
	Plugin,
} from 'obsidian';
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

		// Create an icon in the left ribbon
		this.addRibbonIcon('sparkles', "Sana's Obsidian QoL", (_evt: MouseEvent) => {
			new Notice("Sana's Obsidian QoL is active!");
		});

		// Add a status bar item
		const statusBarItemEl = this.addStatusBarItem();
		statusBarItemEl.setText('Sana QoL');

		// Simple command
		this.addCommand({
			id: 'open-qol-modal',
			name: 'Open QoL modal',
			callback: () => {
				new SanasObsidianQolModal(this.app).open();
			},
		});

		// Editor command
		this.addCommand({
			id: 'insert-qol-template',
			name: 'Insert QoL template',
			editorCallback: (
				editor: Editor,
				_ctx: MarkdownView | MarkdownFileInfo,
			) => {
				editor.replaceSelection('<!-- Sana QoL -->');
			},
		});

		// Settings tab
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

/**
 * Modal dialog for Sana's Obsidian QoL plugin.
 */
class SanasObsidianQolModal extends Modal {
	/**
	 * Called when the modal is opened.
	 */
	onOpen() {
		const { contentEl } = this;
		contentEl.setText("Sana's Obsidian Quality of Life Improvements");
	}

	/**
	 * Called when the modal is closed.
	 */
	onClose() {
		const { contentEl } = this;
		contentEl.empty();
	}
}

