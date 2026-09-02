import { App, PluginSettingTab, Setting, setIcon } from 'obsidian';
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
	fileHider_lastSyncedMakeMdFiles: string[];
	module_markdownTableImprovements_enabled: boolean;
	module_uxImprovements_enabled: boolean;
	uxImprovements_foldout_enabled: boolean;
	uxImprovements_foldout_title_length: number;
	uxImprovements_foldout_auto_sync: boolean;
	uxImprovements_foldout_hide_duplicate_summary: boolean;
	uxImprovements_tag_sanitizer_enabled: boolean;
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
	module_uxImprovements_enabled: false,
	uxImprovements_foldout_enabled: true,
	uxImprovements_foldout_title_length: 50,
	uxImprovements_foldout_auto_sync: true,
	uxImprovements_foldout_hide_duplicate_summary: true,
	uxImprovements_tag_sanitizer_enabled: true,
};

/**
 * Settings tab for configuring Sana's Obsidian Quality of Life Improvements.
 */
export class SanasObsidianQolSettingTab extends PluginSettingTab {
	plugin: SanasObsidianQolPlugin;
	editingIndex: number | null = null;
	editValue: string = '';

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

		const markdownTableImprovementsModule = this.plugin.moduleRegistry.getModule('markdownTableImprovements');
		if (markdownTableImprovementsModule) {
			new Setting(containerEl)
				.setName(markdownTableImprovementsModule.name)
				.setDesc(markdownTableImprovementsModule.description)
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.module_markdownTableImprovements_enabled)
						.onChange(async (value) => {
							this.plugin.settings.module_markdownTableImprovements_enabled = value;
							await this.plugin.saveSettings();
							if (value) {
								await this.plugin.moduleRegistry.enableModule('markdownTableImprovements');
							} else {
								await this.plugin.moduleRegistry.disableModule('markdownTableImprovements');
							}
						}),
				);
		}

		const uxImprovementsModule = this.plugin.moduleRegistry.getModule('uxImprovements');
		if (uxImprovementsModule) {
			new Setting(containerEl)
				.setName(uxImprovementsModule.name)
				.setDesc(uxImprovementsModule.description)
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.module_uxImprovements_enabled)
						.onChange(async (value) => {
							this.plugin.settings.module_uxImprovements_enabled = value;
							await this.plugin.saveSettings();
							if (value) {
								await this.plugin.moduleRegistry.enableModule('uxImprovements');
							} else {
								await this.plugin.moduleRegistry.disableModule('uxImprovements');
							}
							this.display(); // Re-render to show/hide specific settings
						}),
				);
		}

		if (this.plugin.settings.module_fileHider_enabled) {
			containerEl.createEl('h3', { text: 'File/Folder Hider Settings' });

			containerEl.createEl('h4', { text: 'Patterns' });
			const desc = containerEl.createEl('div', { cls: 'setting-item-description' });
			desc.innerHTML = `
				<p>Define filename patterns. Files/folders matching these patterns will be hidden. If a folder is hidden, all files within it are also hidden.</p>
				<p><strong>Matching modes:</strong></p>
				<ul>
					<li><strong>Exact:</strong> Matches the exact name or path. (e.g. <code>secret.md</code>)</li>
					<li><strong>Substring:</strong> Matches if the string exists anywhere in the name or path.</li>
					<li><strong>Wildcard:</strong> Use <code>*</code> for multiple characters and <code>?</code> for a single character. (e.g. <code>*.txt</code>)</li>
					<li><strong>Regex:</strong> Advanced regular expression matching. (e.g. <code>^202[0-9]-.*\\.md$</code>)</li>
				</ul>
				<p><em>Note: For Exact, Substring, and Wildcard modes, if your pattern contains a slash (<code>/</code>), it will be matched against the full file path. Otherwise, it will only be matched against the file's name.</em></p>
			`;

			const patternsContainer = containerEl.createDiv({ cls: 'sanas-patterns-container' });

			this.plugin.settings.fileHider_patterns.forEach((pattern, index) => {
				const rowEl = patternsContainer.createDiv({ cls: 'sanas-pattern-row' });
				
				const selectEl = rowEl.createEl('select', { cls: 'dropdown sanas-pattern-select' });
				['exact', 'substring', 'wildcard', 'regex'].forEach(opt => {
					const optionEl = selectEl.createEl('option', { value: opt, text: opt.charAt(0).toUpperCase() + opt.slice(1) });
					if (pattern.type === opt) optionEl.selected = true;
				});
				selectEl.addEventListener('change', async (e) => {
					const pattern = this.plugin.settings.fileHider_patterns[index];
					if (pattern) pattern.type = (e.target as HTMLSelectElement).value as PatternType;
					await this.plugin.saveSettings();
				});

				if (this.editingIndex === index) {
					// Edit mode
					const inputEl = rowEl.createEl('input', { type: 'text', cls: 'sanas-pattern-input' });
					inputEl.value = this.editValue;
					inputEl.placeholder = 'Pattern';
					inputEl.addEventListener('input', (e) => {
						this.editValue = (e.target as HTMLInputElement).value;
					});
					
					// Pressing Enter confirms
					inputEl.addEventListener('keydown', async (e) => {
						if (e.key === 'Enter') {
							await this.confirmEdit(index);
						} else if (e.key === 'Escape') {
							this.cancelEdit();
						}
					});

					const actionsEl = rowEl.createDiv({ cls: 'sanas-pattern-actions' });
					
					const confirmBtn = actionsEl.createEl('button', { cls: 'clickable-icon' });
					setIcon(confirmBtn, 'check');
					confirmBtn.addEventListener('click', async () => {
						await this.confirmEdit(index);
					});

					const cancelBtn = actionsEl.createEl('button', { cls: 'clickable-icon' });
					setIcon(cancelBtn, 'x');
					cancelBtn.addEventListener('click', () => {
						this.cancelEdit();
					});
					
					// Focus the input when entering edit mode
					setTimeout(() => inputEl.focus(), 0);
				} else {
					// Display mode
					const textEl = rowEl.createDiv({ cls: 'sanas-pattern-text' });
					textEl.setText(pattern.value || '(empty pattern)');
					if (!pattern.value) textEl.style.fontStyle = 'italic';

					const actionsEl = rowEl.createDiv({ cls: 'sanas-pattern-actions' });
					
					const editBtn = actionsEl.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Edit pattern' } });
					setIcon(editBtn, 'pencil');
					editBtn.addEventListener('click', () => {
						this.editingIndex = index;
						this.editValue = pattern.value;
						this.display();
					});

					const deleteBtn = actionsEl.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Delete pattern' } });
					setIcon(deleteBtn, 'trash');
					deleteBtn.addEventListener('click', async () => {
						this.plugin.settings.fileHider_patterns.splice(index, 1);
						if (this.editingIndex === index) {
							this.editingIndex = null;
						} else if (this.editingIndex !== null && this.editingIndex > index) {
							this.editingIndex--;
						}
						await this.plugin.saveSettings();
						this.display();
					});
				}
			});

			new Setting(patternsContainer).addButton((btn) =>
				btn
					.setButtonText('Add pattern')
					.setCta()
					.onClick(async () => {
						const newIndex = this.plugin.settings.fileHider_patterns.length;
						this.plugin.settings.fileHider_patterns.push({
							value: '',
							type: 'substring',
						});
						// Enter edit mode for the new pattern automatically
						this.editingIndex = newIndex;
						this.editValue = '';
						await this.plugin.saveSettings();
						this.display();
					}),
			);
			
			// Custom styling block for the settings tab right here or in styles.css
			// We will add the CSS in styles.css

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

		if (this.plugin.settings.module_uxImprovements_enabled) {
			new Setting(containerEl).setName('UX improvements').setHeading();

			new Setting(containerEl)
				.setName('Foldout')
				.setDesc('Enable foldout (<details><summary>...</summary></details>) commands and formatting.')
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.uxImprovements_foldout_enabled)
						.onChange(async (value) => {
							this.plugin.settings.uxImprovements_foldout_enabled = value;
							await this.plugin.saveSettings();
							this.display();
						}),
				);

			if (this.plugin.settings.uxImprovements_foldout_enabled) {
				new Setting(containerEl)
					.setName('Autogenerated foldout title length')
					.setDesc('Maximum number of characters for autogenerated foldout summary titles (rounded to nearest word).')
					.addText((text) =>
						text
							.setPlaceholder('50')
							.setValue(String(this.plugin.settings.uxImprovements_foldout_title_length ?? 50))
							.onChange(async (value) => {
								const parsed = parseInt(value, 10);
								if (!isNaN(parsed) && parsed > 0) {
									this.plugin.settings.uxImprovements_foldout_title_length = parsed;
									await this.plugin.saveSettings();
								}
							}),
					);

				new Setting(containerEl)
					.setName('Auto-update foldout summary')
					.setDesc('Automatically update autogenerated foldout summary titles when the body text is modified.')
					.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.uxImprovements_foldout_auto_sync)
							.onChange(async (value) => {
								this.plugin.settings.uxImprovements_foldout_auto_sync = value;
								await this.plugin.saveSettings();
							}),
					);

				new Setting(containerEl)
					.setName('Hide duplicate summary on expand')
					.setDesc('Hide the summary line when an autogenerated foldout is expanded to prevent redundant text.')
					.addToggle((toggle) =>
						toggle
							.setValue(this.plugin.settings.uxImprovements_foldout_hide_duplicate_summary)
							.onChange(async (value) => {
								this.plugin.settings.uxImprovements_foldout_hide_duplicate_summary = value;
								await this.plugin.saveSettings();
							}),
					);
			}

			new Setting(containerEl)
				.setName('Angle bracket text sanitizer')
				.setDesc('Safely display non-HTML angle brackets (e.g. <Subject 1>, 5 < 10) as visible text in notes without breaking layout or formatting.')
				.addToggle((toggle) =>
					toggle
						.setValue(this.plugin.settings.uxImprovements_tag_sanitizer_enabled)
						.onChange(async (value) => {
							this.plugin.settings.uxImprovements_tag_sanitizer_enabled = value;
							await this.plugin.saveSettings();
						}),
				);
		}
	}

	async confirmEdit(index: number) {
		if (this.editingIndex !== null) {
			const pattern = this.plugin.settings.fileHider_patterns[index];
			if (pattern) pattern.value = this.editValue;
			this.editingIndex = null;
			await this.plugin.saveSettings();
			this.display();
		}
	}

	cancelEdit() {
		this.editingIndex = null;
		this.display();
	}
}
